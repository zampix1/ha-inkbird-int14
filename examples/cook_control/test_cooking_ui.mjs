// node test_cooking_ui.mjs [--browser] [--screenshots=directory] [--screenshot-only=name,name]
// COOK_GRID_SCREENSHOTS exports overview and desktop viewport PNGs for --grid-only or --browser.
// --oven-only checks the active oven readout in the real panel without running the grid scenarios.
// Browser tests use an installed Playwright and intercept every request in memory.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {probeFigure,probeColor} from './www/inkbird-int/inkbird-cook-visuals.mjs';
import {csv,groupedHistory,historyDrafts,historyTracks,recordedPoint} from './www/inkbird-int/inkbird-cook-session.mjs';
globalThis.HTMLElement=class {};
const registry=new Map();
globalThis.customElements={get:n=>registry.get(n),define:(n,c)=>registry.set(n,c)};
await import('./www/inkbird-int/inkbird-cook-panel.js');
const Panel=registry.get('inkbird-cook-card'), now=Math.floor(Date.now()/1000);
const free=(id)=>({name:'Probe '+id,fresh:true,temperature:20,ambient:65,epoch:now-5,ambient_epoch:now-8,generation:1});
const dish=(name,props={})=>({...free(1),name,started:now-4200,expires:now+5*3600,target:70,generation:3,armed:true,rest_minutes:8,...props});
const device=(id,alias,channels,portable=false)=>({id,alias,model:portable?'iht2pb':'int14_bw',session:'session-'+id,cook:{id:'session-'+id,name:'Cena',started:now-8000},
  channels,layout:Object.keys(channels).map(n=>({id:n,name:'Probe '+n,ambient_entity:portable?null:'sensor.ambient_'+n})),
  recent:[-5000,-35,-5].map((at,i)=>({at:now+at,channels:Object.fromEntries(Object.keys(channels).map(n=>[n,{temperature:35+i,ambient:90-i}]))}))});
const data={devices:[device('station','Station',{
  1:dish('Costine',{reached:true,snooze:now+240,notice_id:'notice1',delivery:[{id:'ha',label:'Home Assistant',state:'error',error:'fixture'}]}),
  2:dish('Camera',{cook_name:'Affumicatore',target:0,band:{source:'ambient',low:80,high:100,delay:1,margin:1},ambient:106,band_state:'high'}),
  3:free(3),4:{...free(4),epoch:now-800,ambient_epoch:null,fresh:false,name:'Vecchio nome libero'}}),
  device('portable','Portatile',{1:dish('Filetto',{armed:false,cook_name:'Grigliata di famiglia in terrazza'}),2:free(2),3:{...free(3),fresh:false,epoch:null,ambient_epoch:null}},true)],history:[],presets:[
    {id:'smoke',name:'Affumicatura',profile:'cold_smoke',band:{source:'ambient',low:null,high:null,delay:2,margin:1}},
    {id:'food-steak',name:'Medium Steak',builtin:true,profile:'food',target:57,early_delta_c:5},
    {id:'food-chicken',name:'Chicken',builtin:true,profile:'food',target:74},
    {id:'personal-steak',name:'Medium Steak',builtin:false,profile:'food',target:57},
    {id:'mine',name:'Mio preset',target:62},{id:'deleted',name:'Rimosso',target:62,deleted:true}]};
const states={'input_number.bbq_rest_minutes':{state:'10'},'input_select.inkbird_unit':{state:'C'}};
const p=Object.create(Panel.prototype);
Object.assign(p,{language:'Italiano',data:structuredClone(data),_hass:{states},config:{},render(){}});
const before=structuredClone(p.data), html=p.renderCook();
{
  const member={device_id:'station',channel:'1',session:'session-station',started:now-120,role:'reference',source:'temperature'};
  const a={summary:{dishes:[{channel:'1',started:now-120,ended:now-30}]},samples:[
    {at:now-110,channels:{1:{temperature:64}}},
    {at:now-80,channels:{1:{temperature:1.5,outside_food:true}}},
    {at:now-50,channels:{1:{temperature:66}}},
    {at:now-10,channels:{1:{temperature:90}}}]};
  const graph=groupedHistory({started:now-120,ended:now,members:[member],phases:[]},new Map([[member.session,a]]));
  assert.deepEqual(graph.tracks[0].points.map(point=>point.y),[64,null,66,null]);
  assert.match(csv(a),/"1.5"/,'Keep the reading taken outside the food in the raw export');
}
assert.deepEqual(before,p.data);
assert.equal((html.match(/class="cook-dish"/g)||[]).length,3);
for(const value of ['Pietanze in corso','Costine','Camera','Filetto','Affumicatore','Station / Sonda 1','Portatile / Punta integrata','80.0°C','106.0°C','Avviso sopra limite','Avvisi HA spenti','Trascorso','Scadenza','Libere e online (2)','Offline / senza lettura recente (2)']) assert.ok(html.includes(value),value);
assert.doesNotMatch(html,/Vecchio nome libero|id="device"|data-setting|device_target|Avvia storico/);
assert.equal((html.match(/class="probe-figure"/g)||[]).length,7);
const row=(di,ch)=>p.renderChannel(p.data.devices[di],p.data.devices[di].layout[ch-1]);
assert.match(row(0,1),/INT-14-BW wireless probe/);
assert.match(row(1,1),/IHT-2PB built-in tip/);
assert.match(html,/IHT-2PB external probe/);
assert.match(row(0,1),/data-cook-action="snooze"/);
assert.match(row(0,1),/Promemoria alle/);
assert.match(row(0,1),/data-cook-action="dismiss"/);
assert.match(row(0,1),/<details[^>]+><summary>Verifica consegna avviso/);
assert.match(row(0,2),/Andamento temperatura \/ Sensore ambiente/);
assert.doesNotMatch(row(0,2),/data-cook-action="(?:rest|snooze|dismiss)"/);
assert.match(row(1,1),/Tolto dal calore/);assert.doesNotMatch(row(1,1),/data-cook-action="snooze"/);
const c=p.data.devices[0].channels[2];
for(const patch of [{ambient:null},{ambient_epoch:null},{ambient_epoch:now-150},{ambient_epoch:now+100}]) {
  const prior={...c};Object.assign(c,patch);assert.match(row(0,2),/In attesa di lettura/);assert.doesNotMatch(row(0,2),/Avviso sopra limite/);Object.assign(c,prior);
}
p.data.devices[1].channels[1].rest=now+300;
assert.match(row(1,1),/Riposo fino alle/);assert.match(row(1,1),/data-cook-action="dismiss"/);
assert.doesNotMatch(row(1,1),/data-cook-action="rest"/);delete p.data.devices[1].channels[1].rest;
p.language='English';assert.match(row(0,1),/Snooze reminder/);assert.match(row(0,2),/Ambient sensor/);
p.language='Italiano';
const seed={name:'Braciola',cook_name:'Grigliata',device_id:'portable',channel:'2',target:62};
p.openDraft(seed);
assert.match(p.renderCook(),/Braciola/);assert.equal(p.cookingDraft.device_id,'portable');assert.equal(p.cookingDraft.channel,'2');
assert.equal(p.cookingDraft.hours,24);assert.equal(p.cookingDraft.rest_auto,false);
assert.doesNotMatch(p.renderCook(),/Rimosso/);
p.cookingDraft=null;
p.openDraft({...seed,channel:'1'});assert.equal(p.cookingDraft.channel,'','Reusing a busy probe requires a new assignment');p.cookingDraft=null;
assert.equal(row(0,4),'','Unassigned probes never expose dish actions');
const storage=new Map([['inkbird-cook-draft',JSON.stringify(seed)]]);
globalThis.sessionStorage={getItem:k=>storage.get(k)??null,removeItem:k=>storage.delete(k),setItem:(k,v)=>storage.set(k,v)};
assert.match(p.renderCook(),/Grigliata/);assert.equal(storage.size,0);
p.cookingDraft=null;assert.match(p.renderCook(),/Pietanze in corso/);
console.log('PASS cooking snapshots: all dishes, free/offline probes, events, stale ambient, scoped controls, IT/EN, history and one-shot preset drafts.');

const trendSection='details[data-section^="trend:"]';
const track=(card,kind)=>card.locator(trendSection).locator('figure[data-trend="'+kind+'"]');
const readingPath='svg.spark path[data-line="reading"]';

function picanhaFixture() {
  // Uneven sample intervals distinguish a shared time axis from evenly spaced array indices.
  const offsets=[-850,-790,-750,-690,-645,-595,-540,-490,-440,-375,-325,-275,-225,-160,-105,-50,-5];
  const heart=[26,28,30.5,33,35,37,39,41,43,44.5,46,47,48,49,50,51,51.5];
  const oven=[105,110,115,122,126,122,119,114,109,106,108,112,117,122,120,117,115];
  const sample=(dt,core,head)=>{
    const at=now+dt;
    return {at,channels:{1:{temperature:core,ambient:head,sensor_readings:{temperature:{value:core,epoch:at},ambient:{value:head,epoch:at}}}}};
  };
  const recent=[sample(-1800,90,220),...offsets.map((dt,i)=>sample(dt,heart[i],oven[i]))];
  const c=dish('Picanha',{...recent.at(-1).channels[1],started:now-900,target:54.5,early_delta_c:3,
    chamber_band:{source:'ambient',low:105,high:125,delay:2,margin:1}});
  const d=device('picanha','INT-14-BW',{1:c});
  d.recent=recent;d.layout[0].temperature_sensors=[
    {id:'temperature',group:'food',entity:'sensor.food'},{id:'ambient',group:'ambient',entity:'sensor.oven'}];
  return {devices:[d],presets:[],history:[],capabilities:{ha_early_alert:true,grouped_probe_sensors:true}};
}

function trendSnapshots() {
  const fixture=picanhaFixture(), d=fixture.devices[0], c=d.channels[1];
  const panel=Object.assign(Object.create(Panel.prototype),{data:fixture,language:'Italiano',_hass:{states}});
  const render=()=>panel.renderChannel(d,d.layout[0]);
  const guides=html=>[...html.matchAll(/data-guide="([^"]+)"/g)].map(m=>m[1]).sort();
  assert.deepEqual(guides(render()),['early','high','low','target']);
  c.early_delta_c=0;assert.deepEqual(guides(render()),['high','low','target']);
  c.early_delta_c=3;c.armed=false;assert.deepEqual(guides(render()),['high','low','target']);
  c.armed=true;d.recent=d.recent.slice(0,1); // The only sample predates this dish.
  const empty=render();
  assert.equal((empty.match(/Nessun campione recente/g)||[]).length,2);
  assert.deepEqual(guides(empty),['early','high','low','target']);
  c.band={...c.chamber_band,low:null};const ovenOnly=render();
  assert.match(ovenOnly,/data-trend="oven"/);assert.doesNotMatch(ovenOnly,/data-trend="food"|data-band\b/);
  assert.deepEqual(guides(ovenOnly),['high']);
  c.band=null;d.model='iht2pb'; // A spurious ambient field/descriptor cannot invent a head.
  assert.match(render(),/data-trend="food"/);assert.doesNotMatch(render(),/data-trend="oven"/);
  console.log('PASS active dish trend snapshots: early alert on/off, pre-dish exclusion, empty limits, oven-only and IHT isolation.');
}
trendSnapshots();

async function ovenReadoutTests(page) {
  await page.clock.setFixedTime(new Date(now*1000));
  const fixture=picanhaFixture(), band=fixture.devices[0].channels[1].chamber_band;
  const units=[
    {unit:'C',language:'Italiano',in:'In fascia',low:'Sotto il minimo',high:'Sopra il massimo',
      only:'Solo lettura',upper:'Entro il limite',stale:'Non recente',outside:'Fuori campo',alarm:'Avviso sopra limite'},
    {unit:'F',language:'English',in:'In range',low:'Below minimum',high:'Above maximum',
      only:'Reading only',upper:'Within limit',stale:'Stale',outside:'Outside sensor range',alarm:'High alert'},
  ];
  // The grouped reading is authoritative even when the legacy flat alias is still fresh.
  const show=async(lang,spec={})=>{
    const f=structuredClone(fixture), d=f.devices[0], c=d.channels[1], l=d.layout[0];
    c.sensor_readings={...c.sensor_readings,ambient:{value:spec.value===undefined?115:spec.value,epoch:now-(spec.age??5)}};
    if('band' in spec)c.chamber_band=spec.band;
    if(spec.outside)c.sensor_freshness_sources={ambient:'outside_sensor_range'};
    if(spec.alarm)c.chamber_state='high';
    if(spec.legacy)f.capabilities.grouped_probe_sensors=false;
    if(spec.model)d.model=spec.model;
    if(spec.missingHead)l.temperature_sensors=l.temperature_sensors.filter(s=>s.id!=='ambient');
    if(spec.noSource)c.chamber_source=null;
    if(spec.ovenRole)c.band={...band};
    return page.evaluate(({f,lang})=>{
      const p=window.panel;p.data=f;p.language=lang.language;p._hass.states['input_select.inkbird_unit'].state=lang.unit;
      const before=JSON.stringify(p.data);
      p.render(true);p.render(true);
      const card=p.shadowRoot.querySelector('article[data-device="picanha"][data-probe="1"]');
      const count=s=>card.querySelectorAll(s).length;
      const foodCount=count('[data-reading="food"]'), ovenCount=count('[data-reading="oven"]');
      const blocks=card.querySelectorAll('.dish-oven[data-reading="oven"]'), oven=blocks[0];
      const all=s=>oven?[...oven.querySelectorAll(s)]:[];
      const visible=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && el.getBoundingClientRect().width>0 &&
        el.getBoundingClientRect().height>0;
      const texts=s=>all(s).map(el=>visible(el)?el.innerText.trim():null);
      const tracks=all('.oven-track'), markers=all('.oven-track i');
      let marker=null;
      if(tracks.length===1 && markers.length===1 && visible(tracks[0]) && visible(markers[0])){
        const t=tracks[0].getBoundingClientRect(), m=markers[0].getBoundingClientRect();
        marker=(m.left+m.width/2-t.left)/t.width;
      }
      return {foodCount,ovenCount,blocks:blocks.length,zone:oven?.dataset.zone,values:texts('.oven-value'),
        limits:texts('.oven-limits'),status:texts('.oven-status'),alerts:texts('.oven-alert'),
        trackCount:tracks.length,markerCount:markers.length,marker,unchanged:JSON.stringify(p.data)===before};
    },{f,lang});
  };
  for(const lang of units){
    const convert=c=>lang.unit==='C'?c:c*9/5+32;
    const cases=[
      ['below',{value:104},'low',lang.low],['minimum',{value:105},'in',lang.in],
      ['middle',{value:115},'in',lang.in],['maximum',{value:125},'in',lang.in],['above',{value:126},'high',lang.high],
      ['latched',{value:115,alarm:true},'in',lang.in],['no band',{value:115,band:null},'unconfigured',lang.only],
      ['upper only, equal',{value:125,band:{...band,low:null}},'in',lang.upper],
      ['upper only, above',{value:126,band:{...band,low:null}},'high',lang.high],
      ['invalid interval',{value:115,band:{...band,low:125}},'unconfigured',lang.only],
      ['offline',{value:null},'unavailable','Offline'],['stale',{value:115,age:300},'unavailable',lang.stale],
      ['rated range',{value:301},'unavailable',lang.outside],['engine range reason',{value:null,outside:true},'unavailable',lang.outside],
      ['legacy with head',{value:115,legacy:true},'in',lang.in],
    ];
    const positions={};
    for(const [name,spec,zone,status] of cases){
      const g=await show(lang,spec), msg=lang.language+'/'+lang.unit+' '+name;
      assert.deepEqual([g.foodCount,g.ovenCount,g.blocks],[1,1,1],msg+' duplicate or missing role');
      assert.equal(g.zone,zone,msg);assert.deepEqual(g.status,[status],msg);
      const value=spec.value==null || status===lang.outside?'\u2014':convert(spec.value).toFixed(1)+'\u00b0'+lang.unit;
      assert.deepEqual(g.values.map(v=>v?.replace(/\s/g,'').replace(',','.')),[value],msg+' current value');
      const configured=zone!=='unconfigured',upperOnly=spec.band?.low===null;
      const limits=(upperOnly?'\u2264':'')+(upperOnly?'':convert(105)+'\u2013')+convert(125)+'\u00b0'+lang.unit;
      assert.deepEqual(g.limits.map(s=>s?.replace(/\s/g,'')),configured?[limits]:[],msg+' limits');
      const track=zone!=='unavailable' && configured && !upperOnly;
      assert.deepEqual([g.trackCount,g.markerCount],track?[1,1]:[0,0],msg+' track/marker');
      if(track){assert.ok(Number.isFinite(g.marker) && g.marker>=0 && g.marker<=1,msg+' invisible or misplaced marker');positions[name]=g.marker;}
      assert.equal(g.alerts.length,spec.alarm?1:0,msg+' latched alert count');
      if(spec.alarm)assert.ok(g.alerts[0]?.includes(lang.alarm),msg+' missing separate alert text');
      assert.ok(g.unchanged,msg+' render mutated panel data');
    }
    assert.ok(positions.minimum<positions.middle && positions.middle<positions.maximum,'Marker must follow the reading: '+lang.unit);
  }
  for(const [spec,expected] of [
    [{model:'iht2pb'},[1,0,0]],[{missingHead:true},[1,0,0]],[{noSource:true},[1,0,0]],
    [{ovenRole:true},[1,1,0]],
  ]){
    const g=await show(units[0],spec);
    assert.deepEqual([g.foodCount,g.ovenCount,g.blocks],expected,'Role/capability: '+JSON.stringify(spec));
    assert.ok(g.unchanged);
  }
  assert.deepEqual(await page.evaluate(()=>[window.requests,window.services]),[[],[]],'Readout issued a command or service call');
  console.log('PASS active oven readout: IT/C and EN/F, inclusive limits, marker, freshness, head capability and separate latched alarm.');
}

async function activeTrendTests(page,{row,snap}) {
  const previous=page.viewportSize(), fixture=picanhaFixture(), card=row('picanha','1');
  const food=track(card,'food'), oven=track(card,'oven');
  async function show(f,unit='C',language='Italiano') {
    await page.evaluate(({f,unit,language})=>{
      const p=window.panel;p.data=f;p.language=language;p._hass.states['input_select.inkbird_unit'].state=unit;p.render(true);
    },{f,unit,language});
    const details=card.locator(trendSection);
    if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  }
  const near=(a,b,tol,msg)=>assert.ok(Math.abs(a-b)<=tol,msg+' ('+a+' vs '+b+')');
  const geometry=lane=>lane.evaluate(figure=>{
    const svg=figure.querySelector('svg.spark'), path=svg.querySelector('path[data-line="reading"]');
    const point=distance=>{
      const p=path.getPointAtLength(distance).matrixTransform(path.getScreenCTM());return {x:p.x,y:p.y};
    };
    const rect=el=>{const {left,right,top,bottom,width,height}=el.getBoundingClientRect();return {left,right,top,bottom,width,height};};
    const guides=Object.fromEntries([...svg.querySelectorAll('line[data-guide]')].map(el=>[el.dataset.guide,rect(el)]));
    const overflow=[];
    for(const text of figure.querySelectorAll('figcaption,.trend-axis,.trend-times,.trend-legend')){
      const nodes=document.createTreeWalker(text,NodeFilter.SHOW_TEXT);
      for(let node=nodes.nextNode();node;node=nodes.nextNode()){
        if(!node.textContent.trim())continue;
        const range=document.createRange();range.selectNodeContents(node);
        for(const box of range.getClientRects())if(box.left<rect(figure).left-1 || box.right>rect(figure).right+1)overflow.push(node.textContent);
      }
    }
    const band=svg.querySelector('[data-band]');
    return {start:point(0),end:point(path.getTotalLength()),plot:rect(svg),figure:rect(figure),guides,
      band:band && rect(band),stroke:getComputedStyle(path).stroke,times:figure.querySelector('.trend-times').innerText,overflow};
  });
  try {
    await show(fixture);
    assert.equal(await card.locator(trendSection+' figure').count(),2);
    assert.match(await food.locator('.trend-legend').innerText(),/Obiettivo attuale\s+54,5\s*°C[\s\S]*Preavviso HA\s+51,5\s*°C/);
    assert.match(await oven.locator('.trend-legend').innerText(),/Minimo forno\s+105\s*°C[\s\S]*Massimo forno\s+125\s*°C/);
    const widths=[];
    for(const width of [1180,390,320]) {
      await page.setViewportSize({width,height:width===1180?850:844});
      const f=await geometry(food), o=await geometry(oven);
      for(const lane of [f,o]){
        assert.deepEqual(lane.overflow,[],width+'px figure labels');
        assert.ok(lane.figure.left>=0 && lane.figure.right<=width+1 && lane.plot.width>100 && lane.plot.height>0,width+'px visible plot');
        assert.ok(lane.start.x<lane.end.x && lane.start.y!==lane.end.y && lane.stroke!=='none','Painted, non-flat reading');
        for(const g of Object.values(lane.guides))assert.ok(g.height<1 && g.width>0 && g.top>=lane.plot.top && g.bottom<=lane.plot.bottom,'Visible horizontal guide');
      }
      assert.deepEqual(Object.keys(f.guides).sort(),['early','target']);assert.equal(f.band,null);
      assert.deepEqual(Object.keys(o.guides).sort(),['high','low']);assert.ok(o.band);
      assert.equal(f.times,o.times,'Both plots label the same time range');
      near(f.start.x,o.start.x,1,'Plot starts align');near(f.end.x,o.end.x,1,'Plot ends align');
      // The final core reading equals the early threshold; the oven starts at its lower limit.
      near(f.guides.early.top,f.end.y,1,'51.5 C early guide');
      near(f.guides.target.top,f.end.y+3*(f.end.y-f.start.y)/(51.5-26),1,'54.5 C target');
      near(o.guides.low.top,o.start.y,1,'105 C oven minimum');
      near(o.guides.high.top,o.start.y+2*(o.end.y-o.start.y),1,'125 C oven maximum');
      near(o.band.top,o.guides.high.top,1,'Band top');near(o.band.bottom,o.guides.low.top,1,'Band bottom');
      assert.ok(o.band.height>0 && f.figure.bottom<=o.figure.top+1,'Separate non-overlapping tracks');
      widths.push(f.plot.width);
      if(width!==320)await snap('picanha-'+(width===1180?'desktop':'mobile'),card);
    }
    assert.ok(widths[0]>widths[1] && widths[1]>widths[2],'Plot resizes with the viewport');
    await show(fixture,'F','English');
    assert.match(await food.locator('.trend-legend').innerText(),/Current target\s+130\.1\s*°F[\s\S]*Early alert\s+124\.7\s*°F/);
    assert.match(await oven.locator('.trend-legend').innerText(),/Oven minimum\s+221\s*°F[\s\S]*Oven maximum\s+257\s*°F/);
    const full=picanhaFixture(), samples=full.devices[0].recent.slice(1);
    for(const [id,affected,other] of [['temperature',food,oven],['ambient',oven,food]]) {
      const variant=structuredClone(full),rows=variant.devices[0].recent.slice(1);
      // Stale leading sample, missing middle point and absent tail. Flat aliases still exist.
      rows[0].channels[1].sensor_readings[id].epoch-=300;
      delete rows[6].channels[1].sensor_readings[id];
      rows.at(-1).channels[1].sensor_readings[id].value=null;
      await show(variant);
      const stable=await other.locator(readingPath).getAttribute('d');
      assert.equal(stable.match(/M/g)?.length,1,'Unaffected lane is continuous');
      assert.equal((await affected.locator(readingPath).getAttribute('d')).match(/M/g)?.length,2,'Missing middle point breaks only its lane');
      const a=await geometry(affected), b=await geometry(other);
      const expectedX=at=>b.start.x+(b.end.x-b.start.x)*(at-samples[0].at)/(samples.at(-1).at-samples[0].at);
      near(a.start.x,expectedX(samples[1].at),1,'Missing first sample does not shift the time domain');
      near(a.end.x,expectedX(samples.at(-2).at),1,'Missing last sample does not stretch the time domain');
      for(const r of rows)delete r.channels[1].sensor_readings[id];
      await show(variant);
      assert.equal((await affected.locator(readingPath).getAttribute('d')).trim(),'');
      assert.match(await affected.innerText(),/Nessun campione recente/);
      assert.equal(await other.locator(readingPath).getAttribute('d'),stable,'No fallback or suppression when the other series disappears');
    }
    full.devices[0].recent.splice(5,5);await show(full);
    for(const lane of [food,oven]){
      assert.equal((await lane.locator(readingPath).getAttribute('d')).match(/M/g)?.length,2,'A multi-minute sampling outage breaks the line');
    }
    full.devices[0].recent=[];await show(full,'F','English');
    for(const lane of [food,oven]){
      assert.match(await lane.innerText(),/No recent samples/);
      assert.equal((await lane.locator(readingPath).getAttribute('d')).trim(),'');
      assert.equal(await lane.locator('svg [data-guide]').count(),2);
      assert.match(await lane.locator('.trend-legend').innerText(),lane===food?/130\.1\s*°F/:/257\s*°F/);
    }
    full.devices[0].channels[1].chamber_band=null;await show(full);
    assert.match(await oven.innerText(),/Nessun campione recente/);
    assert.equal(await oven.locator('[data-guide], [data-band]').count(),0);
    assert.equal(await oven.locator(readingPath).count(),1,'An empty, unbounded oven track still has an inline SVG and a reading path');
    assert.equal((await oven.locator(readingPath).getAttribute('d')).trim(),'');
    assert.deepEqual(await page.evaluate(()=>[window.requests,window.services]),[[],[]]);
    console.log('PASS cooking trend in Edge-compatible browser: paired charts, guide/band geometry, aligned irregular times, independent gaps and empty lanes, IT/C and EN/F, 1180/390/320 px.');
  } finally {
    await page.setViewportSize(previous);
    await page.evaluate(initial=>{
      const p=window.panel;p.data=initial;p.language='Italiano';p._hass.states['input_select.inkbird_unit'].state='C';p.render(true);
    },data);
  }
}

async function probeGeometry(page) {
  const expected=data.devices.flatMap(d=>d.layout.map(l=>{
    const c=d.channels[l.id], channelName=d.id==='station'?'Sonda '+l.id:['Punta integrata','Esterna 1','Esterna 2'][l.id-1];
    return {alias:d.alias, channelName, cook:c.cook_name||d.cook.name, number:'P'+l.id, pool:c.started?'active':c.fresh?'online':'offline',
      svg:probeFigure(d.model,l.id,probeColor(c),d.id)};
  }));
  return page.evaluate(expected=>{
    const root=window.panel.shadowRoot, issues=[], metrics=[], boxes=[], names=[], assignments=[];
    const hosts=[...root.querySelectorAll('.dish-head,.probe-pool li')];
    const size=b=>[b.width,b.height], tol=0.5;
    const withinX=(a,b)=>a.left>=b.left-tol && a.right<=b.right+tol;
    const withinY=(a,b)=>a.top>=b.top-tol && a.bottom<=b.bottom+tol;
    const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>tol && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>tol;
    const visible=(el)=>el.checkVisibility({opacityProperty:true,visibilityProperty:true});
    const clip=(rect,el,host,what)=>{
      if(rect.width<=0 || rect.height<=0 || !withinX(rect,{left:0,right:document.documentElement.clientWidth}) ||
        !withinX(rect,host.getBoundingClientRect()) || !withinY(rect,host.getBoundingClientRect())) issues.push(what+' outside row/viewport');
      for(let node=el;node;node=node.parentElement) {
        const style=getComputedStyle(node), box=node.getBoundingClientRect();
        if((style.overflowX!=='visible' && !withinX(rect,box)) || (style.overflowY!=='visible' && !withinY(rect,box))) {
          issues.push(what+' clipped by '+(node.className||node.localName));break;
        }
      }
    };
    if(root.querySelectorAll('.cook-home .cook-probe').length!==expected.length) issues.push('Expected one badge per fixture channel');
    for(const entry of expected) {
      const {alias,channelName,cook,number,pool}=entry, name=alias+' / '+channelName;
      const matches=hosts.filter(el=>pool==='active'
        ? el.matches('.dish-head') && el.querySelector('.dish-assignment')?.innerText.replace(/\s+/g,' ').trim()===cook+' · '+name
        : el.matches('.probe-pool li') && el.querySelector('b')?.innerText.trim()===channelName &&
          el.querySelector('small')?.innerText.trim()===alias);
      if(matches.length!==1) {issues.push(name+': expected one matching '+pool+' row, found '+matches.length);continue;}
      const [host]=matches;
      const labels=host.querySelectorAll(pool==='active'?'.dish-assignment':'b,small');
      if(![...labels].every(visible)) issues.push(name+': assignment label hidden');
      if(pool==='active') {
        const subtitle=labels[0], style=getComputedStyle(subtitle), box=subtitle.getBoundingClientRect();
        const font=parseFloat(style.fontSize), weight=Number(style.fontWeight);
        if(font!==16 || weight!==600) issues.push(name+': assignment font '+font+'px/'+weight+', expected 16px/600');
        const range=document.createRange();range.selectNodeContents(subtitle);
        const lines=[...range.getClientRects()].filter(line=>line.width>0 && line.height>0);
        const lineCount=new Set(lines.map(line=>Math.round(line.top))).size;
        assignments.push({name,lineCount,font,weight});
        if(!lineCount || (innerWidth===320 && cook==='Grigliata di famiglia in terrazza' && lineCount<2)) issues.push(name+': expected visible wrapped subtitle at 320px');
        for(const line of lines) {
          clip(line,subtitle,host,name+' subtitle');
          if(!withinX(line,box) || !withinY(line,box)) issues.push(name+': subtitle line exceeds its text box');
        }
      }
      if(host.querySelectorAll('.cook-probe').length!==1) {issues.push(name+': missing or ambiguous badge');continue;}
      const actualPool=host.matches('.dish-head')?'active':host.closest('.probe-pool').parentElement.textContent.includes('Offline')?'offline':'online';
      if(actualPool!==pool) issues.push(name+': expected '+pool+' row, found '+actualPool);
      const badge=host.querySelector('.cook-probe'), svg=badge.querySelector('svg.probe-figure'), label=badge.querySelector('.probe-number');
      const template=document.createElement('template');template.innerHTML=entry.svg;
      if(badge.querySelectorAll('svg').length!==1 || !svg?.isEqualNode(template.content.firstElementChild)) issues.push(name+': original SVG missing or changed');
      if(!svg) continue;
      const b=badge.getBoundingClientRect(), s=svg.getBoundingClientRect();
      metrics.push({name,badge:size(b),svg:size(s),font:label?parseFloat(getComputedStyle(label).fontSize):null});
      if(!visible(badge) || !visible(svg) || s.width<18 || s.height<60 || !withinX(s,b) || !withinY(s,b)) issues.push(name+': artwork hidden, clipped or too small');
      clip(b,badge,host,name+' badge');boxes.push({name,b});
      if(badge.querySelectorAll('.probe-number').length!==1 || !label || label.closest('svg') || label.textContent.trim()!==number) {
        issues.push(name+': expected separate '+number+' text');
      } else {
        const range=document.createRange();range.selectNodeContents(label);
        const lines=[...range.getClientRects()].filter(r=>r.width>0);
        const font=parseFloat(getComputedStyle(label).fontSize);
        if(!visible(label) || font<16 || !lines.length) issues.push(name+': '+number+' not readable ('+font+'px)');
        for(const line of lines) {
          clip(line,label,host,name+' '+number);
          if(!withinX(line,b) || !withinY(line,b) || overlap(line,s)) issues.push(name+': '+number+' outside badge or overlapping artwork');
        }
      }
      // Text ranges reflect wrapped name lines, unlike a flex item's larger border box.
      const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
      for(let node=walker.nextNode();node;node=walker.nextNode()) {
        if(badge.contains(node) || !node.textContent.trim() || !visible(node.parentElement)) continue;
        const range=document.createRange();range.selectNodeContents(node);
        for(const line of range.getClientRects()) {clip(line,node.parentElement,host,name+' name');names.push({name,line});}
      }
    }
    for(const [i,{name,b}] of boxes.entries()) {
      for(const other of boxes.slice(i+1)) if(overlap(b,other.b)) issues.push(name+' overlaps badge '+other.name);
      for(const other of names) if(overlap(b,other.line)) issues.push(name+' overlaps name '+other.name);
    }
    for(const key of ['badge','svg']) if(metrics.some(m=>m[key].some((v,i)=>Math.abs(v-metrics[0][key][i])>tol))) {
      issues.push(key+' dimensions differ: '+metrics.map(m=>m.name+' '+m[key].join('x')).join('; '));
    }
    return {width:innerWidth,metrics,assignments,issues};
  },expected);
}

const gridTime=Date.parse('2026-12-03T17:42:00Z')/1000;
function gridFixture(count) {
  const names=[['Picanha','Costine','Salmone'],['Filetto','Verdure','Arrosto']];
  const devices=['terrazza','cucina'].map((id,b)=>{
    const alias=b?'Base cucina':'Base terrazza', active=count/2;
    const channels=Object.fromEntries([1,2,3,4].map(ch=>[ch,ch<=active
      ?dish(names[b][ch-1],{started:gridTime-2400,expires:gridTime+18000,target:59+ch+b*4,
        early_delta_c:3,chamber_band:{source:'ambient',low:100+ch,high:150+ch,delay:2,margin:1}})
      :free(ch)]));
    // At screenshot time Costine is 117 C (below 120); Verdure is already 155 C (above 152).
    if(!b)channels[2].chamber_band.low=120;
    const d=device(id,alias,channels);
    Object.assign(d.cook,{name:'Cena '+id,started:gridTime-3000});
    // Opposite slopes on the two P1s, and opposite slopes again for the oven.
    d.recent=Array.from({length:31},(_,i)=>{
      const at=gridTime-5-(30-i)*60;
      return {at,channels:Object.fromEntries(d.layout.map(({id:ch})=>{
        const temperature=32+Number(ch)*3+b*13+(b?-1:1)*i/4;
        const ambient=122+Number(ch)*5+b*8+(b?1:-1)*i/2;
        return [ch,{temperature,ambient,epoch:at,ambient_epoch:at,
          sensor_readings:{temperature:{value:temperature,epoch:at},ambient:{value:ambient,epoch:at}}}];
      }))};
    });
    for(const l of d.layout){
      const sensor='sensor.'+d.id+'_'+l.id;
      l.temperature_sensors=[{id:'temperature',group:'food',entity:sensor+'_food'},{id:'ambient',group:'ambient',entity:sensor+'_oven'}];
      l.battery_entity=sensor+'_battery';
      Object.assign(channels[l.id],d.recent.at(-1).channels[l.id],{generation:10*(b+1)+Number(l.id),battery:97-Number(l.id)*6-b*4});
    }
    return d;
  });
  return {...structuredClone(data),devices,capabilities:{ha_early_alert:true,grouped_probe_sensors:true}};
}

async function gridGeometry(page,fixture,width) {
  const devices=fixture.devices, tiles=page.locator('.cook-list > article[data-device][data-probe]');
  const boxes=await tiles.evaluateAll(els=>els.map(el=>{
    const {x,y,right,bottom,width,height}=el.getBoundingClientRect();
    const controlsBottom=el.querySelector('.dish-ops').getBoundingClientRect().bottom;
    return {x,y,right,bottom,width,height,controlsBottom};
  }));
  const count=devices.reduce((n,d)=>n+Object.values(d.channels).filter(c=>c.started!=null).length,0);
  assert.equal(boxes.length,count);
  const cols=width===320?1:count/2, sorted=boxes.sort((a,b)=>a.y-b.y || a.x-b.x);
  let prev;
  for(let i=0;i<count;i+=cols){
    const line=sorted.slice(i,i+cols).sort((a,b)=>a.x-b.x);
    for(const [j,b] of line.entries()){
      assert.ok(b.width>0 && b.height>0 && b.x>=-1 && b.right<=width+1,'Grid tile outside viewport');
      assert.ok(Math.abs(b.y-line[0].y)<1 && (!j || b.x>=line[j-1].right-1),'Overlapping or misaligned grid columns');
      assert.ok(Math.abs(b.bottom-line[0].bottom)<1,'Cards in the same row must have equal height');
      assert.ok(Math.abs(b.controlsBottom-line[0].controlsBottom)<1,'Card actions must have the same baseline');
      if(prev)assert.ok(Math.abs(b.x-prev[j].x)<1 && b.y>=Math.max(...prev.map(p=>p.bottom))-1,'Overlapping or misaligned rows');
    }
    prev=line;
  }
  const checkButtons=async(ctx,expected,scope)=>{
    const buttons=await ctx.locator('button[data-cook-action]').evaluateAll(els=>els.map(el=>{
      const r=el.getBoundingClientRect(), host=el.closest('article,.cohort')?.getBoundingClientRect();
      return {name:el.dataset.cookAction,ok:!el.disabled && el.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
        r.width>0 && r.height>0 && r.left>=-1 && r.right<=document.documentElement.clientWidth+1 &&
        (!host || (r.left>=host.left-1 && r.right<=host.right+1 && r.top>=host.top-1 && r.bottom<=host.bottom+1))};
    }));
    for(const name of expected)assert.equal(buttons.filter(b=>b.name===name && b.ok).length,1,scope+' / '+name);
  };
  await checkButtons(page.locator('.cook-heading'),['new'],'toolbar');
  for(const d of devices){
    const cohort=page.locator('.cohort').filter({has:page.locator('[data-cook-action="finish"][data-device="'+d.id+'"]')});
    assert.ok((await cohort.innerText()).includes(d.alias),'Base name in toolbar');
    await checkButtons(cohort,['add','finish'],d.alias);
    for(const [ch,c] of Object.entries(d.channels).filter(([,c])=>c.started!=null)){
      const tile=tiles.and(page.locator('[data-device="'+d.id+'"][data-probe="'+ch+'"]'));
      assert.equal(await tile.locator('h3').innerText(),c.name);
      assert.ok((await tile.locator('.dish-assignment').innerText()).includes(d.alias));
      await checkButtons(tile,['edit','extend','rest','finish-dish'],d.alias+' / P'+ch);
    }
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'Horizontal overflow');
}

async function gridComparison(page,fixture) {
  const keys=fixture.devices.flatMap((d,b)=>Object.entries(d.channels).filter(([,c])=>c.started!=null)
    .map(([ch,c])=>({key:JSON.stringify([d.id,ch]),name:c.name,base:d.alias,sign:b?1:-1})));
  const probes=page.locator('[data-compare-probe]'), lines=page.locator('[data-compare-line]');
  const mode=k=>page.locator('[data-compare-mode="'+k+'"]');
  const paths=()=>lines.evaluateAll(els=>Object.fromEntries(els.map(el=>{
    const len=el.getTotalLength(), a=el.getPointAtLength(0), b=el.getPointAtLength(len);
    let opacity=1;
    for(let n=el;n;n=n.parentElement)opacity*=Number(getComputedStyle(n).opacity);
    return [el.dataset.compareLine,{dx:b.x-a.x,dy:b.y-a.y,opacity,stroke:getComputedStyle(el).stroke}];
  })));
  for(const k of ['food','oven']){
    await mode(k).click();assert.equal(await mode(k).getAttribute('aria-pressed'),'true');
    assert.equal(await mode(k==='food'?'oven':'food').getAttribute('aria-pressed'),'false');
    const baseline=await paths();
    assert.equal(await lines.count(),keys.length);
    assert.deepEqual(Object.keys(baseline).sort(),keys.map(x=>x.key).sort(),'Separate curves for both P1s');
    assert.equal(await probes.count(),keys.length);
    for(const item of keys){
      const button=probes.filter({hasText:item.name}), p=baseline[item.key];
      assert.equal(await button.getAttribute('data-compare-probe'),item.key);
      assert.ok((await button.innerText()).includes(item.base),'Base missing from legend for '+item.name);
      assert.ok(p.opacity>0 && p.stroke!=='none' && p.dx>0 && Math.sign(p.dy)===(k==='food'?item.sign:-item.sign),
        k+' / '+item.key+': wrong or unpainted fixture curve');
      await button.click();assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('[data-compare-probe][aria-pressed="true"]').count(),1);
      const focused=await paths();
      for(const other of keys.filter(x=>x!==item))assert.ok(focused[other.key].opacity<focused[item.key].opacity,
        'Filter must emphasize its own curve: '+item.key+' vs '+other.key);
      await button.click();assert.equal(await button.getAttribute('aria-pressed'),'false');
      assert.deepEqual(await paths(),baseline,'Clearing focus must restore every curve');
    }
  }
  await mode('food').click();
}

async function gridTests(page,{action,fld,row,requests,latest,snap}) {
  await page.clock.setFixedTime(new Date(gridTime*1000));
  const desktop={width:1366,height:768};
  const reset=fixture=>page.evaluate(f=>{
    const p=window.panel;p.data=f;p.cookingDraft=null;p.error='';p.compareMode='food';p.compareProbe=null;
    window.requests=[];window.services=[];window.applyCook=true;window.gridMock=true;p.render(true);
  },fixture);
  const quiet=async(count=0)=>{
    assert.equal((await requests()).length,count,'Unexpected cook command');
    assert.deepEqual(await page.evaluate(()=>window.services),[],'Unexpected physical write');
  };
  const unequal=gridFixture(4), station=unequal.devices[0], left=station.channels[1], right=station.channels[2];
  unequal.devices=[station];
  station.alias='Station BBQ';
  Object.assign(left,{name:'Picanha',cook_name:'Picanha Intera',target:54,early_delta_c:5,battery:100,battery_suspect:true,
    chamber_band:{...left.chamber_band,low:220,high:250},chamber_state:'low',
    chamber_delivery:[{id:'ha',label:'Home Assistant',state:'accepted'}]});
  Object.assign(right,{name:'Brisket',cook_name:'Brisket',target:93,early_delta_c:0,chamber_band:null});
  await reset(unequal);
  const cards=page.locator('.cook-list>.cook-dish');
  const bounds=()=>cards.evaluateAll(els=>els.map(el=>{
    const b=el.getBoundingClientRect(), ops=el.querySelector('.dish-ops').getBoundingClientRect();
    return {top:b.top,bottom:b.bottom,height:b.height,actionsBottom:ops.bottom};
  }));
  const sameRow=async()=>{
    const [a,b]=await bounds();
    assert.ok(Math.abs(a.top-b.top)<1 && Math.abs(a.bottom-b.bottom)<1,'Unequal content must align both card edges');
    assert.ok(Math.abs(a.actionsBottom-b.actionsBottom)<1,'Unequal content must align actions');
  };
  await page.setViewportSize({width:1288,height:1009});
  await sameRow();
  await snap('cook-grid-aligned',page.locator('.cook-list'));
  const delivery=cards.first().locator('[data-section^="chamber-delivery:"] summary');
  await delivery.click();
  await sameRow();
  await delivery.click();
  await page.setViewportSize({width:390,height:844});
  const [a,b]=await bounds();
  assert.ok(b.top>=a.bottom && a.height>b.height,'Stacked cards keep the height required by their own content');
  await quiet();
  console.log('PASS equal-height row: mixed chamber, delivery and battery status; expanded detail; intrinsic mobile cards.');
  for(const n of [4,6]){
    const fixture=gridFixture(n);
    await reset(fixture);
    await page.setViewportSize(desktop);
    const geometry=await page.locator('.cook-home').evaluate(async home=>{
      window.scrollTo({top:0,left:0,behavior:'instant'});
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const bottoms=Array.from(home.querySelectorAll('.cook-list > article'),el=>el.getBoundingClientRect().bottom);
      return {width:innerWidth,height:innerHeight,last:bottoms.at(-1),lowest:bottoms.length?Math.max(...bottoms):null,
        compare:home.querySelector('.cook-compare')?.getBoundingClientRect().bottom};
    });
    const position=y=>Number.isFinite(y)?y.toFixed(1)+' px (margine '+(geometry.height-y).toFixed(1)+' px)':'assente';
    console.log('GEOMETRIA '+n+' pietanze, viewport '+geometry.width+'x'+geometry.height+
      ': ultima scheda.bottom='+position(geometry.last)+'; scheda piu bassa.bottom='+position(geometry.lowest)+
      '; .cook-compare.bottom='+position(geometry.compare));
    assert.ok(geometry.lowest<=desktop.height,'All dish controls fit the desktop fixture');
    if(n===4)assert.ok(geometry.compare<=desktop.height,'Four dishes and the comparison fit without scrolling');
    await snap('cook-grid-'+n+'-viewport',page);
    await gridGeometry(page,fixture,desktop.width);
    for(const viewport of [{width:320,height:780},desktop]){
      await page.setViewportSize(viewport);
      await gridGeometry(page,fixture,viewport.width);
    }
    await gridComparison(page,fixture);await quiet();
    for(const d of fixture.devices){
      await reset(fixture);
      const other=fixture.devices.find(x=>x.id!==d.id), c=d.channels[1], card=row(d.id,'1');
      const token={device_id:d.id,channel:'1',expected_session:d.cook.id,expected_generation:c.generation};
      const scoped=a=>page.locator('[data-cook-action="'+a+'"][data-device="'+d.id+'"]');
      let writes=0;
      const read=async(a)=>{
        await quiet(++writes);const req=await latest();assert.equal(req.action,a);
        assert.deepEqual(await page.evaluate(id=>window.panel.data.devices.find(d=>d.id===id),other.id),other,
          a+': changed the other base');
        return req.payload;
      };
      for(const a of ['edit','rest','extend']){
        await action(a,card).click();
        if(a==='edit')await fld('dish').fill('Nome da scartare');
        if(a==='extend')await fld('hours').fill('16');
        await action('cancel').click();await quiet(writes);
        assert.equal(await card.locator('h3').innerText(),c.name);
      }
      const prepareAdd=async()=>{
        await scoped('add').click();await fld('dish').fill('Patate '+d.id);await action('next').click();
        const options=await fld('assignment').locator('option').evaluateAll(els=>els.map(o=>o.value).filter(Boolean));
        assert.ok(options.length && options.every(v=>JSON.parse(v)[0]===d.id),'Cross-base probe assignment');
        await fld('assignment').selectOption(JSON.stringify([d.id,'4']));
        await fld('target').fill('72');await action('next').click();assert.ok(await page.locator('.cook-review').isVisible());
        await quiet(writes);
      };
      await prepareAdd();await action('cancel').click();await quiet(writes);
      await prepareAdd();await action('submit').click();
      const add=await read('start_dish');
      assert.equal(add.device_id,d.id);assert.equal(add.channel,'4');assert.equal(add.expected_session,d.cook.id);
      assert.equal(add.expected_generation,d.channels[4].generation);assert.equal(add.name,d.cook.name);
      assert.equal(add.settings.name,'Patate '+d.id);assert.equal(add.settings.target,72);
      assert.ok(await row(d.id,'4').isVisible());
      await action('extend',card).click();await fld('hours').fill('12');await quiet(writes);await action('submit').click();
      assert.deepEqual(await read('extend'),{...token,hours:12});
      await action('rest',card).click();await quiet(writes);await action('submit').click();
      assert.deepEqual(await read('rest'),token);assert.equal(await action('rest',card).count(),0);
      await action('edit',card).click();await fld('dish').fill(c.name+' nuova');await quiet(writes);await action('submit').click();
      assert.deepEqual(await read('configure'),{...token,settings:{name:c.name+' nuova'}});
      const finishToken={...token,expected_generation:token.expected_generation+1};
      const confirm=async(button,accept)=>{
        let message;
        const listener=async dlg=>{message=dlg.message();await (accept?dlg.accept():dlg.dismiss());};
        page.once('dialog',listener);
        try {await button.click();} finally {page.off('dialog',listener);}
        assert.ok(message,'Missing termination confirmation');
        for(const x of Object.values(other.channels).filter(c=>c.started))assert.ok(!message.includes(x.name),'Foreign dish in confirmation');
        return message;
      };
      for(const accept of [false,true]){
        const msg=await confirm(action('finish-dish',card),accept);
        assert.ok(msg.includes(c.name+' nuova') && msg.includes(d.alias));
        assert.ok(!msg.includes(d.channels[2].name),'Finish dish includes a sibling');
        if(!accept)await quiet(writes);else assert.deepEqual(await read('finish_dish'),finishToken);
      }
      assert.equal(await card.count(),0);assert.ok(await row(other.id,'1').isVisible());
      assert.ok(await row(d.id,'2').isVisible());
      for(const accept of [false,true]){
        const msg=await confirm(scoped('finish'),accept);
        assert.ok(msg.includes(d.alias) && !msg.includes(c.name+' nuova'));
        for(const name of [...Object.values(d.channels).slice(1,n/2).map(c=>c.name),'Patate '+d.id])assert.ok(msg.includes(name),name);
        if(!accept)await quiet(writes);else assert.deepEqual(await read('finish'),{device_id:d.id,expected_session:d.cook.id});
      }
      assert.equal(await page.locator('article[data-device="'+d.id+'"][data-probe]').count(),0);
      assert.ok(await row(other.id,'1').isVisible());
      // Simulate a subscription replacing the model between rendering a button and clicking it.
      for(const staleAction of ['finish','finish-dish']){
        await reset(fixture);
        await page.evaluate(({id,staleAction})=>{
          const p=window.panel;p.data=structuredClone(p.data);
          const d=p.data.devices.find(d=>d.id===id);
          if(staleAction==='finish')d.session=d.cook.id='replacement-session';
          else d.channels[1].generation++;
        },{id:d.id,staleAction});
        let prompted=false;const acceptStale=async dlg=>{prompted=true;await dlg.accept();};
        page.once('dialog',acceptStale);
        try {await (staleAction==='finish'?scoped('finish'):action('finish-dish',card)).click();}
        finally {page.off('dialog',acceptStale);}
        await quiet();assert.equal(prompted,false,staleAction+' offered to terminate a replacement');
      }
    }
    await reset(fixture);await gridGeometry(page,fixture,desktop.width);await quiet();
    await snap('cook-grid-'+n,page.locator('.cook-home'));
    if(n===4){
      const hot=row('cucina','2').filter({has:page.locator('.dish-oven[data-zone="high"]')});
      assert.equal(await hot.count(),1,'Verdure must show the above-maximum state in the preview');
      assert.ok(await row('terrazza','2').locator('.dish-oven[data-zone="low"]').isVisible(),'Costine must show the below-minimum state');
      await snap('cook-oven-card',hot);
    }
    console.log('PASS real cooking grid: '+n+' dishes, two P1s, responsive toolbar, both tracks and scoped commands on both bases.');
  }
}

async function multiProbeCookTests(page,{latest,snap}) {
  const set=fixture=>page.evaluate(data=>{window.panel.data=data;window.panel.config={};window.panel.render(true);},fixture);
  const fixture={devices:[
    device('one','Station',{'1':free(1),'4':free(4)}),
    device('two','Portatile',{'2':{...free(2),temperature:118},'3':free(3)},true)
  ],capabilities:{cross_device_cooks:true,ha_early_alert:true},history:[],cook_groups:[]};
  for(const d of fixture.devices){d.session=null;d.cook=null;}
  await set(fixture);
  const button=mode=>page.locator('[data-group-action="'+mode+'"]');
  const field=name=>page.locator('[data-group-form] [name="'+name+'"]');
  const submit=()=>page.locator('[data-group-form] [type=submit]').click();
  await button('start').click();
  await field('name').fill('Cappello del prete');
  await field('phase').fill('Affumicatura');
  await field('role0').selectOption('reference');
  await field('label0').fill('Parte spessa');
  await field('role1').selectOption('food');
  await field('role2').selectOption('chamber');
  await field('role3').selectOption('food');
  await field('target').fill('77');
  await field('early').fill('70');
  await submit();
  const result=await latest();
  assert.equal(result.action,'group_start');
  const {members,phase}=result.payload;
  assert.deepEqual(members.map(m=>[m.device_id,m.channel,m.role]),[['one','1','reference'],['one','4','food'],['two','2','chamber'],['two','3','food']]);
  assert.equal(phase.early_delta_c,7);
  assert.equal(phase.band.low,110);
  const current=structuredClone(fixture), group={id:'cook-one',name:result.payload.name,started:now-600,ended:null,revision:0,
    phases:[{...phase,at:now-600}],tasks:{},checkpoints:[],members:[]};
  for(const m of members){
    const d=current.devices.find(x=>x.id===m.device_id);
    d.session='session-'+d.id;d.cook={id:d.session,name:group.name,started:group.started};
    Object.assign(d.channels[m.channel],{name:m.name,started:group.started,expires:now+3600,armed:m.role!=='food',
      ...(m.role==='reference'?{target:77,early_delta_c:7}:{}),
      ...(m.role==='chamber'?{target:0,band:{...phase.band,source:'temperature'}}:{})});
    group.members.push({...m,source:'temperature',session:d.session,started:group.started,device_name:d.alias});
  }
  current.cook_groups.push(group);
  await set(current);
  assert.equal(await page.locator('[data-cook-group] .cook-dish').count(),4);
  assert.equal(await page.locator('[data-cook-group] .dish-oven').count(),0,'No wireless heads mixed into the dedicated chamber reading');
  await snap('cook-multi-probe',page.locator('.cook-home'));
  await button('phase').click();
  await field('phase').fill('Wrap');
  await field('target').fill('95');await field('early').fill('92');await field('oven').fill('145');
  await submit();
  const changed=await latest();assert.equal(changed.action,'group_phase');assert.equal(changed.payload.expected_revision,0);
  assert.deepEqual([changed.payload.phase.target,changed.payload.phase.band.low,changed.payload.phase.band.high],[95,135,155]);
  await button('phase').click();await field('phase').fill('Affumicatura e arrosto');
  await field('band_mode').selectOption('range');
  await field('low').fill('105');await field('high').fill('190');await field('margin').fill('3');
  await submit();
  assert.deepEqual((await latest()).payload.phase.band,{low:105,high:190,delay:5,margin:3});
  await button('check').click();await field('minutes').fill('30');await field('message').fill('Controlla il bark');await submit();
  const check=await latest();assert.equal(check.action,'group_timer');assert.equal(check.payload.message,'Controlla il bark');
  await button('finish-timer').click();await submit();
  const finish=await latest();assert.equal(finish.payload.minutes,20);assert.equal(finish.payload.kind,'finish');
  await page.locator('article[data-device=one][data-probe="1"] [data-cook-action=position]').click();
  assert.equal((await latest()).action,'probe_position');
  await page.evaluate(()=>{
    const p=window.panel,c=p.data.devices.find(d=>d.id==='one').channels['1'];
    Object.assign(c,{outside_food:true,food_in_position:false,temperature:1.5});
    p.render(true);
  });
  const removed=page.locator('article[data-device=one][data-probe="1"]');
  assert.match(await removed.locator('.dish-primary').innerText(),/Lettura fuori dalla pietanza.*1\.5°C/s);
  assert.match(await removed.locator('.dish-condition').innerText(),/Sonda fuori dalla pietanza/);
  await removed.locator('[data-cook-action=position]').click();
  assert.equal((await latest()).payload.outside,false);
  await set(current);
  const width=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.locator('[data-cook-group]').evaluate(el=>el.scrollWidth <= el.clientWidth+1));
  await snap('cook-multi-probe-mobile',page.locator('.cook-home'));
  await page.setViewportSize(width);
  await page.evaluate(({current,group,now})=>{
    const p=window.panel, closed={...group,ended:now,phases:[...group.phases,{...group.phases[0],name:'Wrap',at:now-300}]};
    const cookRows=current.devices.map(d=>({...d.cook,ended:now,device_id:d.id,device_name:d.alias,outcome:'finished',layout:d.layout}));
    window.groupArchives=Object.fromEntries(current.devices.map((d,i)=>[d.session,{summary:cookRows[i],events:[],samples:
      [now-600,now-570,now-540].map((at,index)=>({at,channels:Object.fromEntries(Object.keys(d.channels).map(ch=>
        [ch,{temperature:(d.id==='two' && ch==='2'?120:60)+index}]))}))}]));
    p.data={...current,cook_groups:[closed],history:cookRows};p.config={history:true};p.render(true);
  },{current,group,now});
  assert.equal(await page.locator('.archive-result').count(),1);
  await page.locator('[data-history-group-open]').click();
  await page.locator('canvas').waitFor();
  assert.equal(await page.locator('.archive-detail .legend span').count(),4);
  assert.ok(await page.locator('canvas').evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x>0)));
  await snap('cook-multi-probe-history',page.locator('.archive-detail'));
  await page.evaluate(()=>{window.groupArchives=null;window.panel.groupHistory=null;window.panel.historyLoading=null;window.requests=[];window.services=[];});
  console.log('PASS cross-device cook: assignment, phase, probe position, timers and grouped archive at desktop/mobile sizes.');
}

async function independentPreparationsTest(page,{latest,snap}) {
  const set=fixture=>page.evaluate(data=>{window.panel.data=data;window.panel.config={};window.panel.render(true);},fixture);
  const fixture={devices:[
    device('one','Station',{'1':free(1),'3':free(3),'4':free(4)}),
    device('two','Portatile',{'2':{...free(2),temperature:170}},true)
  ],capabilities:{cross_device_cooks:true,grouped_dishes:true,ha_early_alert:true},history:[],cook_groups:[]};
  for(const d of fixture.devices){d.session=null;d.cook=null;}
  await set(fixture);
  const button=mode=>page.locator('[data-group-action="'+mode+'"]');
  const field=name=>page.locator('[data-group-form] [name="'+name+'"]');
  const submit=()=>page.locator('[data-group-form] [type=submit]').click();
  await button('start').click();
  await field('name').fill('Pranzo al kamado');
  await field('dish_count').selectOption('2');
  await field('dish_name1').fill('Faraona');await field('dish_name2').fill('Coniglio');
  await field('role0').selectOption('dish:1');await field('role1').selectOption('dish:1');
  await field('role2').selectOption('dish:2');await field('role3').selectOption('chamber');
  assert.equal(await field('role0').locator('option[value="dish:1"]').textContent(),'Faraona');
  await field('target1').fill('75');await field('early1').fill('70');await field('target2').fill('75');await field('early2').fill('70');
  assert.ok(await field('probe_alerts1').isChecked());
  await field('probe_alerts2').uncheck();
  await field('band_mode').selectOption('range');await field('low').fill('105');await field('high').fill('190');
  await submit();
  const request=await latest();assert.equal(request.action,'group_start');
  assert.deepEqual(request.payload.dishes,{'1':'Faraona','2':'Coniglio'});
  assert.deepEqual(request.payload.members.map(x=>[x.channel,x.dish_id]),[['1','1'],['3','1'],['4','2'],['2',undefined]]);
  assert.equal(request.payload.phase.dishes['1'].early_delta_c,5);
  assert.equal(request.payload.phase.dishes['1'].probe_alerts,true);
  assert.equal(request.payload.phase.dishes['2'].probe_alerts,false);
  const current=structuredClone(fixture), group={id:'roasts',name:request.payload.name,started:now-600,ended:null,revision:0,
    phases:[{...request.payload.phase,at:now-600}],tasks:{},checkpoints:[],members:[],dishes:{
      '1':{name:'Faraona',ended:null,probe_count:2,fresh_count:2,minimum:74,status:'tracking'},
      '2':{name:'Coniglio',ended:null,probe_count:1,fresh_count:1,minimum:72,status:'tracking'}
    }};
  for(const [i,m] of request.payload.members.entries()){
    const d=current.devices.find(x=>x.id===m.device_id);
    d.session='session-'+d.id;d.cook={id:d.session,name:group.name,started:group.started};
    Object.assign(d.channels[m.channel],{name:m.name,started:group.started,expires:now+3600,armed:m.role==='chamber',
      temperature:[75,74,72,170][i],target:m.dish_id?75:0,early_delta_c:m.dish_id?5:0,
      ...(m.role==='chamber'?{band:{...request.payload.phase.band,source:'temperature'}}:{})});
    group.members.push({...m,source:'temperature',session:d.session,started:group.started,device_name:d.alias});
  }
  current.cook_groups.push(group);await set(current);
  const guinea=page.locator('[data-preparation-card="1"]'), rabbit=page.locator('[data-preparation-card="2"]');
  assert.match(await page.locator('.cook-home > .cook-heading h2').innerText(),/Pietanze in corso \(2\)/);
  assert.match(await page.locator('[data-cook-group]').innerText(),/Camera condivisa.*170\.0°C/s);
  assert.equal(await guinea.locator('.cook-dish').count(),2);
  assert.equal(await rabbit.locator('.cook-dish').count(),1);
  assert.match(await guinea.innerText(),/Minima 74\.0°C/);
  assert.doesNotMatch(await guinea.innerText(),/Obiettivo rilevato/);
  const initial=page.viewportSize();
  for(const width of [1180,390,320]){
    await page.setViewportSize({width,height:850});
    assert.ok(await page.locator('[data-cook-group]').evaluate(el=>el.scrollWidth <= el.clientWidth+1));
    if(width===390)await snap('cook-two-preparations-mobile',page.locator('.cook-home'));
  }
  await page.setViewportSize(initial);
  Object.assign(group.dishes['1'],{minimum:null,fresh_count:1,status:'waiting'});
  await set(current);
  assert.match(await guinea.innerText(),/Letture da verificare.*1\/2/);
  assert.doesNotMatch(await guinea.innerText(),/Minima /);
  page.once('dialog',dialog=>dialog.accept());
  await guinea.locator('[data-group-action=finish-preparation]').click();
  assert.deepEqual((await latest()).payload,{group_id:'roasts',expected_revision:0,dish_id:'1'});
  assert.equal((await latest()).action,'group_finish_dish');
  group.dishes['1'].ended=now;
  for(const ch of ['1','3'])Object.assign(current.devices[0].channels[ch],{started:null,armed:false});
  await set(current);
  assert.equal(await guinea.count(),0);
  assert.equal(await rabbit.locator('.cook-dish').count(),1);
  assert.equal(await page.locator('article[data-device=two][data-probe="2"]').count(),1);
  await button('phase').click();
  assert.equal(await field('target1').count(),0);
  assert.equal(await field('target2').inputValue(),'75');
  await button('close').click();
  await page.evaluate(()=>{window.requests=[];window.services=[];});
  console.log('PASS independent preparations: dual-probe minimum, missing status, shared chamber and scoped finish.');
}

async function browserTests() {
  const {chromium}=await import(process.env.COOK_PLAYWRIGHT?pathToFileURL(process.env.COOK_PLAYWRIGHT):'playwright');
  const browser=await chromium.launch({headless:true,...(process.env.COOK_BROWSER?{executablePath:process.env.COOK_BROWSER}:{})});
  try {
    await browserCases(browser,true);
    if(!['--grid-only','--oven-only','--group-only'].some(flag=>process.argv.includes(flag)))await browserCases(browser,false);
  } finally {await browser.close();}
}
async function browserCases(browser,gridOnly) {
  const page=await browser.newPage({viewport:{width:1180,height:850},locale:'it-IT',...(gridOnly?{timezoneId:'Europe/Rome'}:{})});
  try {
    const errors=[], denied=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()), name=url.pathname.slice(1);
      if(url.host==='cook.test' && name==='cook') return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;--primary-color:#126661;--divider-color:#cdd5d1;--secondary-text-color:#445850}</style>'});
      if(url.host==='cook.test' && /^inkbird-[a-z-]+\.(mjs|js)$/.test(name)) return route.fulfill({contentType:'application/javascript',body:await readFile(new URL('./www/inkbird-int/'+name,import.meta.url))});
      denied.push(url.href);await route.abort();
    });
    await page.goto('http://cook.test/cook');
    await page.evaluate(async({data,states})=>{
      // In HA this custom element draws MDI glyphs. Reserve its real footprint offline.
      customElements.define('ha-icon',class extends HTMLElement {
        connectedCallback(){this.style.cssText='display:inline-grid;width:20px;height:20px;place-items:center;vertical-align:middle;font:18px system-ui';
          const glyphs={'plus':'+','pencil-outline':'✎','clock-plus-outline':'◷','timer-outline':'◴','check-circle-outline':'✓','alarm-snooze':'◷','bell-off-outline':'◌','bell-outline':'♢','refresh':'↻','stop-circle-outline':'◼','grill':'♨','thermometer-probe':'♢'};
          this.textContent=glyphs[this.getAttribute('icon')?.slice(4)] || '·';}
      });
      await import('/inkbird-cook-panel.js');
      const p=window.panel=document.createElement('inkbird-cook-card');
      window.requests=[];
      window.services=[];
      p._hass={states,callService:async(domain,service,payload)=>{
        window.services.push({domain,service,payload});
        if(window.failPhysical) throw new Error('Rejected physical fixture');
        states[payload.entity_id].state=String(payload.value);
      },callWS:async message=>{
        window.requests.push(message);
        if(window.failOnce){window.failOnce=false;throw new Error('Rejected fixture');}
        const updated=structuredClone(p.data), {action,payload}=message;
        if(action==='history' && window.groupArchives)return structuredClone(window.groupArchives[payload.session_id]);
        const device=updated.devices.find(x=>x.id===payload.device_id);
        if(window.applyCook && ['configure','start_dish'].includes(action)) {
          const c=device.channels[payload.channel];
          Object.assign(c,payload.settings,{started:c.started??Date.now()/1000,generation:c.generation+1});
          if(!device.cook) device.cook={id:'new-session',name:payload.name};
          if(window.remapOnSave) {
            const l=device.layout.find(l=>l.id===payload.channel);
            l.control_entities=['number.replaced_probe_'+l.id+'_advance_command'];
            states[l.control_entities[0]]={state:'7'};
          }
        }
        if(window.gridMock && action==='extend')device.channels[payload.channel].expires=Date.now()/1000+3600*payload.hours;
        if(window.gridMock && action==='rest')device.channels[payload.channel].rest=Date.now()/1000+60*device.channels[payload.channel].rest_minutes;
        if(action==='finish_dish') Object.assign(device.channels[payload.channel],{started:null,armed:false,rest:null,snooze:null,generation:4});
        if(action==='finish') {device.session=null;device.cook=null;}
        return updated;
      }};
      p.data=data;p.config={};p.backendStatus='active';p.language='Italiano';
      document.body.append(p);clearInterval(p.clock);p.render(true);
    },{data,states});
    const action=(a,ctx=page)=>ctx.locator('[data-cook-action="'+a+'"]');
    const fld=k=>page.locator('[data-draft="'+k+'"]');
    const row=(device,probe)=>page.locator('article[data-device="'+device+'"][data-probe="'+probe+'"]');
    const requests=()=>page.evaluate(()=>window.requests);
    const latest=async()=>{const r=(await requests()).at(-1);assert.equal(r.type,'inkbird_cook_control/command');return r;};
    const snap=async(name,region,viewport)=>{
      const x=process.argv.find(a=>a.startsWith('--screenshots='));
      const only=process.argv.find(a=>a.startsWith('--screenshot-only='))?.slice('--screenshot-only='.length);
      const output=x?.slice('--screenshots='.length) || (gridOnly && process.env.COOK_GRID_SCREENSHOTS);
      if(!output || (only && !only.split(',').includes(name))) return;
      const dir=resolve(output);await mkdir(dir,{recursive:true});
      const path=join(dir,name+'.png');
      const previous=page.viewportSize();
      try {
        if(viewport) await page.setViewportSize(viewport);
        if(!region || region===page) await page.screenshot({path,fullPage:!region});
        else await region.screenshot({path});
      } finally {if(viewport) await page.setViewportSize(previous);}
    };
    async function layout() {
      const bad=await page.evaluate(()=>{
        const root=window.panel.shadowRoot, w=document.documentElement.clientWidth;
        return [...root.querySelectorAll('h1,h2,h3,button,input,select,summary,dd')].filter(el=>el.checkVisibility() && el.getBoundingClientRect().width>0).filter(el=>{
          const box=el.getBoundingClientRect();return box.right>w+1 || box.left<0 || el.scrollWidth>el.clientWidth+2;
        }).map(el=>el.textContent || el.outerHTML);
      }); assert.deepEqual(bad,[],'Visible controls fit their viewport');
    }
    if(gridOnly){
      if(process.argv.includes('--browser') || process.argv.includes('--group-only')){
        await multiProbeCookTests(page,{latest,snap});
        await independentPreparationsTest(page,{latest,snap});
        if(process.argv.includes('--group-only')){assert.deepEqual(errors,[]);assert.deepEqual(denied,[]);return;}
        await page.evaluate(fixture=>{window.panel.data=fixture;window.panel.config={};window.panel.render(true);},data);
      }
      const ovenOnly=process.argv.includes('--oven-only');
      if(ovenOnly || !process.argv.includes('--grid-only'))await ovenReadoutTests(page);
      if(!ovenOnly)await gridTests(page,{action,fld,row,requests,latest,snap});
      assert.deepEqual(errors,[]);assert.deepEqual(denied,[]);return;
    }
    await activeTrendTests(page,{row,snap});
    const probeIssues=[];
    let desktopSize;
    for(const width of [1180,390,320]) {
      await page.setViewportSize({width,height:width===1180?850:844});await layout();
      const report=await probeGeometry(page);
      assert.equal(report.width,width);
      if(report.issues.length) {
        probeIssues.push(...report.issues.map(issue=>width+'px: '+issue));
        console.error(width+'px probe geometry:',report.issues);
      } else {
        const m=report.metrics[0];
        const dimensions={badge:m.badge,svg:m.svg};
        if(width===1180) desktopSize=dimensions;
        if(desktopSize) assert.deepEqual(dimensions,desktopSize,width+'px: retain desktop probe and SVG dimensions');
        console.log('PASS '+width+'px: '+report.metrics.length+' probe badges '+m.badge.join('x')+', SVGs '+m.svg.join('x')+', minimum number font '+Math.min(...report.metrics.map(m=>m.font))+'px');
        console.log('PASS '+width+'px: '+report.assignments.length+' active subtitles at 16px/600; lines: '+report.assignments.map(a=>a.lineCount).join(', '));
      }
      await snap(width===1180?'overview-desktop':width===390?'overview-mobile':'overview-mobile-320');
      await snap('free-probes-'+width,page.locator('.probe-availability'));
      if(width===320) await snap('active-assignment-320',row('portable','1').locator('.dish-head'));
    }
    const rib=row('station','1'),cam=row('station','2'),steak=row('portable','1');
    assert.equal(await rib.locator('.delivery').isVisible(),false);
    await rib.locator('[data-section^="delivery:"] summary').click();assert.equal(await rib.locator('.delivery').isVisible(),true);
    await cam.locator(trendSection+' summary').click();assert.equal(await track(cam,'oven').locator('svg.spark').isVisible(),true);
    assert.equal(await track(cam,'food').count(),0);
    assert.equal(await action('rest',cam).count(),0);
    await action('snooze',rib).click();assert.deepEqual((await latest()).payload,{device_id:'station',channel:'1',expected_session:'session-station',expected_generation:3});
    assert.equal((await latest()).action,'snooze');
    await action('dismiss',rib).click();assert.equal((await latest()).action,'dismiss');
    await action('rest',steak).click();await action('submit').click();assert.equal((await latest()).action,'rest');assert.equal((await latest()).payload.device_id,'portable');
    const count=(await requests()).length;
    await action('new').click();await fld('event').fill('Cena di prova');await fld('preset').selectOption('smoke');
    await action('next').click();assert.equal(await fld('high').inputValue(),'');
    await action('next').click();assert.match(await page.getByRole('alert').innerText(),/limiti/);
    await fld('high').fill('100');await fld('low').fill('80');await fld('armed').uncheck();
    await page.evaluate(()=>window.panel.render());assert.equal(await fld('low').inputValue(),'80');
    await layout();await snap('wizard-mobile');
    await page.evaluate(()=>window.panel.data.devices[0].channels[3].ambient_epoch=null);
    await action('next').click();assert.match(await page.getByRole('alert').innerText(),/sensore selezionato/);
    await page.evaluate(()=>window.panel.data.devices[0].channels[3].ambient_epoch=Date.now()/1000);
    await action('next').click();assert.match(await page.locator('.cook-review').innerText(),/Spenti/);assert.equal((await requests()).length,count);
    await page.evaluate(()=>window.failOnce=true);await action('submit').click();
    assert.match(await page.getByRole('alert').innerText(),/Rejected fixture/);
    assert.equal(await fld('high').count(),0);
    await action('submit').click();assert.equal((await requests()).length,count+2);
    let req=await latest();assert.equal(req.action,'start_dish');assert.equal(req.payload.name,'Cena di prova');assert.equal(req.payload.settings.armed,false);
    assert.deepEqual(req.payload.settings.band,{low:80,high:100,source:'ambient',delay:2,margin:1});assert.equal(req.payload.hours,24);assert.equal(req.payload.channel,'3');
    await action('edit',rib).click();await fld('dish').fill('Costine nuove');
    await action('submit').click();assert.deepEqual((await latest()).payload.settings,{name:'Costine nuove'});
    await action('edit',cam).click();await fld('high').fill('110');await action('submit').click();
    assert.deepEqual((await latest()).payload.settings,{band:{low:80,high:110,source:'ambient',delay:1,margin:1}});
    await page.evaluate(()=>window.panel._hass.states['input_select.inkbird_unit'].state='°F');
    await action('edit',rib).click();assert.equal(await fld('target').inputValue(),'158');await fld('target').fill('161.6');
    assert.equal(await fld('min_temp').count(),0);await fld('stall').check();await page.locator('[data-section=stall-advanced] summary').click();
    assert.equal(await fld('min_temp').inputValue(),'104');await fld('min_temp').fill('105.8');await fld('rest_minutes').fill('12');await action('submit').click();
    req=await latest();assert.equal(req.payload.settings.target,72);assert.equal(req.payload.settings.stall.min_temp,41);assert.equal(req.payload.settings.rest_minutes,12);
    await page.evaluate(()=>window.panel._hass.states['input_select.inkbird_unit'].state='°C');
    await action('extend',rib).click();await fld('hours').fill('1');await action('submit').click();assert.match(await page.getByRole('alert').innerText(),/ore da adesso/);
    await fld('hours').fill('12');await action('submit').click();assert.equal((await latest()).action,'extend');assert.equal((await latest()).payload.hours,12);
    await action('add').filter({hasText:'Affumicatore'}).click();await fld('dish').fill('Verdure');await action('next').click();
    assert.doesNotMatch(await fld('assignment').innerText(),/Portatile/);await fld('armed').uncheck();await action('next').click();await action('submit').click();
    req=await latest();assert.equal(req.payload.name,'Affumicatore');assert.equal(req.payload.settings.target,0);assert.equal(req.payload.settings.armed,false);
    const confirmations=[];let accept=false;
    page.on('dialog',async dialog=>{confirmations.push(dialog.message());await (accept?dialog.accept():dialog.dismiss());});
    const finishAll=page.locator('[data-cook-action="finish"][data-device="station"]');
    const beforeClose=(await requests()).length;await finishAll.click();assert.equal((await requests()).length,beforeClose);
    assert.match(confirmations.at(-1),/Costine[\s\S]+Camera/);assert.doesNotMatch(confirmations.at(-1),/Filetto/);
    accept=true;
    await action('finish-dish',rib).click();assert.equal((await latest()).action,'finish_dish');assert.equal((await latest()).payload.channel,'1');assert.doesNotMatch(confirmations.at(-1),/Camera/);
    assert.equal(await rib.count(),0);assert.equal(await cam.count(),1);assert.equal(await steak.count(),1);
    await finishAll.click();assert.equal((await latest()).action,'finish');assert.match(confirmations.at(-1),/Camera/);assert.doesNotMatch(confirmations.at(-1),/Costine|Filetto/);
    assert.equal(await cam.count(),0);assert.equal(await steak.count(),1);
    await action('edit',steak).click();await fld('dish').fill('Bozza');
    const previous=(await requests()).length;await page.evaluate(()=>window.panel.data.devices[1].channels[1].generation++);
    await action('submit').click();assert.match(await page.getByRole('alert').innerText(),/cambiata/);
    await action('cancel').click();assert.equal((await requests()).length,previous);
    await page.evaluate(()=>{window.panel.config={history:true};window.panel.openDraft({name:'Da storico',device_id:'portable',channel:'2',target:52});window.panel.config={};window.panel.render(true);});
    assert.equal(await fld('dish').inputValue(),'Da storico');assert.equal(await fld('event').inputValue(),'Da storico');await action('cancel').click();
    await alertTests(page,{action,fld,row,requests,latest,snap});
    await groupedProbeTests(page,{action,fld,row,requests,latest,snap});
    assert.deepEqual(probeIssues,[],'Probe geometry regressions');
    assert.deepEqual(errors,[]);assert.deepEqual(denied,[]);console.log('PASS offline browser: 1180/390/320 px, atomic wizard, failed retry, per-dish actions and reminder timers, scoped close, concurrent edit and history reuse.');
  } finally {await page.close();}
}
async function alertTests(page,{action,fld,row,requests,latest,snap}) {
  const entity=n=>'number.station_probe_'+n+'_advance_command';
  const reset=async(options={})=>page.evaluate(({data,options})=>{
    const p=window.panel;
    p.data=data;p.cookingDraft=null;p.error='';p.language=options.language||'Italiano';
    if(options.modern!==false) p.data.capabilities={ha_early_alert:true,...(options.custom?{ha_early_alert_custom:true}:{})};
    const station=data.devices[0], states=p._hass.states;
    states['input_select.inkbird_unit'].state=options.unit||'C';
    for(const l of station.layout) {
      l.control_entities=['number.station_probe_'+l.id+'_advance_command'];
      states[l.control_entities[0]]={state:l.id==='3'?'7':'18'};
    }
    if(options.unavailable) states[station.layout[options.unavailable-1].control_entities[0]].state='unavailable';
    if(options.early!=null) station.channels[1].early_delta_c=options.early;
    if(options.target!=null) station.channels[1].target=options.target;
    if(options.newSession) {station.cook=null;station.session=null;station.channels[1].armed=false;station.channels[1].started=null;}
    window.requests=[];window.services=[];window.failOnce=false;window.failPhysical=false;window.remapOnSave=false;window.applyCook=true;
    p.render(true);
  },{data,options});
  const setup=async()=>{
    await action('new').click();await fld('event').fill('Cena');await fld('dish').fill('Arrosto');await action('next').click();
    await fld('assignment').selectOption('["station","3"]');await fld('target').fill('57');
  };
  const services=()=>page.evaluate(()=>window.services);
  const write=(n,value)=>({domain:'number',service:'set_value',payload:{entity_id:entity(n),value}});
  const checkNoWrites=async()=>{assert.deepEqual(await requests(),[]);assert.deepEqual(await services(),[]);};
  const review=page.locator('.cook-review');
  const ha=fld('early_delta_c'), hw=fld('prealarm'), link=fld('linked');

  for(const [language,message] of [['Italiano','Disponibile dopo il riavvio di Home Assistant'],['English','Available after Home Assistant restarts']]) {
    await reset({modern:false,language});await setup();
    const alerts=page.locator('fieldset').filter({has:fld('armed')});
    const status=alerts.getByText(message);
    assert.equal(await ha.count(),0,language+': legacy HA must not display a disabled Off selector');
    assert.equal(await status.isVisible(),true,language+': show restart status in HA alerts');
    await snap('ha-legacy-'+(language==='Italiano'?'it':'en'),alerts);
    const interactive='input,button,select,option,textarea,[role=combobox],[role=switch]';
    assert.equal(await status.evaluate((el,selector)=>!!(el.closest(selector)||el.querySelector(selector)),interactive),false);
    assert.equal(await link.count(),0);assert.equal(await hw.inputValue(),'');
    await fld('armed').uncheck();assert.equal(await ha.count(),0);
    await fld('armed').check();await checkNoWrites();
    await action('next').click();await action('submit').click();
    assert.equal('early_delta_c' in (await latest()).payload.settings,false);assert.deepEqual(await services(),[]);
  }

  await reset();await page.evaluate(()=>window.panel.openDraft({name:'Dal preset',target:57,device_id:'station',channel:'3',
    early_delta_c:20,prealarm:{raw:36},linked:true}));
  await action('next').click();assert.equal(await ha.inputValue(),'0');assert.equal(await hw.inputValue(),'');assert.equal(await link.isChecked(),false);
  await action('next').click();await action('submit').click();
  assert.equal('early_delta_c' in (await latest()).payload.settings,false);assert.deepEqual(await services(),[]);

  await reset({unit:'F',language:'English'});await action('edit',row('portable','1')).click();
  assert.equal(await hw.count(),0);assert.equal(await link.count(),0);assert.equal(await ha.count(),0,'Unarmed HA has no early alert selector');
  await fld('armed').check();assert.equal(await ha.isEnabled(),true);
  assert.equal(await ha.evaluate(el=>el.localName),'select','Original HA capability retains its five-choice selector');
  assert.equal(await page.locator('[data-early-slider]').count(),0);
  assert.deepEqual(await ha.locator('option').allTextContents(),['Disabled','18 °F','36 °F','54 °F','72 °F']);
  await ha.selectOption('20');await snap('ha-capable-en',page.locator('fieldset').filter({has:ha}));await action('submit').click();
  assert.deepEqual((await latest()).payload.settings,{armed:true,early_delta_c:20});assert.deepEqual(await services(),[]);
  await action('edit',row('portable','1')).click();assert.equal(await ha.inputValue(),'20','Reopened HA edit preserves the 36 °F lead as 20 °C');
  await action('cancel').click();
  await action('edit',row('station','2')).click();
  assert.equal(await hw.count(),0);assert.equal(await ha.count(),0);await action('cancel').click();

  await reset();
  for(const offset of [10,20,30,40,0]) {
    await action('edit',row('station','1')).click();assert.equal(await ha.isEnabled(),true);
    await ha.selectOption(String(offset));await action('submit').click();
    assert.deepEqual((await latest()).payload.settings,{early_delta_c:offset});
    await action('edit',row('station','1')).click();assert.equal(await ha.inputValue(),String(offset),'Reopen saved offset '+offset);
    await action('cancel').click();
  }
  assert.deepEqual(await services(),[],'Independent HA edits must not change thermometer settings');

  await reset({early:20});await action('edit',row('station','1')).click();
  assert.equal(await ha.inputValue(),'20');assert.equal(await hw.inputValue(),'');assert.equal(await link.isChecked(),false);
  await action('submit').click();await checkNoWrites();
  await action('edit',row('station','1')).click();await hw.selectOption('54');await action('submit').click();
  assert.deepEqual(await requests(),[]);assert.deepEqual(await services(),[write(1,54)]);
  await action('edit',row('station','1')).click();await hw.selectOption('54');await action('submit').click();
  assert.deepEqual(await requests(),[]);assert.deepEqual(await services(),[write(1,54)],'unchanged physical setting is not rewritten');
  await action('edit',row('station','1')).click();await link.check();await ha.selectOption('0');await action('submit').click();
  assert.deepEqual((await latest()).payload.settings,{early_delta_c:0});assert.deepEqual(await services(),[write(1,54),write(1,0)]);

  await reset();await setup();await hw.selectOption('72');await fld('role').selectOption('band');
  assert.equal(await hw.count(),0);await fld('role').selectOption('core');assert.equal(await hw.inputValue(),'');
  await link.check();await fld('assignment').selectOption('["portable","2"]');assert.equal(await link.count(),0);
  await fld('assignment').selectOption('["station","3"]');assert.equal(await link.isChecked(),false);assert.equal(await hw.inputValue(),'');
  await link.check();await link.uncheck();assert.equal(await hw.inputValue(),'');
  await hw.selectOption('36');await action('back').click();await fld('preset').selectOption('mine');await action('next').click();
  assert.equal(await hw.inputValue(),'');assert.equal(await link.isChecked(),false);await action('cancel').click();await checkNoWrites();

  await reset({newSession:true});await setup();await ha.selectOption('10');await link.check();await action('next').click();
  assert.match(await review.innerText(),/47\.0°C/);assert.match(await review.innerText(),/10 °C prima/);assert.match(await review.innerText(),/Solo anticipi/);
  await checkNoWrites();await page.evaluate(()=>window.failOnce=true);await action('submit').click();
  assert.match(await page.getByRole('alert').innerText(),/Rejected fixture/);assert.deepEqual(await services(),[]);
  await page.evaluate(()=>window.failPhysical=true);await action('submit').click();
  assert.match(await page.getByRole('alert').innerText(),/Cottura salvata in HA.*non confermato.*Rejected physical/);
  assert.equal(await action('submit').count(),0);assert.equal((await requests()).length,2);
  const start=await latest();assert.equal(start.payload.settings.target,57);assert.equal(start.payload.settings.early_delta_c,10);
  assert.deepEqual(await services(),[write(3,18)]);
  await page.evaluate(()=>window.failPhysical=false);await action('edit',row('station','3')).click();
  assert.equal(await link.isChecked(),false);assert.equal(await hw.inputValue(),'');assert.equal(await ha.inputValue(),'10');
  await hw.selectOption('18');await action('submit').click();assert.equal((await requests()).length,2);
  assert.deepEqual(await services(),[write(3,18),write(3,18)]);

  await reset();await setup();await link.check();await ha.selectOption('40');
  assert.match(await page.locator('.cook-form').innerText(),/obiettivo della pietanza.*Il termometro usa il proprio obiettivo/);
  await fld('armed').uncheck();assert.equal(await link.count(),0);assert.equal(await hw.inputValue(),'');
  await action('next').click();await action('submit').click();
  assert.equal('early_delta_c' in (await latest()).payload.settings,false);assert.deepEqual(await services(),[]);

  await reset();await setup();await link.check();await ha.selectOption('30');await action('next').click();
  assert.match(await review.innerText(),/Avviso a 27\.0°C/);assert.match(await review.innerText(),/30 °C prima/);
  await action('submit').click();assert.equal((await latest()).payload.settings.early_delta_c,30);
  assert.deepEqual(await services(),[write(3,54)]);

  await reset();await setup();await ha.selectOption('10');await hw.selectOption('72');await action('next').click();
  assert.match(await review.innerText(),/47\.0°C/);assert.match(await review.innerText(),/40 °C prima/);
  await page.evaluate(()=>window.panel._hass.states['number.station_probe_3_advance_command'].state='36');
  await action('submit').click();assert.match(await page.getByRole('alert').innerText(),/cambiati/);await checkNoWrites();
  await action('back').click();await hw.selectOption('');await hw.selectOption('72');await action('next').click();await action('submit').click();
  assert.equal((await latest()).payload.settings.early_delta_c,10);assert.deepEqual(await services(),[write(3,72)]);

  await reset({unavailable:4});await setup();assert.equal(await hw.isDisabled(),true);assert.equal(await link.count(),0);
  await ha.selectOption('10');await action('next').click();await action('submit').click();
  assert.equal((await latest()).payload.settings.early_delta_c,10);assert.deepEqual(await services(),[]);
  await reset();await setup();await link.check();await ha.selectOption('30');await action('next').click();
  await page.evaluate(()=>window.panel.data.devices[0].channels[3].generation++);
  await action('submit').click();assert.match(await page.getByRole('alert').innerText(),/cambiati/);await checkNoWrites();
  await reset();await setup();await hw.selectOption('72');await action('next').click();
  await page.evaluate(()=>window.remapOnSave=true);await action('submit').click();
  assert.match(await page.getByRole('alert').innerText(),/Cottura salvata in HA.*non confermato/);
  assert.equal((await latest()).action,'start_dish');assert.equal(await action('submit').count(),0);assert.deepEqual(await services(),[]);
  console.log('PASS mocked prealarms: legacy and capable HA, both units, independent and linked offsets, draft resets, stale identity and partial saves.');
  await customAlertTests(page,{reset,action,fld,row,requests,services,checkNoWrites,write});
}

async function customAlertTests(page,{reset,action,fld,row,requests,services,checkNoWrites,write}) {
  const enabled=fld('early_enabled'),number=fld('early_temp'),slider=page.locator('[data-early-slider]'),preview=page.locator('[data-early-preview]');
  const edit=()=>action('edit',row('station','1')).click(), submit=action('submit'), link=fld('linked'), physical=fld('prealarm');
  const value=el=>el.evaluate(node=>node.valueAsNumber);
  const saved=()=>page.evaluate(()=>({target:window.panel.data.devices[0].channels[1].target,
    early:window.panel.data.devices[0].channels[1].early_delta_c,presets:window.panel.data.presets}));
  const begin=async(unit='C',early=5)=>{
    await reset({custom:true,target:54,early,unit,language:'English'});
    await page.evaluate(()=>{window.earlyEvents=[];});await edit();
    assert.equal(await enabled.count(),1,'Custom capability: expected the HA early alert checkbox');
    assert.equal(await enabled.getAttribute('type'),'checkbox');
    assert.equal(await enabled.isChecked(),early>0,'Hydration must respect the saved delta');
  };
  const pair=async(expected)=>{
    assert.equal(await value(number),expected,'Number must show the absolute notice temperature');
    assert.equal(await value(slider),expected,'Slider must show the same temperature before blur or submit');
  };
  const slide=async(n)=>slider.evaluate((el,n)=>{
    el.value=String(n);el.dispatchEvent(new Event('input',{bubbles:true}));
  },n);
  const committed=async(expected,physicalWrites=[])=>{
    const calls=await requests();
    assert.equal(calls.length,1,'One explicit save must emit only one cook command');
    assert.equal(calls[0].type,'inkbird_cook_control/command');
    assert.equal(calls[0].action,'configure');assert.equal(calls[0].payload.device_id,'station');assert.equal(calls[0].payload.channel,'1');
    const patch=calls[0].payload.settings;
    assert.deepEqual(Object.keys(patch),['early_delta_c'],'Edit must not patch the base target, other settings or presets');
    assert.ok(Number.isFinite(patch.early_delta_c) && Math.abs(patch.early_delta_c-expected)<0.001,
      'Expected Celsius delta '+expected+', received '+patch.early_delta_c);
    assert.deepEqual(await services(),physicalWrites);
    assert.deepEqual(await saved(),{target:54,early:patch.early_delta_c,presets:data.presets});
  };
  await page.evaluate(()=>{
    const root=window.panel.shadowRoot;
    for(const type of ['input','change']) root.addEventListener(type,event=>{
      if(event.target.matches('[data-draft="early_enabled"],[data-draft="early_temp"],[data-early-slider]')) window.earlyEvents.push(type);
    },true);
  });

  for(const [unit,target,min,max,initial,displayed,delta] of [
    ['C',54,14,53.9,49,48,6],['F',129.2,57.2,129.1,120.2,118.3,(129.2-118.3)/1.8],
  ]) {
    await begin(unit);assert.equal(await value(fld('target')),target);
    assert.equal(await number.getAttribute('type'),'number');assert.equal(await slider.getAttribute('type'),'range');
    for(const control of [number,slider]) {
      assert.equal(await control.isVisible(),true);assert.equal(await control.isEnabled(),true);
      assert.deepEqual(await control.evaluate(el=>[el.min,el.max,el.step].map(v=>v===''?null:Number(v))),[min,max,0.1]);
    }
    await page.evaluate(()=>window.panel.render(true));await pair(initial);await checkNoWrites();
    assert.deepEqual(await page.evaluate(()=>window.earlyEvents),[],'Hydration and forced rendering must not emit input/change events');
    const snapshot=await saved(),expectedPreview=displayed.toFixed(1)+'°'+unit;
    await number.fill('');await number.pressSequentially(String(displayed));
    await pair(displayed);assert.equal(await number.evaluate(el=>el.matches(':focus')),true,'Typing a decimal must retain focus');
    assert.ok(await page.evaluate(()=>window.earlyEvents.includes('input')),'Event observer must see real user input');
    assert.ok((await preview.innerText()).includes(expectedPreview),'Number input preview: '+expectedPreview);
    await slide(max);await pair(max);await slide(min);await pair(min);
    await slide(displayed);await pair(displayed);assert.ok((await preview.innerText()).includes(expectedPreview),'Slider input preview: '+expectedPreview);
    await fld('target').fill(String(target+2));await pair(displayed);
    assert.ok((await preview.innerText()).includes(expectedPreview),'Changing target must preserve the absolute notice temperature');
    assert.equal(Number(await slider.getAttribute('max')),max+2);
    await fld('target').fill(String(target));
    assert.deepEqual(await saved(),snapshot,'Draft input must not mutate channel or presets');
    await checkNoWrites();await submit.click();await committed(delta);
    await edit();await pair(displayed);await action('cancel').click();
  }
  await begin('C',0);await enabled.check();await pair(49);await checkNoWrites();
  await number.fill('48');await submit.click();await committed(6);
  await begin();await enabled.uncheck();await checkNoWrites();await submit.click();await committed(0);

  await begin();await number.fill('48');await fld('target').fill('56');await pair(48);await checkNoWrites();
  await submit.click();
  assert.deepEqual((await requests()).map(r=>[r.action,r.payload.settings]),[['configure',{target:56,early_delta_c:8}]]);
  assert.deepEqual(await services(),[]);assert.deepEqual((await saved()).presets,data.presets);

  // A partial exponent is native badInput, not a coerced zero or a valid saved temperature.
  for(const [unit,bad] of [['C',''],['C','e'],['C','13.9'],['C','54'],['C','55'],['F','57.1'],['F','129.2']]) {
    await begin(unit);await number.fill('');
    if(bad==='e') {await number.press('e');assert.equal(await number.evaluate(el=>el.validity.badInput),true);}
    else if(bad) await number.fill(bad);
    if(await submit.isEnabled()) await submit.click();
    await checkNoWrites();assert.equal(await number.isVisible(),true,'Invalid '+unit+' notice '+JSON.stringify(bad)+' must not close the editor');
    assert.equal((await saved()).early,5);await action('cancel').click();
  }
  for(const [unit,temp,nearDelta,allowed] of [['C',43.9,10.1,[10,20,30,40]],['F',111.1,18.1/1.8,[18,36,54,72]]]) {
    await begin(unit,10);
    assert.deepEqual(await physical.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','0','18','36','54','72']);
    await link.check();await number.fill(String(temp));await pair(temp);
    assert.ok(!await link.count() || !await link.isChecked(),'A noncanonical HA lead must detach the physical intent');
    assert.equal(await physical.inputValue(),'','Do not retain a rounded physical setting');
    // Option text in the closed physical dropdown is not a visible explanation.
    const explanation=await page.locator('.cook-form').evaluate(form=>{
      const walker=document.createTreeWalker(form,NodeFilter.SHOW_TEXT),text=[];
      for(let node=walker.nextNode();node;node=walker.nextNode()) {
        const el=node.parentElement;
        if(!el.closest('select,option,datalist,style,script') && el.checkVisibility({opacityProperty:true,visibilityProperty:true})) text.push(node.textContent);
      }
      return text.join(' ');
    });
    for(const n of allowed) assert.match(explanation,new RegExp('\\b'+n+'\\b'),'Explain available thermometer leads in '+unit);
    await checkNoWrites();await submit.click();await committed(nearDelta);
  }
  await begin('C',10);await link.check();await slide(34);await pair(34);assert.equal(await link.isChecked(),true);
  await checkNoWrites();await submit.click();await committed(20,[write(1,36)]);

  for(const source of ['picker','seed']) for(const id of ['food-steak','personal-steak','food-chicken']) {
    await reset({custom:true,language:'English'});
    const preset=data.presets.find(p=>p.id===id);
    if(source==='picker') {
      await action('new').click();await fld('preset').selectOption(id);
    } else {
      // The library handoff carries the ID, not the backend's early-alert descriptor.
      await page.evaluate(seed=>window.panel.openDraft(seed),{preset_id:id,name:preset.name,target:preset.target});
    }
    await action('next').click();assert.equal(await enabled.isChecked(),id==='food-steak',source+' preset '+id);
    if(id==='food-steak') {
      await pair(52);await checkNoWrites();await action('next').click();await submit.click();
      assert.deepEqual((await requests()).map(r=>[r.action,r.payload.settings.early_delta_c]),[['start_dish',5]]);
    } else {await action('cancel').click();await checkNoWrites();}
    assert.deepEqual(await services(),[]);assert.deepEqual((await saved()).presets,data.presets);
  }
  await reset({custom:true,language:'English'});
  await page.evaluate(()=>{delete window.panel.data.presets.find(p=>p.id==='food-steak').early_delta_c;});
  await action('new').click();await fld('preset').selectOption('food-steak');await action('next').click();
  assert.equal(await enabled.isChecked(),false,'The descriptor, not a hardcoded ID or display name, supplies the preset default');
  await action('cancel').click();await checkNoWrites();
  console.log('PASS custom HA early alert: absolute C/F inputs, preview and bounds, preset descriptors, HA-only deltas and exact physical linking.');
}
async function groupedProbeTests(page,{action,fld,row,requests,latest,snap}) {
  const reset=async(unit='C',capable=true)=>page.evaluate(({data,unit,capable})=>{
    const p=window.panel, now=Date.now()/1000;
    const multi=structuredClone(data.devices[0]);
    Object.assign(multi,{id:'multi',model:'int14s_bw',alias:'Multi'});multi.cook.id=multi.session='session-multi';
    data.devices.push(multi);
    for(const d of data.devices) for(const l of d.layout) {
      const c=d.channels[l.id], ids=d.id==='portable'?['temperature']:d.id==='multi'?['food_1','food_2','food_3','food_4','ambient']:['temperature','ambient'];
      l.temperature_sensors=ids.map(id=>({id,group:id==='ambient'?'ambient':'food',entity:'sensor.'+d.id+'_'+l.id+'_'+id}));
      c.sensor_readings=Object.fromEntries(ids.map((id,i)=>[id,{value:id==='ambient'?110:51+i,epoch:now-5}]));
      if(d.id==='multi'){
        c.sensor_readings.food_3.epoch=now-300;delete c.sensor_readings.food_4;
        if(l.id==='1')c.food_sensor='food_2';
        l.ambient_entity=null; // Only the descriptor grants a chamber reading.
      }
      if(d.id==='station' && l.id==='4'){
        c.sensor_readings.temperature.epoch=now-300;c.sensor_readings.ambient.value=null;
      }
    }
    data.capabilities={ha_early_alert:true,ha_early_alert_custom:true,grouped_probe_sensors:capable};
    p.data=data;p.cookingDraft=null;p.error='';p.language='Italiano';p._hass.states['input_select.inkbird_unit'].state=unit;
    window.requests=[];window.services=[];window.applyCook=true;window.remapOnSave=false;window.failPhysical=false;p.render(true);
  },{data,unit,capable});
  const free=(device,n)=>page.locator('.probe-pool li[data-device="'+device+'"][data-probe="'+n+'"]');
  const assigned=(d,n)=>(n==='1' || (d!=='portable' && n==='2'))?row(d,n):free(d,n);
  const start=async(device,n,target)=>{
    await action('new').click();await fld('event').fill('Cena');await fld('dish').fill('Bistecca');await action('next').click();
    await fld('assignment').selectOption(JSON.stringify([device,n]));await fld('target').fill(target);
  };
  const edit=(device,n)=>action('edit',row(device,n)).click();
  const submit=()=>action('submit').click(),next=()=>action('next').click();
  const chamber=fld('chamber_enabled'),food=fld('food_sensor');
  const noHardware=async()=>assert.deepEqual(await page.evaluate(()=>window.services),[]);
  const rule={source:'ambient',mode:'target',target:110,tolerance:5,low:105,high:115,delay:2,margin:1};
  await reset();
  for(const [device,count] of [['station',4],['portable',3],['multi',4]])for(let n=1;n<=count;n++){
    const host=assigned(device,String(n));
    assert.equal(await host.locator('.cook-probe svg').count(),1,device+' physical probe '+n);
    assert.match(await host.locator('[data-reading=food]').innerText(),/Temperatura della pietanza/);
    assert.equal(await host.locator('[data-reading=oven]').count(),device==='portable'?0:1);
    const detail=host.locator('details[data-section^="food-points:"]');
    assert.equal(await detail.locator('[data-sensor-id]').count(),device==='multi'?4:0);
    if(device==='multi')assert.equal(await detail.evaluate(el=>el.open),false);
    if(device==='portable')assert.match(await host.locator('svg.probe-figure').getAttribute('aria-label'),n===1?/built-in tip/:/external probe/);
  }
  assert.match(await free('station','4').locator('[data-reading=food]').innerText(),/51\.0°C.*Non recente/);
  assert.match(await free('station','4').locator('[data-reading=oven]').innerText(),/Offline/);
  assert.match(await row('multi','1').locator('[data-reading=food]').innerText(),/52\.0°C/);
  await free('multi','3').locator('details summary').click();
  assert.match(await free('multi','3').locator('[data-sensor-id=food_3]').innerText(),/53\.0°C.*Non recente/);
  assert.match(await free('multi','3').locator('[data-sensor-id=food_4]').innerText(),/Offline/);
  assert.match(await free('multi','3').locator('[data-reading=oven]').innerText(),/Forno\/BBQ[\s\S]*110\.0°C.*Aggiornata/);
  await page.evaluate(()=>{window.panel.language='English';window.panel.render(true);});
  assert.match(await row('multi','1').locator('[data-reading=oven]').innerText(),/Oven\/BBQ/);
  assert.match(await free('multi','3').locator('[data-sensor-id=food_3]').innerText(),/Stale/);
  await start('portable','2','54');assert.equal(await chamber.count(),0);assert.equal(await food.count(),0);
  assert.doesNotMatch(await fld('role').innerText(),/core and chamber/i);
  assert.equal(await fld('prealarm').count(),0);await action('cancel').click();

  // Both streams use the same output ID. Only the notice ID distinguishes a retry.
  await page.evaluate(()=>{
    const c=window.panel.data.devices[0].channels[1];
    c.notice_id='food-notice';c.delivery=[{id:'ha',label:'Food output',state:'error'}];
    c.chamber_notice_id='room-notice';c.chamber_delivery=[{id:'ha',label:'Room output',state:'unknown'}];
    window.panel.render(true);
  });
  const dish=row('station','1'),primary=dish.locator('[data-section^="delivery:"]'),room=dish.locator('[data-section^="chamber-delivery:"]');
  await primary.locator('summary').click();await room.locator('summary').click();
  assert.match(await primary.innerText(),/Food core[\s\S]*Food output/);assert.doesNotMatch(await primary.innerText(),/Room output/);
  assert.match(await room.innerText(),/External head \(chamber\)[\s\S]*Room output/);assert.doesNotMatch(await room.innerText(),/Food output/);
  await action('retry',room).click();await action('retry',primary).click();
  assert.deepEqual((await requests()).map(r=>[r.action,r.payload]),[['retry',{notice_id:'room-notice',output_id:'ha'}],['retry',{notice_id:'food-notice',output_id:'ha'}]]);
  await page.evaluate(()=>{window.panel.data.devices[0].channels[1].chamber_notice_id='new-room-notice';});
  await action('retry',room).click();assert.equal((await requests()).length,2,'A stale chamber button cannot retry a newer notice');
  await page.evaluate(()=>{window.panel.data.devices[0].channels[1].delivery=[];window.panel.render(true);});
  assert.equal(await primary.count(),0);await action('retry',room).click();
  assert.deepEqual((await latest()).payload,{notice_id:'new-room-notice',output_id:'ha'});

  for(const [unit,target,center,tolerance,review] of [['C','54','110','5','105.0°C – 115.0°C'],['F','129.2','230','9','221.0°F – 239.0°F']]){
    await reset(unit);await start('multi','3',target);assert.equal(await fld('prealarm').count(),0);
    assert.deepEqual(await fld('role').locator('option').allTextContents(),['Pietanza','Solo forno/BBQ']);
    assert.equal(await food.inputValue(),'food_1');
    assert.equal(await food.isVisible(),false);await page.locator('[data-section=food-point] summary').click();
    assert.deepEqual(await food.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),['food_1','food_2','food_3','food_4']);
    for(const id of ['food_3','food_4']){
      await food.selectOption(id);await next();assert.match(await page.getByRole('alert').innerText(),/non ha letture recenti/);
    }
    await food.selectOption('food_2');await chamber.check();assert.equal(await fld('chamber_mode').inputValue(),'range');
    assert.equal(await fld('chamber_low').inputValue(),'');assert.equal(await fld('chamber_high').inputValue(),'');
    await fld('chamber_mode').selectOption('target');assert.equal(await fld('chamber_target').inputValue(),'');
    assert.equal(await fld('chamber_delay').isVisible(),false);assert.equal(await fld('chamber_margin').isVisible(),false);
    assert.equal(await fld('chamber_tolerance').inputValue(),'');await next();assert.match(await page.getByRole('alert').innerText(),/tolleranza/);
    await fld('chamber_target').fill(center);await fld('chamber_tolerance').fill(tolerance);await next();
    const summary=await page.locator('.cook-review').innerText();
    assert.match(summary,/Cuore 2/);assert.match(summary,/Testa esterna \(camera\)/);
    assert.ok(summary.includes(review));assert.ok(summary.includes(center+'.0°'+unit+' ± '+tolerance+' °'+unit));
    if(unit==='C')await snap('cook-heart-chamber-point',page.locator('.cook-form'),{width:840,height:720});
    assert.deepEqual(await requests(),[]);await noHardware();
    await page.evaluate(()=>window.panel.data.devices[2].channels[3].sensor_readings.ambient.epoch=0);
    await submit();assert.match(await page.getByRole('alert').innerText(),/camera non ha letture recenti/);assert.deepEqual(await requests(),[]);
    await page.evaluate(()=>window.panel.data.devices[2].channels[3].sensor_readings.ambient.epoch=Date.now()/1000);
    await submit();
    assert.deepEqual(await latest(),{type:'inkbird_cook_control/command',action:'start_dish',payload:{device_id:'multi',channel:'3',
      expected_session:'session-multi',expected_generation:1,name:'Cena',hours:24,settings:{name:'Bistecca',target:54,armed:true,
        band:null,rest_auto:false,rest_minutes:null,stall:{enabled:false},food_sensor:'food_2',chamber_band:rule}}});
    await edit('multi','3');assert.equal(await food.inputValue(),'food_2');assert.equal(await fld('chamber_mode').inputValue(),'target');
    assert.equal(await fld('chamber_target').inputValue(),center);assert.equal(await fld('chamber_tolerance').inputValue(),tolerance);
    await submit();assert.equal((await requests()).length,1,'Hydration must not send a configure');
    await edit('multi','3');await page.locator('[data-section=food-point] summary').click();await food.selectOption('food_1');await submit();
    assert.deepEqual((await latest()).payload.settings,{food_sensor:'food_1'},'Sensor-only edit preserves chamber settings');
    await edit('multi','3');await fld('chamber_mode').selectOption('range');
    await fld('chamber_low').fill('120');await fld('chamber_high').fill('120');await submit();
    assert.match(await page.getByRole('alert').innerText(),/limiti camera/);
    await fld('chamber_low').fill(unit==='C'?'90':'194');await fld('chamber_high').fill(unit==='C'?'120':'248');await submit();
    assert.deepEqual((await latest()).payload.settings,{chamber_band:{source:'ambient',low:90,high:120,delay:2,margin:1}});
    await edit('multi','3');assert.equal(await fld('chamber_mode').inputValue(),'range');await chamber.uncheck();await submit();
    assert.deepEqual((await latest()).payload.settings,{chamber_band:null});await noHardware();
  }
  await reset();await start('station','3','54');await chamber.check();await fld('chamber_mode').selectOption('target');
  await fld('chamber_target').fill('110');await fld('chamber_tolerance').fill('1');await next();await submit();
  assert.deepEqual((await latest()).payload.settings.chamber_band,{...rule,tolerance:1,low:109,high:111,margin:0.5});
  await edit('station','3');await fld('chamber_mode').selectOption('range');
  await fld('chamber_low').fill('109.1234567');await fld('chamber_high').fill('109.2234567');await submit();
  const narrow=(await latest()).payload.settings.chamber_band;
  assert.equal(narrow.low,109.1234567);assert.equal(narrow.high,109.2234567);assert.equal(narrow.margin,(narrow.high-narrow.low)/4);
  await edit('station','3');await page.locator('[data-section=chamber-options] summary').click();await fld('chamber_margin').fill('0.01');await submit();
  assert.deepEqual((await latest()).payload.settings,{chamber_band:{...narrow,margin:0.01}});
  await reset();await start('multi','3','54');await fld('role').selectOption('band');
  assert.equal(await chamber.count(),0);assert.equal(await fld('source').count(),0);await fld('high').fill('112');
  await next();assert.match(await page.locator('.cook-review').innerText(),/Testa esterna \(camera\)/);await submit();
  const standalone=(await latest()).payload.settings;
  assert.deepEqual(standalone.band,{source:'ambient',low:null,high:112,delay:2,margin:1});assert.equal('chamber_band' in standalone,false);
  for(const capable of [true,false]){
    await reset('C',capable);await start('multi','3','54');
    assert.equal(await chamber.count(),Number(capable));assert.equal(await food.count(),Number(capable));
    await next();await submit();const req=await latest();assert.equal(req.action,'start_dish');
    assert.ok(!('food_sensor' in req.payload.settings) && !('chamber_band' in req.payload.settings),'Defaults and legacy backends send neither key');
    await noHardware();
  }
  await historySensorReuseTests(page,{reset,action,fld,row,requests,latest,rule});
  await ovenSafetyTests(page,{reset,start,edit,action,fld,row,requests,latest});
  await compactReadingTests(page,{reset,start,edit,action,fld,row,requests,latest,free});
  await multiPolicyTests(page,{reset,start,edit,action,fld,row,requests,latest,free,snap});
  console.log('PASS grouped probes: IHT tip and wired channels, four paired INT14 probes, individual point freshness, simultaneous food/chamber rules, C/F round trips and legacy writes.');
}
async function historySensorReuseTests(page,{reset,action,fld,row,requests,latest,rule}) {
  const next=()=>action('next').click(),cancel=()=>action('cancel').click(),food=fld('food_sensor'),chamber=fld('chamber_enabled');
  const review=page.locator('.cook-review');
  const noWrites=async()=>{
    assert.deepEqual(await requests(),[]);assert.deepEqual(await page.evaluate(()=>window.services),[]);
  };
  const reuse=async(dish)=>{
    await page.evaluate(dish=>{
      const p=window.panel, now=Math.floor(Date.now()/1000);
      p.history=null;p.historyFilters={};p.historyFilterInputs={};
      p.data.history=[{id:'archive',device_id:'multi',device_name:'Multi',name:'Cena',started:now-7200,ended:null,
        dishes:[{channel:'3',name:'Bistecca',target:54,started:now-3600,ended:now-600,outcome:'finished',...dish}]}];
      history.replaceState(null,'','/dashboard/history');p.setConfig({history:true});
      window.addEventListener('location-changed',()=>p.setConfig({}),{once:true});
    },dish);
    await page.locator('[data-history-finished="archive"]').click();await page.waitForURL('**/dashboard/cook');
    assert.equal(await fld('dish').inputValue(),'Bistecca');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('inkbird-cook-draft')),null,'The handoff is one-shot');
    await next();assert.equal(await fld('armed').isChecked(),false);await noWrites();
  };
  const range={source:'ambient',low:90,high:120,delay:4,margin:0.75};
  for(const [unit,b] of [['C',rule],['F',range]]) {
    await reset(unit);await reuse({food_sensor:'food_2',chamber_band:b});
    assert.equal(await fld('assignment').inputValue(),'["multi","3"]');assert.equal(await food.inputValue(),'food_2');
    assert.equal(await chamber.isChecked(),true);
    if(unit==='C'){
      assert.equal(await fld('chamber_mode').inputValue(),'target');
      assert.equal(await fld('chamber_target').inputValue(),'110');assert.equal(await fld('chamber_tolerance').inputValue(),'5');
    }else{
      assert.equal(await fld('chamber_mode').inputValue(),'range');
      assert.equal(await fld('chamber_low').inputValue(),'194');assert.equal(await fld('chamber_high').inputValue(),'248');
    }
    await next();const summary=await review.innerText();
    assert.match(summary,/Cuore 2/);assert.match(summary,/Spenti/);assert.match(summary,/Testa esterna \(camera\)/);
    assert.ok(summary.includes(unit==='C'?'110.0°C ± 5 °C (105.0°C – 115.0°C)':'194.0°F – 248.0°F'));
    await noWrites();assert.equal(await page.evaluate(()=>window.panel.data.devices[2].channels[3].started),undefined);
    if(unit==='C'){await cancel();await noWrites();}
    else {
      await action('submit').click();const command=await latest();assert.equal(command.action,'start_dish');
      assert.equal(command.payload.settings.food_sensor,'food_2');assert.equal(command.payload.settings.armed,false);
      assert.deepEqual(command.payload.settings.chamber_band,b);assert.equal((await requests()).length,1);
      assert.deepEqual(await page.evaluate(()=>window.services),[]);
    }
  }
  for(const id of ['food_3','food_4',null]) {
    await reset();await reuse({food_sensor:id,chamber_band:rule});
    assert.equal(await food.inputValue(),'','Never silently use the first core point');
    assert.equal(await food.isVisible(),true,'A required replacement is not hidden in advanced options');
    assert.equal(await chamber.isChecked(),false);await next();assert.match(await page.getByRole('alert').innerText(),/Scegli un punto/);
    await food.selectOption('food_1');await next();assert.match(await page.getByRole('alert').innerText(),/senza di essi/);
    await fld('skipHistoryChamber').check();await next();assert.match(await review.innerText(),/Cuore 1/);
    assert.doesNotMatch(await review.innerText(),/Testa esterna/);await cancel();await noWrites();
  }
  await reset();await reuse({channel:'1',food_sensor:'food_2',chamber_band:rule});
  assert.equal(await fld('assignment').inputValue(),'','Do not redirect a busy recorded probe to a free one');
  assert.match(await page.locator('.cook-form').innerText(),/sonda dello storico non è disponibile/);
  await fld('assignment').selectOption('["multi","3"]');assert.equal(await food.inputValue(),'');
  assert.equal(await chamber.isChecked(),false);await cancel();await noWrites();
  await reset();await page.evaluate(()=>window.panel.data.devices[2].layout[2].temperature_sensors=
    window.panel.data.devices[2].layout[2].temperature_sensors.filter(s=>s.id!=='ambient'));
  await reuse({food_sensor:'food_2',chamber_band:rule});assert.equal(await food.inputValue(),'food_2');
  assert.equal(await chamber.count(),0);assert.equal(await fld('skipHistoryChamber').isChecked(),false);
  await next();assert.match(await page.getByRole('alert').innerText(),/senza di essi/);await cancel();await noWrites();
  await reset();await reuse({food_sensor:'food_2',chamber_band:{source:'ambient',low:80,high:100}});
  await next();assert.match(await review.innerText(),/80.0°C – 100.0°C/);await cancel();await noWrites();
  await reset();await reuse({food_sensor:'food_2',chamber_band:{...rule,target:180}});
  assert.equal(await food.inputValue(),'food_2');assert.equal(await chamber.isChecked(),false);
  await next();assert.match(await page.getByRole('alert').innerText(),/senza di essi/);await cancel();await noWrites();
  await reset('C',false);await reuse({food_sensor:'food_2',chamber_band:rule});
  assert.equal(await food.count(),0);assert.equal(await chamber.count(),0);
  await action('use-food').click();await fld('skipHistoryChamber').check();await next();
  assert.match(await review.innerText(),/Spenti/);await cancel();await noWrites();
  await reset();await page.evaluate(()=>{window.panel.data.devices=[];});
  await reuse({food_sensor:'food_2',chamber_band:rule});assert.equal(await fld('assignment').inputValue(),'');
  await next();assert.match(await page.getByRole('alert').innerText(),/sonda libera/);await cancel();await noWrites();

  await reset();await page.evaluate(()=>{
    const p=window.panel,d=p.data.devices[2],now=Math.floor(Date.now()/1000);
    d.recent=[-60,-40,-20,0].map((dt,i)=>({at:now+dt,channels:{'1':{temperature:95,sensor_readings:{
      food_1:{value:95,epoch:now+dt},food_2:{value:45+i,epoch:now+dt-(i===1?300:0)}}}}}));
    p.render(true);
  });
  const graph=track(row('multi','1'),'food').locator('svg.spark');
  assert.match(await graph.getAttribute('aria-label'),/Cuore 2/);
  const path=await graph.locator('path[data-line="reading"]').getAttribute('d');
  assert.deepEqual(path.match(/[ML]/g),['M','M','L'],'A stale archived food point must break the live trend, not use a sibling or flat temperature');
  console.log('PASS history reuse: real archive button through review, unarmed/no writes, exact chamber modes, explicit incompatible selections, point-aware trend gaps.');
}
async function ovenSafetyTests(page,{reset,start,edit,action,fld,row,requests,latest}) {
  const next=()=>action('next').click(),submit=()=>action('submit').click(), mode=fld('role'), review=page.locator('.cook-review');
  const tipCue='Punta nella pietanza oltre la tacca, testa all’esterno.';
  const noWrites=async()=>{assert.deepEqual(await requests(),[]);assert.deepEqual(await page.evaluate(()=>window.services),[]);};
  const configure=fn=>page.evaluate(fn);
  const assign=(device,id)=>fld('assignment').selectOption(JSON.stringify([device,id]));
  const checkNoChooser=async()=>{assert.equal(await fld('source').count(),0);assert.doesNotMatch(await page.locator('.cook-form').innerText(),/Sonda dedicata|Dedicated probe|Reading source|Sorgente lettura/i);};
  const band={source:'temperature',low:80,high:110,margin:1,delay:2};

  for(const [lang,purpose,foodTarget,ovenAlert] of [
    ['Italiano','Cosa vuoi monitorare?','Obiettivo al cuore','Avvisami se il forno/BBQ esce dall’intervallo'],
    ['English','What are you monitoring?','Food core target','Alert me if the oven/BBQ goes outside the range'],
  ]){
    await reset();await page.evaluate(lang=>{window.panel.language=lang;window.panel.render(true);},lang);
    await start('station','3','54');assert.equal(await mode.evaluate(el=>el.labels[0].firstChild.textContent),purpose);
    assert.equal(await page.getByLabel(foodTarget+' (°C)',{exact:true}).isVisible(),true);
    await page.getByLabel(ovenAlert,{exact:true}).check();assert.equal(await fld('chamber_mode').inputValue(),'range');
    await checkNoChooser();assert.equal(await fld('food_sensor').count(),0);assert.equal(await page.getByText(tipCue,{exact:true}).count(),0);
    await mode.selectOption('band');assert.equal(await fld('chamber_enabled').count(),0);
    const cue=lang==='Italiano'?tipCue:'Insert the tip into the food past the mark; keep the head outside.';
    assert.equal(await page.getByText(cue,{exact:true}).isVisible(),true);await checkNoChooser();
    await action('cancel').click();await noWrites();
  }

  // The preset's stored source is not a hardware assignment, on either entry path.
  for(const [path,id,stored,expected] of [['picker','3','temperature','ambient'],['library','2','ambient','temperature'],['picker','3','ambient','temperature']]){
    await reset();
    const device=expected==='ambient'?'station':'portable';
    await page.evaluate(({band,stored,id,device,path})=>{
      const p=window.panel,preset={id:'my-oven',name:'Forno personale',profile:'chamber',target:0,band:{...band,source:stored}};
      p.data.presets.push(preset);
      if(path==='library')p.openDraft({name:preset.name,preset_id:preset.id,band:{...preset.band},device_id:device,channel:id});
    },{band,stored,id,device,path});
    if(path==='picker'){await action('new').click();await fld('preset').selectOption('my-oven');}
    await next();if(path==='picker')await assign(device,id);
    await checkNoChooser();assert.equal(await fld('food_sensor').count(),0);assert.equal(await action('use-oven').count(),0);
    assert.equal(await page.getByText(tipCue,{exact:true}).count(),Number(device==='station'));
    await next();assert.match(await review.innerText(),device==='station'?/Testa esterna/:/Sonda esterna \(forno\/BBQ\)/);
    await noWrites();await submit();
    assert.deepEqual((await latest()).payload.settings.band,{...band,source:expected});
    assert.equal(await configure(()=>window.panel.data.presets.find(p=>p.id==='my-oven').band.source),stored);
  }

  // With or without capabilities, stale/missing heads and the IHT tip are never fallback sensors.
  for(const capable of [true,false]){
    await reset('C',capable);
    await configure(()=>{
      const p=window.panel,d=p.data.devices[0],r=d.layout[2],iht=p.data.devices[1];
      r.temperature_sensors=r.temperature_sensors.filter(s=>s.id!=='ambient'); // stale ambient_entity alias still exists
      iht.layout[0].ambient_entity='sensor.stray';
      iht.layout[0].temperature_sensors.push({id:'ambient',group:'ambient',entity:'sensor.stray'});
      p.openDraft({name:'Forno',preset_id:'smoke',profile:'chamber',device_id:'station',channel:'3',band:{source:'temperature',high:90,low:70,delay:2,margin:1}});
    });
    await next();assert.equal(await fld('assignment').inputValue(),'');assert.match(await page.locator('.cook-form').innerText(),/Sonde disponibili:.*Portatile \/ Esterna 1/);
    const excluded=await fld('assignment').locator('option').evaluateAll(nodes=>nodes.map(o=>({value:o.value,disabled:o.disabled,text:o.textContent})));
    assert.equal(excluded.find(o=>o.value==='["station","3"]')?.disabled,true,JSON.stringify({capable,excluded}));
    await next();assert.equal(await review.count(),0);await noWrites();await action('cancel').click();
    await edit('portable','1');assert.equal(await mode.count(),0);assert.equal(await fld('chamber_enabled').count(),0);
    await action('cancel').click();await edit('station','2');
    await configure(()=>{const c=window.panel.data.devices[0].channels[2];c.sensor_readings.ambient.epoch=0;c.ambient_epoch=0;});
    await submit();assert.match(await page.getByRole('alert').innerText(),/letture recenti/);await noWrites();
  }
  await reset();
  await configure(()=>{
    const p=window.panel,c=p.data.devices[0].channels[2];c.band.source='temperature';p.render(true);
  });
  assert.match(await row('station','2').innerText(),/non è un sensore forno/);
  await edit('station','2');await submit();assert.match(await page.getByRole('alert').innerText(),/lettura forno salvata/);await noWrites();
  await action('use-oven').click();await noWrites();await submit();assert.equal((await latest()).payload.settings.band.source,'ambient');
  await reset();await configure(()=>{
    window.panel.openDraft({fromHistory:true,name:'Vecchio forno',device_id:'station',channel:'3',band:{source:'temperature',low:80,high:100,delay:2,margin:1}});
  });
  await next();await next();assert.equal(await review.count(),0);await noWrites();
  await action('use-oven').click();await next();assert.match(await review.innerText(),/Spenti/);await noWrites();

  for(const [unit,foodMax,headMin,headMax,extMin] of [['C',100,0,300,-50],['F',212,32,572,-58]]){
    await reset(unit);await start('station','3',String(foodMax+0.00001));await next();
    assert.match(await page.getByRole('alert').innerText(),/Obiettivo|Cuore/);await noWrites();
    await fld('target').fill(String(foodMax));await fld('chamber_enabled').check();
    await fld('chamber_low').fill(String(headMin-0.1));await fld('chamber_high').fill(String(headMax));await next();
    assert.match(await page.getByRole('alert').innerText(),/Testa esterna/);
    await fld('chamber_low').fill(String(headMin));await fld('chamber_high').fill(String(headMax+0.1));await next();assert.equal(await review.count(),0);
    await fld('chamber_high').fill(String(headMax));await next();await noWrites();await action('back').click();
    await mode.selectOption('band');await fld('low').fill(String(headMin));await fld('high').fill(String(headMax+0.1));await next();
    assert.match(await page.getByRole('alert').innerText(),/Testa esterna/);await fld('high').fill(String(headMax));
    await next();await noWrites();await submit();assert.deepEqual((await latest()).payload.settings.band,{source:'ambient',low:0,high:300,delay:2,margin:1});
    await reset(unit);await start('portable','2','54');await mode.selectOption('band');
    await fld('low').fill(String(extMin-0.1));await fld('high').fill(String(headMax));await next();assert.match(await page.getByRole('alert').innerText(),/Sonda esterna/);
    await fld('low').fill(String(extMin));await next();await submit();assert.deepEqual((await latest()).payload.settings.band,{source:'temperature',low:-50,high:300,delay:2,margin:1});
  }
  for(const model of ['int14s_bw','int12e_bw']){
    await reset();await page.evaluate(model=>{window.panel.data.devices[2].model=model;window.panel.render(true);},model);
    await start('multi','3','120');await next();assert.match(await page.getByRole('alert').innerText(),/100.0°C/);
    await mode.selectOption('band');await fld('high').fill('320');await next();assert.match(await page.getByRole('alert').innerText(),/300.0°C/);
    await noWrites();await action('cancel').click();
  }
  await reset();await configure(()=>{window.panel.data.devices[2].model='int14p_bw';window.panel.render(true);});
  await start('multi','3','120');await fld('chamber_enabled').check();
  await fld('chamber_low').fill('-10');await fld('chamber_high').fill('320');await next();await noWrites();
  assert.ok((await review.innerText()).includes('320.0°C'),'INT14_BW limits must not be applied to another wireless model');
  await action('cancel').click();
  console.log('PASS cook-facing oven flow: automatic source, IHT external-only, eligible suggestions, explicit legacy recovery, insertion cue, C/F rated limits and model isolation.');
}
async function compactReadingTests(page,{reset,start,edit,action,fld,row,requests,latest,free}) {
  const next=()=>action('next').click(),cancel=()=>action('cancel').click(),submit=()=>action('submit').click();
  const noWrites=async()=>{assert.deepEqual(await requests(),[]);assert.deepEqual(await page.evaluate(()=>window.services),[]);};
  const previous=page.viewportSize();await page.setViewportSize({width:320,height:780});
  try {
    await reset();await page.evaluate(()=>{
      const p=window.panel,d=p.data.devices[0],l=d.layout[0],c=d.channels[1];
      d.model='int11i_b';l.temperature_sensors=l.temperature_sensors.filter(s=>s.id==='temperature');
      c.sensor_readings.temperature.value=26;p.render(true);
    });
    const single=row('station','1');
    assert.equal((await single.innerText()).split('26.0°C').length-1,1);
    assert.match(await single.locator('[data-reading=food]').innerText(),/26.0°C\s+Aggiornata/);
    assert.equal(await single.locator('[data-reading=oven], [data-section^="food-points:"]').count(),0);
    await single.locator(trendSection+' summary').click();assert.equal(await track(single,'food').locator('svg.spark').isVisible(),true);
    assert.equal(await track(single,'oven').count(),0);
    await edit('station','1');assert.equal(await fld('role').count(),0);assert.equal(await fld('target').getAttribute('max'),'100');
    await cancel();await noWrites();
    for(const [lang,neutral] of [['Italiano','Monitora l’intervallo di temperatura del forno/BBQ'],['English','Monitor the oven/BBQ temperature range']]){
      await reset();await page.evaluate(lang=>{
        const p=window.panel,d=p.data.devices[2],c=d.channels[1];
        p.language=lang;d.model='int12e_bw';c.armed=false;c.food_sensor='food_3';c.sensor_readings.food_3.epoch=Date.now()/1000;p.render(true);
      },lang);
      await edit('multi','1');assert.equal(await fld('food_sensor').inputValue(),'food_3');assert.equal(await fld('food_sensor').isVisible(),false);
      assert.doesNotMatch(await page.locator('.cook-form').innerText(),/Food alert sensor|Sensore avvisi al cuore/);
      await page.getByLabel(neutral,{exact:true}).check();assert.equal(await fld('armed').isChecked(),false);
      await fld('chamber_low').fill('105');await fld('chamber_high').fill('115');await noWrites();await submit();
      assert.deepEqual((await latest()).payload.settings,{chamber_band:{source:'ambient',low:105,high:115,delay:2,margin:1}});
      assert.equal(await page.evaluate(()=>window.panel.data.devices[2].channels[1].food_sensor),'food_3');
      await start('multi','3','54');assert.equal(await fld('food_sensor').isVisible(),false);
      await fld('armed').uncheck();await page.getByLabel(neutral,{exact:true}).check();await fld('chamber_low').fill('105');await fld('chamber_high').fill('115');
      await next();assert.match(await page.locator('.cook-review').innerText(),/54.0°C[\s\S]*(Spenti|Off)[\s\S]*105.0°C – 115.0°C/);
      await submit();const s=(await latest()).payload.settings;assert.equal(s.armed,false);assert.equal(s.target,54);
      assert.equal('food_sensor' in s,false);assert.equal('early_delta_c' in s,false);assert.equal(s.chamber_band.high,115);
      assert.deepEqual(await page.evaluate(()=>window.services),[]);
    }

    // Both nulls come from the engine. Only the point carrying the range reason is out of range.
    for(const [lang,outside] of [['Italiano','Fuori campo'],['English','Outside sensor range']]){
      await reset();await page.evaluate(lang=>{
        const p=window.panel,c=p.data.devices[0].channels[3];p.language=lang;
        c.sensor_readings={temperature:{value:null,epoch:null},ambient:{value:null,epoch:null}};
        c.sensor_freshness_sources={temperature:'outside_sensor_range'};p.render(true);
      },lang);
      const f=free('station','3');
      assert.ok((await f.locator('[data-reading=food]').innerText()).includes(outside));
      assert.doesNotMatch(await f.locator('[data-reading=food]').innerText(),/Offline/);assert.match(await f.locator('[data-reading=oven]').innerText(),/Offline/);
    }
    // Published limits take precedence, including on an otherwise unrated model.
    await reset('F');await page.evaluate(()=>{
      const p=window.panel,d=p.data.devices[2],c=d.channels[3];d.model='int14p_bw';
      Object.assign(c,{food_limits_c:[-4,82],chamber_limits_c:[10,145],chamber_source:'ambient'});p.render(true);
    });
    await start('multi','3','180');assert.equal(await fld('target').getAttribute('max'),'179.6');await next();
    assert.match(await page.getByRole('alert').innerText(),/179.6°F/);await fld('target').fill('170');
    await fld('chamber_enabled').check();assert.equal(await fld('chamber_low').getAttribute('min'),'50');
    await fld('chamber_low').fill('50');await fld('chamber_high').fill('294');await next();assert.match(await page.getByRole('alert').innerText(),/293.0°F/);
    await fld('chamber_high').fill('293');await next();await noWrites();
    await page.evaluate(()=>{window.panel.data.devices[2].channels[3].chamber_source=null;});await submit();assert.equal(await page.getByRole('alert').isVisible(),true);
    await noWrites();await cancel();
    for(const model of ['int14_bw_wh','ing14','int14p_bw','int12i_bw']){
      await reset();await page.evaluate(model=>{window.panel.data.devices[0].model=model;window.panel.render(true);},model);
      await start('station','3','120');await fld('chamber_enabled').check();
      await fld('chamber_low').fill('-10');await fld('chamber_high').fill('320');await next();assert.equal(await page.locator('.cook-review').isVisible(),true);
      await cancel();await noWrites();
    }
    for(const capable of [true,false]){
      await reset('C',capable);await page.evaluate(()=>{
        const p=window.panel,d=p.data.devices[0];d.model='int12_bw';
        d.channels[2].chamber_source='ambient'; // Bad legacy alias cannot create a head on the mini probe.
        p.render(true);
      });
      await edit('station','1');assert.equal(await fld('target').getAttribute('max'),'100');
      await fld('role').selectOption('band');assert.equal(await fld('high').getAttribute('max'),'300');
      assert.equal(await page.getByText('Punta nella pietanza oltre la tacca, testa all’esterno.',{exact:true}).isVisible(),true);
      await cancel();assert.match(await row('station','2').innerText(),/non è un sensore forno/);
      await edit('station','2');assert.equal(await action('use-oven').count(),0);await submit();assert.equal(await page.getByRole('alert').isVisible(),true);
      await fld('role').selectOption('core');assert.equal(await fld('role').count(),0);assert.equal(await fld('target').getAttribute('max'),'100');await cancel();await noWrites();
    }
    await reset();await page.evaluate(()=>{
      const p=window.panel,d=p.data.devices[1];
      for(const [i,n] of [1,2,3].entries())d.channels[n].sensor_readings.temperature.value=[-50,300,300.1][i];
      p.render(true);
    });
    assert.match(await row('portable','1').locator('[data-reading=food]').innerText(),/-50.0°C\s+Aggiornata/);
    assert.match(await free('portable','2').locator('[data-reading=food]').innerText(),/300.0°C.*Aggiornata/);
    assert.match(await free('portable','3').locator('[data-reading=food]').innerText(),/Fuori campo/);
    await edit('portable','1');assert.equal(await fld('role').count(),0);assert.equal(await fld('target').getAttribute('max'),'300');
    await fld('target').fill('301');await submit();assert.match(await page.getByRole('alert').innerText(),/300.0°C/);await cancel();await noWrites();
    await start('portable','2','54');await fld('role').selectOption('band');await fld('high').fill('-50');await next();await submit();
    assert.deepEqual((await latest()).payload.settings.band,{source:'temperature',low:null,high:-50,delay:2,margin:1});
    const oven=row('portable','2');assert.equal(await oven.locator('[data-reading=food]').count(),0);
    assert.match(await oven.locator('[data-reading=oven]').innerText(),/Forno\/BBQ\s+300.0°C/);
  } finally {await page.setViewportSize(previous);}
  console.log('PASS mobile compact readings, one food target with passive oven monitoring, point preservation, engine limits/freshness, all IHT channels and asymmetric INT-12-BW.');
}
async function multiPolicyTests(page,{reset,start,edit,action,fld,row,requests,latest,free,snap}){
  const first='first_to_target',mean='food_mean',policy=fld('food_policy'), review=page.locator('.cook-review');
  const submit=()=>action('submit').click(),next=()=>action('next').click(),cancel=()=>action('cancel').click();
  const noWrites=async()=>{assert.deepEqual(await requests(),[]);assert.deepEqual(await page.evaluate(()=>window.services),[]);};
  const setup=async(unit='C',lang='Italiano',model='int14s_bw')=>{
    await reset(unit);await page.evaluate(({lang,model})=>{
      const p=window.panel,d=p.data.devices[2],c=d.channels[3],now=Date.now()/1000;
      p.data.capabilities.multi_food_policies=true;d.model=model;p.language=lang;
      [54,53,50,48].forEach((value,i)=>c.sensor_readings['food_'+(i+1)]={value,epoch:now-5-i});
      c.sensor_readings.ambient.value=210;c.temperature=98;p.render(true); // Neither may enter the policy.
    },{lang,model});
  };
  for(const [unit,lang,model,target,id,working,bounds] of [
    ['C','Italiano','int14s_bw','54',first,'54.0°C','48.0°C – 54.0°C'],
    ['C','Italiano','int12e_bw','54',mean,'51.25°C','48.0°C – 54.0°C'],
    ['F','English','int14s_bw','129.2',mean,'124.25°F','118.4°F – 129.2°F']
  ]){
    await setup(unit,lang,model);
    const f=free('multi','3').locator('[data-reading=food]');assert.ok((await f.innerText()).includes(bounds));
    await start('multi','3',target);assert.equal(await policy.inputValue(),first);assert.equal(await fld('food_sensor').count(),0);
    assert.equal(await policy.evaluate(el=>el.labels[0].firstChild.textContent),lang==='Italiano'?'Quando avvisarmi':'Notify me');
    assert.deepEqual(await policy.locator('option').allTextContents(),lang==='Italiano'?
      ['Al primo punto che raggiunge l’obiettivo','Quando la media raggiunge l’obiettivo']:
      ['When the first point reaches the target','When the mean reaches the target']);
    await policy.selectOption(id);const preview=await page.locator('[data-food-policy-reading]').innerText();
    assert.ok(preview.includes(working));assert.ok(preview.includes(bounds));assert.match(preview,/4\/4/);
    await fld('chamber_enabled').check();await fld('chamber_mode').selectOption('target');
    await fld('chamber_target').fill(unit==='C'?'110':'230');await fld('chamber_tolerance').fill(unit==='C'?'5':'9');
    await next();assert.match(await review.innerText(),/Quando avvisarmi|Notify me/);await noWrites();
    if(id===first)await snap('cook-heart-chamber',page.locator('.cook-form'),{width:840,height:720});
    await submit();const s=(await latest()).payload.settings;assert.equal(s.target,54);assert.equal(s.food_sensor,id);assert.equal(s.chamber_band.low,105);assert.equal(s.chamber_band.high,115);
    const card=row('multi','3'),food=card.locator('[data-reading=food]');
    assert.ok((await food.innerText()).includes(working));assert.ok((await food.locator('[data-food-coverage]').innerText()).includes(bounds));
    assert.equal(await card.locator('[data-sensor-id=food_3]').isVisible(),false);assert.equal(await card.locator('[data-reading=oven]').count(),1);
    await edit('multi','3');assert.equal(await policy.inputValue(),id);await submit();assert.equal((await requests()).length,1);
    await page.evaluate(()=>{const p=window.panel,c=p.data.devices[2].channels[3];c.sensor_readings.food_1.epoch-=300;c.chamber_state='high';p.render(true);});
    assert.match(await food.innerText(),/3\/4/);assert.match(await card.innerText(),/Avviso sopra limite|High alert/);
    if(id===mean){assert.match(await food.innerText(),/insufficienti|Insufficient/);assert.equal((await food.innerText()).includes(working),false);}
    else assert.match(await food.innerText(),/53.0°C/);
    await edit('multi','3');await fld('chamber_tolerance').fill(unit==='C'?'6':'10.8');await submit();
    assert.deepEqual(Object.keys((await latest()).payload.settings),['chamber_band'],'A stale food point does not prevent editing the running oven lane');
  }
  await setup();await start('multi','3','54');await policy.selectOption(mean);await next();await noWrites();
  await page.evaluate(()=>{const d=window.panel.data.devices[2];d.layout[2].temperature_sensors=d.layout[2].temperature_sensors.filter(s=>s.id!=='food_4');});
  await submit();assert.match(await page.getByRole('alert').innerText(),/quattro punti/);await noWrites();
  await action('back').click();await fld('armed').uncheck();await next();await submit();
  assert.equal((await latest()).payload.settings.armed,false);assert.equal((await latest()).payload.settings.food_sensor,mean);
  await edit('multi','3');await fld('armed').check();await submit();assert.match(await page.getByRole('alert').innerText(),/quattro punti/);
  assert.equal((await requests()).length,1);await policy.selectOption(first);await submit();assert.deepEqual((await latest()).payload.settings,{armed:true,food_sensor:first});
  await setup();await edit('multi','1');assert.equal(await policy.inputValue(),'food_2');await submit();await noWrites();
  await edit('multi','1');await policy.selectOption(first);await submit();assert.deepEqual((await latest()).payload.settings,{food_sensor:first});
  await setup();
  for(const id of [mean,'food_1']){
    await page.evaluate(id=>{
      const p=window.panel;p.openDraft({fromHistory:true,name:'Cena',device_id:'multi',channel:'3',target:54,food_sensor:id});
    },id);await next();assert.equal(await policy.inputValue(),id);assert.equal(await fld('armed').isChecked(),false);
    await next();await noWrites();await cancel();
  }
  const readings=Object.fromEntries([54,53,50,48].map((value,i)=>['food_'+(i+1),{value,epoch:now-5}]));
  const c={food_sensor:mean,sensor_readings:{...readings,ambient:{value:230,epoch:now}},temperature:98};
  const archive={samples:[{at:now,channels:{1:c}}],summary:{name:'Cena',device_id:'multi',dishes:[{name:'Bistecca',channel:'1',food_sensor:mean,target:54}]}};
  assert.equal(historyDrafts(archive.summary,archive.samples)[0].food_sensor,mean);
  assert.equal(historyTracks(archive).some(t=>t.id===mean),false,'The archive keeps raw sensing points distinct from the HA operand');
  assert.equal(recordedPoint(c,mean,now),51.25);assert.match(csv(archive),/"food_mean"/);
  assert.equal(recordedPoint({...c,food_sensor:first},first,now),54);
  assert.equal(recordedPoint({...c,sensor_readings:{...c.sensor_readings,food_3:{value:80,epoch:now-500}}},mean,now),null);
  assert.equal(recordedPoint({food_sensor:mean,temperature:98,epoch:now},mean,now),null,'No raw map or policy stats: never graph a flat alias as an average');
  const stats={min:48,max:54,total_count:4,fresh_count:4};
  assert.equal(recordedPoint({food_sensor:mean,temperature:51.25,epoch:now,food_stats:stats},mean,now),51.25);
  const notice=await page.evaluate(({mean,stats})=>window.panel.eventText({kind:'alert',notice:{kind:'target',temperature:51.25,food_sensor:mean,food_stats:stats}}),{mean,stats});
  assert.match(notice,/Media dei quattro punti.*51.25°C.*48.0°C.*54.0°C.*4\/4/);
  // An intentional oven profile keeps manually entered precision, even for a very narrow range.
  await reset();await start('station','3','54');await fld('role').selectOption('band');
  await fld('low').fill('109.1234567');await fld('high').fill('109.2234567');await next();await submit();
  const narrow=(await latest()).payload.settings.band;assert.equal(narrow.low,109.1234567);assert.equal(narrow.high,109.2234567);
  assert.equal(narrow.margin,(narrow.high-narrow.low)/4);
  console.log('PASS multipoint policies: one target, peak vs full mean, C/F min/max and coverage, no partial mean or cross-lane fallback, archived operands and legacy points.');
}
if(['--browser','--grid-only','--oven-only','--group-only'].some(flag=>process.argv.includes(flag))) await browserTests();

