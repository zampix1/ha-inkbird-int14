import assert from 'node:assert/strict';
import test from 'node:test';
import {archiveMatches, csv, historyChunks, historyDrafts, series, writeHistory} from './www/inkbird-int/inkbird-cook-session.mjs';

const day = new Date(2026,11,3,23,58).getTime()/1000;
const summary = {id:'cook1',name:'Cena',device_id:'station',device_name:'Station',
  started:day,ended:day+3630,outcome:'expired',sample_count:2003,layout:[{id:'1',name:'Probe 1'}],
  dishes:[{name:'Brisket',cook_name:'Sabato',channel:'1',started:day,ended:day+3630,target:75,outcome:'finished'},
    {name:'Camera',cook_name:'Sabato',channel:'2',started:day,ended:day+3630,target:0,band:{source:'ambient',low:80,high:100},outcome:'expired'}]};
const samples = Array.from({length:2003},(_,i)=>({at:day+i,channels:{1:{temperature:i%90,ambient:null,target:75,armed:true,battery:0}}}));
const events = Array.from({length:222},(_,i)=>({at:day+i,kind:'note',name:'x,"y"\n\u00e8'}));

function server(log) {
  return async (action,p)=>{
    assert.equal(action,'history');assert.equal(p.session_id,summary.id);
    log.push(p);
    if(p.offset||p.mode==='events'){
      assert.equal(p.limit,samples.length);assert.equal(p.event_limit,events.length);
    }
    const field=p.mode, data=field==='events'?events:samples, size=field==='events'?100:1000;
    const end=Math.min(p.offset+size,data.length);
    return {summary,total_samples:samples.length,total_events:events.length,samples:[],events:[],
      [field]:data.slice(p.offset,end),next_offset:end===data.length?null:end};
  };
}

test('streamed JSON and CSV reconstruct complete, ordered originals',async()=>{
  for(const format of ['json','csv']){
    const log=[], chunks=[];
    const sink={async write(chunk){chunks.push(chunk);},async close(){this.closed=true;},async abort(){assert.fail();}};
    assert.equal(await writeHistory(historyChunks(server(log),summary.id,format),sink,'text/plain',1),null);
    assert.ok(sink.closed);
    if(format==='json')assert.deepEqual(JSON.parse(chunks.join('')),{summary,samples,events});
    else assert.equal(chunks.join(''),csv({samples}));
    assert.deepEqual(log.map(p=>[p.mode,p.offset]),[
      ['samples',0],['samples',1000],['samples',2000],
      ...(format==='json'?[['events',0],['events',100],['events',200]]:[])]);
    assert.ok(chunks.length<12);
  }
});

test('writer backpressure, abort on invalid continuation, and empty logs',async()=>{
  const log=[], call=server(log);
  let unblock, entered;
  const waiting=new Promise(r=>{entered=r;});
  let closed=false,aborted=false;
  const sink={async write(){if(!unblock){entered();await new Promise(r=>{unblock=r;});}},
    async close(){closed=true;},async abort(){aborted=true;}};
  const exportTask=writeHistory(historyChunks(async(a,p)=>{
    const page=await call(a,p);
    if(p.offset===1000)page.next_offset=0;
    return page;
  },summary.id,'json'),sink,'application/json');
  await waiting;assert.equal(log.length,1);unblock();
  await assert.rejects(exportTask,/Incomplete/);
  assert.ok(aborted&&!closed);
  const empty=await writeHistory(historyChunks(async()=>({summary,total_samples:0,total_events:0,samples:[],events:[],next_offset:null}),summary.id,'json'),null,'application/json');
  assert.deepEqual(JSON.parse(await empty.text()),{summary,samples:[],events:[]});
});

test('Blob fallback limits encoded bytes and stops fetching',async()=>{
  let pulled=0;
  async function* source(){for(const s of ['\u00e8','\u00e8','unused']){pulled++;yield s;}}
  await assert.rejects(writeHistory(source(),null,'text/csv',3),RangeError);
  assert.equal(pulled,2);
  assert.equal(await (await writeHistory(['\u00e8','\u00e8'],null,'text/csv',4)).text(),'\u00e8\u00e8');
  const mib='x'.repeat(1024*1024),atLimit=Array(16).fill(mib);
  assert.equal((await writeHistory(atLimit,null,'text/csv')).size,16*1024*1024);
  await assert.rejects(writeHistory([...atLimit,'x'],null,'text/csv'),RangeError);
});

test('filter on local start date, food, cook or device; keep open cooks out',()=>{
  assert.equal(archiveMatches(summary,{from:'2026-12-03',to:'2026-12-03',device:'station',food:'briSk'}),true);
  assert.equal(archiveMatches(summary,{food:'sabato'}),true);
  for(const opts of [{from:'2026-12-04'},{to:'2026-12-02'},{device:'other'},{food:'no match'}])
    assert.equal(archiveMatches(summary,opts),false);
  assert.equal(archiveMatches({...summary,ended:null}),false);
});

test('reuse picks one dish or recorded legacy target without arming anything',()=>{
  const before=structuredClone(summary),drafts=historyDrafts(summary,samples);
  assert.deepEqual(drafts[0],{name:'Brisket',cook_name:'Sabato',channel:'1',device_id:'station',target:75});
  assert.deepEqual(drafts[1].band,summary.dishes[1].band);
  drafts[1].band.low=1;assert.deepEqual(summary,before);
  const legacy={...summary,dishes:undefined};
  assert.deepEqual(historyDrafts(legacy,[]),[{name:'Cena',device_id:'station'}]);
  assert.equal(historyDrafts(legacy,samples.slice(-1))[0].target,75);
});

const registry=new Map();
globalThis.HTMLElement=class {};
globalThis.customElements={define:(name,c)=>registry.set(name,c),get:name=>registry.get(name)};
globalThis.window={};
await import('./www/inkbird-int/inkbird-cook-panel.js');
const makePanel=()=>{
  const panel=Object.create(registry.get('inkbird-cook-card').prototype);
  Object.assign(panel,{data:{history:[summary],devices:[]},historyId:summary.id,language:'Italiano',render:()=>{}});
  return panel;
};
test('panel opens only an overview and a directly selected page, keeping the event tail',async()=>{
  const p=makePanel(),calls=[];
  p.call=async(a,x)=>{calls.push(x);return {summary,samples:samples.slice(0,2),events:x.mode==='overview'?events.slice(-80):[],
    total_samples:samples.length,total_events:events.length};};
  await p.refreshHistory();
  let html=p.renderHistory();
  assert.match(html,/Panoramica campionata/);assert.match(html,/Scaduta/);assert.match(html,/1 h 0 min/);
  assert.match(html,/<time datetime=/);assert.match(html,/Ultimi eventi \(80 \/ 222\)/);
  assert.match(html,/data-history-reuse/);assert.match(html,/data-history-filters/);
  await p.refreshHistory(2);
  assert.deepEqual(calls,[{session_id:'cook1',mode:'overview'},{session_id:'cook1',mode:'samples',offset:2000}]);
  assert.equal(p.history.events.length,80);
});

test('panel reuse invokes only openDraft, using the selected archived dish',async()=>{
  const p=makePanel(), controls=new Map(), get=key=>controls.get(key);
  p.history={summary,reuseSamples:[]};p.historyDish=1;
  for(const key of ['[data-history-filters]','[data-history-reuse]','[data-history-rename]','[data-history-page]'])controls.set(key,{});
  p.shadowRoot={querySelector:get,querySelectorAll:()=>[]};
  p.call=()=>assert.fail('reuse must issue no HA command');
  let draft;p.openDraft=x=>{draft=x;};
  p.bindHistory();get('[data-history-reuse]').onclick();
  assert.equal(draft.name,'Camera');assert.equal(draft.band.high,100);assert.equal(draft.device_id,'station');
});

test('late archive responses cannot replace a newer selection',async()=>{
  const p=makePanel();let resolve;
  p.call=(_,x)=>x.session_id==='cook1'?new Promise(r=>{resolve=r;}):Promise.resolve({
    summary:{...summary,id:'cook2'},samples:[],events:[],total_samples:0,total_events:0});
  const old=p.refreshHistory();p.historyId='cook2';await p.refreshHistory();
  resolve({summary,samples:[],events:[]});await old;
  assert.equal(p.history.summary.id,'cook2');
});

test('overview gaps break all chart series even across short intervals',()=>{
  const history={samples:samples.slice(0,4),overview_breaks:[2]};
  assert.deepEqual(series(history,'1').map(p=>p.y),[0,1,null,2,3]);
  assert.equal(series({samples:history.samples},'1').length,4);
});

test('open cook: filter by the closed dish date and reuse it without touching its sibling',()=>{
  const p=makePanel(),r={...summary,started:day-86400,ended:null,outcome:undefined,dishes:[summary.dishes[0]],
    layout:[{id:'1',name:'Brisket'},{id:'2',name:'Still cooking'}]};
  p.data.history=[r];p.historyFilters={from:'2026-12-03',food:'brisket',device:'station'};
  const before=structuredClone(r), html=p.renderHistory();
  assert.match(html,/Pietanze gi.+concluse in eventi ancora aperti/);
  assert.match(html,/Risultati: 1/);assert.match(html,/Brisket/);
  assert.doesNotMatch(html,/data-history-rename|data-export|Still cooking|data-history="/);
  const button={dataset:{historyFinished:r.id,index:'0'}},form={};
  p.shadowRoot={querySelector:q=>q==='[data-history-filters]'?form:null,querySelectorAll:q=>q==='[data-history-finished]'?[button]:[]};
  p.call=()=>assert.fail('an open event must not be modified or read from storage');
  let seed;p.openDraft=x=>{seed=x;};p.bindHistory();button.onclick();
  assert.deepEqual(seed,{name:'Brisket',cook_name:'Sabato',channel:'1',device_id:'station',target:75});
  assert.deepEqual(r,before);
  p.historyFilters={food:'Still cooking'};
  assert.doesNotMatch(p.renderHistory(),/data-history-finished=/);
});
