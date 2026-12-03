// node test_cooking_ui.mjs [--browser] [--screenshots=directory]
// Browser tests use an installed Playwright and intercept every request in memory.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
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
  device('portable','Portatile',{1:dish('Filetto',{armed:false}),2:free(2)},true)],history:[],presets:[
    {id:'smoke',name:'Affumicatura',profile:'cold_smoke',band:{source:'ambient',low:null,high:null,delay:2,margin:1}},
    {id:'mine',name:'Mio preset',target:62},{id:'deleted',name:'Rimosso',target:62,deleted:true}]};
const states={'input_number.bbq_rest_minutes':{state:'10'},'input_select.inkbird_unit':{state:'C'}};
const p=Object.create(Panel.prototype);
Object.assign(p,{language:'Italiano',data:structuredClone(data),_hass:{states},config:{},render(){}});
const before=structuredClone(p.data), html=p.renderCook();
assert.deepEqual(before,p.data);
assert.equal((html.match(/class="cook-dish"/g)||[]).length,3);
for(const value of ['Pietanze in corso','Costine','Camera','Filetto','Affumicatore','Station / Sonda 1','Portatile / Punta integrata','80.0°C','106.0°C','Avviso sopra limite','Avvisi HA spenti','Trascorso','Scadenza','Libere e online (2)','Offline / senza lettura recente (1)']) assert.ok(html.includes(value),value);
assert.doesNotMatch(html,/Vecchio nome libero|id="device"|data-setting|device_target|probe-figure|Avvia storico/);
const row=(di,ch)=>p.renderChannel(p.data.devices[di],p.data.devices[di].layout[ch-1]);
assert.match(row(0,1),/data-cook-action="snooze"/);
assert.match(row(0,1),/Promemoria alle/);
assert.match(row(0,1),/data-cook-action="dismiss"/);
assert.match(row(0,1),/<details[^>]+><summary>Verifica consegna avviso/);
assert.match(row(0,2),/Andamento temperatura \/ Sensore ambiente/);
assert.doesNotMatch(row(0,2),/data-cook-action="(?:rest|snooze|dismiss)"/);
assert.match(row(1,1),/Tolto dal calore/);assert.doesNotMatch(row(1,1),/data-cook-action="snooze"/);
const c=p.data.devices[0].channels[2];
for(const patch of [{ambient:null},{ambient_epoch:null},{ambient_epoch:now-150},{ambient_epoch:now+100}]) {
  const prior={...c};Object.assign(c,patch);assert.match(row(0,2),/Nessuna lettura recente/);assert.doesNotMatch(row(0,2),/Avviso sopra limite/);Object.assign(c,prior);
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

async function browserTests() {
  const {chromium}=await import(process.env.COOK_PLAYWRIGHT?pathToFileURL(process.env.COOK_PLAYWRIGHT):'playwright');
  const browser=await chromium.launch({headless:true,...(process.env.COOK_BROWSER?{executablePath:process.env.COOK_BROWSER}:{})});
  try {
    const page=await browser.newPage({viewport:{width:1180,height:850},locale:'it-IT'});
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
      p._hass={states,callWS:async message=>{
        window.requests.push(message);
        if(window.failOnce){window.failOnce=false;throw new Error('Rejected fixture');}
        const updated=structuredClone(p.data), {action,payload}=message;
        const device=updated.devices.find(x=>x.id===payload.device_id);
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
    const snap=async(name)=>{
      const x=process.argv.find(a=>a.startsWith('--screenshots='));
      if(x){const dir=resolve(x.slice('--screenshots='.length));await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,name+'.png'),fullPage:true});}
    };
    async function layout() {
      const bad=await page.evaluate(()=>{
        const root=window.panel.shadowRoot, w=document.documentElement.clientWidth;
        return [...root.querySelectorAll('h1,h2,h3,button,input,select,summary,dd')].filter(el=>el.checkVisibility() && el.getBoundingClientRect().width>0).filter(el=>{
          const box=el.getBoundingClientRect();return box.right>w+1 || box.left<0 || el.scrollWidth>el.clientWidth+2;
        }).map(el=>el.textContent || el.outerHTML);
      }); assert.deepEqual(bad,[],'Visible controls fit their viewport');
    }
    await layout();await snap('overview-desktop');
    for(const width of [390,320]){await page.setViewportSize({width,height:844});await layout();if(width===390)await snap('overview-mobile');}
    const rib=row('station','1'),cam=row('station','2'),steak=row('portable','1');
    assert.equal(await rib.locator('.delivery').isVisible(),false);
    await rib.locator('[data-section^="delivery:"] summary').click();assert.equal(await rib.locator('.delivery').isVisible(),true);
    await cam.locator('[data-section^="trend:"] summary').click();assert.equal(await cam.locator('.spark').isVisible(),true);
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
    assert.deepEqual(errors,[]);assert.deepEqual(denied,[]);console.log('PASS offline browser: 1180/390/320 px, atomic wizard, failed retry, per-dish actions and reminder timers, scoped close, concurrent edit and history reuse.');
  } finally {await browser.close();}
}
if(process.argv.includes('--browser')) await browserTests();

