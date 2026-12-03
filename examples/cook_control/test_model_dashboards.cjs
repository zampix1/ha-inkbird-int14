// Offline real-browser matrix; only HA shell, native cards, registries and network boundary are fixtures.
// QA_PYTHON: Python with pytest. PLAYWRIGHT_MODULE / HISTORY_BROWSER: optional local installations.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=process.argv[2]&&path.resolve(process.argv[2]);
const web=path.join(__dirname,'www/inkbird-int');
const hash=b=>createHash('sha256').update(b).digest('hex');
const fixtureFiles=['test_model_dashboards.cjs','model_dashboard_fixture.py','../../tests/test_cook_backend.py',
  'custom_components/inkbird_cook_control/__init__.py','custom_components/inkbird_cook_control/engine.py'];
const fixtureHashes=Object.fromEntries(fixtureFiles.map(name=>[name,hash(readFileSync(path.resolve(__dirname,name)))]));
const bundle=JSON.parse(execFileSync(process.env.QA_PYTHON||'python',['-B',path.join(__dirname,'model_dashboard_fixture.py')],{encoding:'utf8',maxBuffer:24*1024*1024}));
const focus=['INT-14S-BW','INT-12E-BW','INT-11I-B','INT-14-BW','IHT-2PB'];
const selector=k=>'[data-draft="'+k+'"]', act=k=>'[data-cook-action="'+k+'"]';
const report={negative:bundle.negative,models:Object.keys(bundle.models),fixtureHashes,cases:[],failures:[],observations:[],external:[],writes:[],mockStarts:0,captures:[]};

async function install(data){
  await import('/inkbird-int-cook-control.js?v=1.4.0');
  Date.now=()=>data.now*1000;
  const url=location.href;
  const stat=(state,attributes={})=>({state,attributes});
  customElements.define('ha-icon',class extends HTMLElement{
    connectedCallback(){this.setAttribute('aria-hidden','true');this.style.cssText='display:inline-flex;align-items:center;justify-content:center;min-width:1em;font:600 16px system-ui;';
      this.textContent=({'mdi:plus':'+','mdi:pencil-outline':'\u270e','mdi:cog-outline':'\u2699','mdi:check-circle-outline':'\u2713','mdi:grill':'\u2668','mdi:thermometer-probe':'\u2668'})[this.getAttribute('icon')]||'\u25c7';}
  });
  customElements.define('hui-entities-card',class extends HTMLElement{
    setConfig(conf){this.config=conf;}
    set hass(h){
      this.replaceChildren();
      this.style.cssText='display:block;background:white;padding:2px 12px;border:1px solid #d5dadc;border-radius:6px;margin:6px 0';
      for(const row of this.config.entities){
        const el=document.createElement('div'), label=document.createElement('span'),domain=row.entity.split('.')[0];
        el.className='native-row';el.dataset.fixtureEntity=row.entity;el.dataset.domain=domain;label.textContent=row.name;
        el.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;min-height:40px;border-bottom:1px solid #e8ebed';label.style.overflowWrap='anywhere';
        const s=h.states[row.entity],unit=s?.attributes?.unit_of_measurement||'',raw=s?.state||'unavailable';
        const val=document.createElement(domain==='number'?'input':domain==='button'?'button':'span');
        if(domain==='number'){val.type='number';val.value=raw==='unavailable'?'':raw;val.disabled=raw==='unavailable';val.style.width='82px';}
        else val.textContent=domain==='button'?'OK':raw==='unavailable'?(h.language==='it'?'Non disponibile':'Unavailable'):raw+(unit?' '+unit:'');
        if(['button','number','select','switch'].includes(domain))val.onchange=val.onclick=()=>h.callService(domain,'fixture_block',{entity_id:row.entity});
        el.append(label,val);this.append(el);
      }
    }
  });
  window.loadCardHelpers=async()=>({createCardElement:config=>{const el=document.createElement('hui-entities-card');el.setConfig(config);return el;}});
  window.attempts=[];window.mockStarts=[];
  window.stage=async({model,lang,unit,kind,view,filtered=true})=>{
    const host=document.querySelector('main');host.replaceChildren();
    const source=kind.includes('offline')?data.offline:kind.includes('partial-mean')?data.partial_mean:kind.includes('partial')?data.partial:kind.includes('oven')?data.oven:
      kind.includes('mean')?data.mean:kind.includes('legacy')?data.legacy:data.online;
    const snap=structuredClone(source[kind.includes('active')?'active':'free']);
    window.permitMockStart=false;
    const device=snap.devices.find(d=>d.name===model);
    if(filtered)snap.devices=[device];
    snap.initial_device=device.id;
    const states=structuredClone(source.states);
    // Simulate HA's native presentation independently from Cook Control's unit preference.
    for(const s of Object.values(states))if(unit==='F'&&s.attributes.unit_of_measurement==='\u00b0C'){
      if(Number.isFinite(Number(s.state)))s.state=String(+(Number(s.state)*1.8+32).toFixed(1));s.attributes.unit_of_measurement='\u00b0F';
    }
    Object.assign(states,{'input_select.bbq_language':stat(lang),'input_select.inkbird_unit':stat('\u00b0'+unit),'sensor.inkbird_cook_control':stat('active'),
      'input_number.bbq_rest_minutes':stat('10'),'input_select.bbq_notify_target':stat('persistent_notification')});
    const block=(...args)=>{window.attempts.push(args);throw Error('Real calls prohibited');};
    const hass={states,user:{id:'qa',is_admin:true},language:lang==='English'?'en':'it',services:{},callService:block,
      callWS:async req=>{
        if(!window.permitMockStart||req.type!=='inkbird_cook_control/command'||req.action!=='start_dish')return block(req);
        window.permitMockStart=false;window.mockStarts.push(structuredClone(req.payload));return structuredClone(snap);
      },
      connection:{async subscribeMessage(cb,req){if(req.type!=='inkbird_cook_control/subscribe')return block(req);cb(snap);return ()=>{};}}};
    const strategy=customElements.get('ll-strategy-dashboard-inkbird-cook-control');
    const {views}=await strategy.generate({},hass),selected=views.find(v=>v.path===view);
    document.querySelector('#fixture').textContent='QA / '+model+' / '+lang+' / \u00b0'+unit;
    const nav=document.querySelector('nav');nav.replaceChildren();
    for(const v of views){const span=document.createElement('span');span.textContent=v.icon?.includes('cog')?'\u2699':v.title;if(v===selected)span.className='active';nav.append(span);}
    const card=document.createElement(selected.cards[0].type.replace('custom:',''));
    localStorage.clear();sessionStorage.clear();card.setConfig(selected.cards[0]);card.hass=hass;host.append(card);
    window.scrollTo(0,0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    if(location.href!==url)throw Error('Unexpected navigation');
  };
}
const shell=`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{box-sizing:border-box}body{margin:0;background:#f7f8fa;color:#202427;font:14px system-ui;--primary-color:#087982;--divider-color:#cdd3d6;--secondary-text-color:#505d60;--card-background-color:#fff;--secondary-background-color:#eef1f3}
#fixture{background:#263b41;color:white;padding:7px 14px;font-size:12px}nav{background:white;display:flex;align-items:center;gap:14px;overflow-x:auto;border-bottom:1px solid #ccc;padding:0 12px}nav span{white-space:nowrap;line-height:38px}nav .active{border-bottom:2px solid #087982}
</style><div id="fixture"></div><nav></nav><main></main>`;

async function geometry(page){
  return page.evaluate(()=>{
    const root=document.querySelector('inkbird-cook-card').shadowRoot,issues=[];
    const rect=el=>el.getBoundingClientRect();
    if(document.documentElement.scrollWidth>innerWidth+1)issues.push('horizontal page overflow '+document.documentElement.scrollWidth);
    const controls=[...root.querySelectorAll('button,input,select,summary')].filter(el=>el.checkVisibility()&&rect(el).width&&rect(el).height);
    for(const [i,a] of controls.entries()){
      const r=rect(a),name=a.getAttribute('aria-label')||a.dataset.draft||a.textContent.trim().slice(0,40)||a.tagName;
      if(r.x < -1 || r.right>innerWidth+1)issues.push('control outside viewport: '+name);
      for(const b of controls.slice(i+1)){
        if(a.contains(b)||b.contains(a))continue;
        const s=rect(b);
        if(Math.min(r.right,s.right)-Math.max(r.left,s.left)>2 && Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>2)
          issues.push('controls overlap: '+name+' / '+(b.dataset.draft||b.textContent.trim().slice(0,40)||b.tagName));
      }
    }
    for(const el of root.querySelectorAll('h1,h2,h3,label,.native-row,.dish-ops,fieldset,.probe-readings')){
      if(el.checkVisibility()&&el.clientWidth>0&&el.scrollWidth>el.clientWidth+2)issues.push('content overflow: '+el.tagName+' '+el.textContent.trim().slice(0,32));
    }
    return [...new Set(issues)];
  });
}
async function main(){
  const assets=new Map();
  for(const name of await fs.readdir(web))if(/^inkbird-[\w-]+\.m?js$/.test(name))assets.set('/'+name,await fs.readFile(path.join(web,name)));
  report.assets=Object.fromEntries([...assets].map(([k,b])=>[k,hash(b)]));
  if(out)await fs.mkdir(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.HISTORY_BROWSER||undefined,args:['--disable-background-networking']});
  report.browser=browser.version();
  try{
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(3500);page.setDefaultNavigationTimeout(30000);
    await context.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.origin!=='https://qa.invalid'){report.external.push(u.origin);return r.abort();}
      if(u.pathname==='/dashboard/cook')return r.fulfill({contentType:'text/html',body:shell});
      return assets.has(u.pathname)?r.fulfill({contentType:'text/javascript',body:assets.get(u.pathname)}):r.abort();
    });
    await page.goto('https://qa.invalid/dashboard/cook');await page.evaluate(install,bundle);
    let current={};
    page.on('pageerror',err=>report.failures.push({...current,error:String(err)}));
    const stage=(kind,view,filtered=true)=>page.evaluate(x=>window.stage(x),{...current,kind,view,filtered});
    const verify=async(name,fn)=>{
      current.step=name;
      try{await fn();report.cases.push({...current});}
      catch(err){const failure={...current,error:String(err.message||err).slice(0,1000)};report.failures.push(failure);console.error(JSON.stringify(failure));await capture('FAIL-'+name);}
    };
    const capture=async(tag,region)=>{
      if(!out)return;
      const name=[current.model,current.width,current.lang,current.unit,tag].join('_').replace(/[^\w.-]/g,'-')+'.png';
      const options={path:path.join(out,name),animations:'disabled'};
      if(region)await region.screenshot(options);else await page.screenshot({...options,fullPage:true});
      report.captures.push({name,tag,...current});
    };
    const layout=async()=>assert.deepEqual(await geometry(page),[]);
    const el=k=>page.locator(selector(k)), button=k=>page.locator(act(k));
    const policies=async()=>{
      const chooser=el('food_policy');
      assert.deepEqual(await chooser.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),['first_to_target','food_mean']);
      const labels=await chooser.locator('option').allTextContents();
      assert.deepEqual(labels,current.lang==='Italiano'?['Al primo punto che raggiunge l\u2019obiettivo','Quando la media raggiunge l\u2019obiettivo']:
        ['When the first point reaches the target','When the mean reaches the target']);
      return chooser;
    };
    const submitMock=async()=>{
      const before=await page.evaluate(()=>{window.permitMockStart=true;return window.mockStarts.length;});
      await button('submit').click();
      const payload=await page.evaluate(()=>window.mockStarts.at(-1));
      assert.equal(await page.evaluate(()=>window.mockStarts.length),before+1);
      return payload.settings;
    };
    const wizard=async()=>{
      await button('new').click();await el('event').fill('Cena QA');await el('dish').fill('Pietanza QA');await button('next').click();
    };
    for(const [width,height] of [[390,844],[1280,900]]){
      await page.setViewportSize({width,height});
      for(const [lang,unit] of [['Italiano','C'],['English','F']]){
        for(const [model,probes] of Object.entries(bundle.models)){
          if(process.env.QA_MODELS&&!process.env.QA_MODELS.split(',').includes(model))continue;
          current={model,width,lang,unit};const it=lang==='Italiano',hw=model==='INT-14-BW'||model==='INT-14',multi=probes[0].length===5;
          const wanted=probes.flat(),highlight=focus.includes(model),save=it===(width===390);
          await verify('thermometers',async()=>{
            await stage('free','probes',false);await page.locator('#device').selectOption(model.toLowerCase().replace(/-/g,'_'));
            assert.equal(await page.locator('inkbird-cook-card h1').innerText(),it?'Termometri fisici':'Physical thermometers');
            const note=hw?(it?'Impostazioni del termometro. Gli avvisi si regolano in Cotture (HA).':'Thermometer settings. Set cooking alerts in Cooks (HA).'):
              (it?'Sola lettura. Gli avvisi si regolano in Cotture (HA).':'Read-only. Set cooking alerts in Cooks (HA).');
            assert.equal(await page.locator('inkbird-cook-card h2 + p').innerText(),note);
            const options=await page.locator('#device option').count();assert.equal(options,Object.keys(bundle.models).length);
            if(model==='INT-14-BW'&&save){
              const labels=await page.locator('#device option').allTextContents(),duplicates=labels.filter((v,i)=>labels.indexOf(v)<i);
              if(duplicates.length)report.observations.push({...current,duplicates,kind:'indistinguishable device options'});
            }
            assert.equal(await page.locator('.device-detail').count(),probes.length);
            for(const [i,points] of probes.entries()){
              const section=page.locator('.device-detail').nth(i),names=await section.locator('.native-row').allTextContents();
              for(const point of points){
                const label=point==='ambient'?(it?'Camera (testa della sonda)':'Chamber (probe head)'):point.startsWith('food_')?
                  (it?'Cuore ':'Food core ')+point.slice(-1):model==='IHT-2PB'&&i>0?(it?'Temperatura sonda':'Probe temperature'):it?'Temperatura al cuore':'Food temperature';
                assert.ok(names.some(name=>name.startsWith(label)),model+' / '+(i+1)+' / missing '+label);
                if(model==='IHT-2PB'&&i>0){
                  assert.ok(names.every(name=>!/food|cuore/i.test(name)));
                  if(i===1)assert.ok(names.some(name=>name.includes(unit==='F'?'392 \u00b0F':'200 \u00b0C')));
                }
              }
              assert.equal(await section.locator('[data-fixture-entity$="_temp"]:not([data-fixture-entity$="_target_high_temp"])').count(),points.length);
            }
            assert.equal(await page.locator('[data-prealarm]').count(),hw?4:0);
            assert.equal(await page.locator('.native-row:is([data-domain=number],[data-domain=button],[data-domain=select])').count()>0,hw);
            assert.equal(await el('food_policy').count(),0);
            await layout();if(save)await capture('physical');
          });
          await verify('cooks',async()=>{
            await stage('active','cook');
            assert.equal(await page.locator('inkbird-cook-card h1').innerText(),it?'Cotture e avvisi Home Assistant':'Cooks and Home Assistant alerts');
            assert.equal(await page.locator('body > nav .active').innerText(),it?'Cotture (HA)':'Cooks (HA)');
            const v=multi?29:26,expected=unit==='F'?v*1.8+32:v,article=page.locator('.cook-list article');
            assert.ok((await article.locator('[data-reading=food]').innerText()).includes(expected.toFixed(1)+'\u00b0'+unit));
            assert.equal(await article.locator('[data-reading=oven]').count(),probes[0].includes('ambient')?1:0);
            if(multi){
              const details=article.locator('details[data-section^="food-points:"]');
              assert.equal(await details.getAttribute('open'),null);
              await details.locator('summary').click();
              assert.deepEqual(await details.locator('[data-sensor-id]:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.sensorId)),['food_1','food_2','food_3','food_4']);
              await details.locator('summary').click();
            }
            await layout();if(save)await capture('cooks');
          });
          if(multi)await verify('policy-card-readings',async()=>{
            const article=page.locator('.cook-list article'),reading=article.locator('[data-reading=food]');
            const display=v=>(unit==='F'?v*1.8+32:v).toFixed(1)+'\u00b0'+unit;
            // The hotter chamber (110 C) and adjacent probes are not operands.
            for(const [kind,value,max,count] of [['active',29,29,4],['mean-active',27.5,29,4],['partial-active',28,28,3]]){
              await stage(kind,'cook');
              const label=await reading.locator('[data-food-coverage]').innerText();
              const operand=await reading.locator('dd').evaluate(d=>d.firstChild.textContent.trim());
              assert.equal(operand,display(value),kind+' operand: '+operand);
              assert.ok(label.includes(display(26))&&label.includes(display(max)),kind+' min/max: '+label);
              assert.match(label,new RegExp(count+'\\s*/\\s*4'),kind+' coverage: '+label);
              assert.ok((await article.locator('[data-reading=oven]').innerText()).includes(display(110)));
              assert.equal(await article.locator('[data-sensor-id]:visible').count(),0);
              await layout();
              if(save&&kind==='mean-active')await capture('mean-active');
            }
            await stage('partial-mean-active','cook');
            const partial=await reading.innerText();
            assert.match(partial,/3\s*\/\s*4/);
            assert.equal(await reading.locator('dd').evaluate(d=>d.firstChild.textContent.trim()),'\u2014','A mean was displayed from an incomplete probe: '+partial);
            assert.ok((await article.locator('[data-reading=oven]').innerText()).includes(display(110)));
            await stage('legacy-active','cook');
            assert.ok((await reading.innerText()).includes(display(28)),'Legacy active food_3 must still show its own reading');
          });
          await verify('edit',async()=>{
            await stage('active','cook');await button('edit').first().click();assert.equal(await el('target').inputValue(),unit==='F'?'132.8':'56');
            assert.equal(await el('food_policy').count(),multi?1:0);if(multi)assert.equal(await (await policies()).inputValue(),'first_to_target');
            assert.equal(await el('chamber_enabled').count(),probes[0].includes('ambient')?1:0);
            await layout();if(save&&highlight)await capture('edit');
            if(probes[0].includes('ambient')){
              await el('role').selectOption('band');assert.ok(await el('high').isVisible());
              assert.equal(await el('food_policy').count(),0);await el('role').selectOption('core');
              assert.ok(await el('target').isVisible());await layout();
            }
          });
          await verify('new-roles',async()=>{
            await stage('free','cook');await wizard();
            for(const [index,points] of probes.entries()){
              const id=model.toLowerCase().replace(/-/g,'_'), cid=String(index+1);
              await el('assignment').selectOption(JSON.stringify([id,cid]));
              const hasOven=points.includes('ambient')||(model==='IHT-2PB'&&index>0);
              assert.equal(await el('role').count(),hasOven?1:0,model+' '+cid+' role selector');
              assert.equal(await el('chamber_enabled').count(),points.includes('ambient')?1:0);
              assert.equal(await el('food_policy').count(),points.length===5?1:0);
              if(multi)await policies();
              if(hasOven){
                await el('role').selectOption('band');assert.equal(await el('food_policy').count(),0);
                assert.ok(await el('high').isVisible());await layout();
                if(save&&highlight&&(index===0||model==='IHT-2PB'&&index===1))await capture('oven');
                await el('role').selectOption('core');
              }
            }
            await el('target').fill(unit==='F'?'132.8':'56');await button('next').click();
            assert.ok(await button('submit').isVisible(),'The real draft did not reach review: '+await page.locator('.cook-form').innerText());
            await layout();if(save&&highlight)await capture('review');
          });
          if(multi)await verify('one-target-default-start',async()=>{
            await stage('free','cook');await wizard();
            assert.equal(await page.locator('[data-draft=target]:visible').count(),1);
            assert.equal(await page.locator('[data-draft=chamber_enabled]:visible').count(),1);
            await el('target').fill(unit==='C'?'56':'132.8');
            assert.equal(await (await policies()).inputValue(),'first_to_target');
            assert.equal(await el('food_sensor').isVisible(),false);
            await button('next').click();assert.ok(await button('submit').isVisible());
            if(save)await capture('one-target-review');const s=await submitMock();
            assert.equal(s.target,56);assert.equal(s.band,null);assert.ok(!s.chamber_band);
            assert.equal(s.food_sensor,'first_to_target');
          });
          if(model==='INT-12E-BW'&&it&&width===390)await verify('new-food-54-oven-105-115',async()=>{
            await stage('free','cook');await wizard();
            await el('target').fill('54');await el('chamber_enabled').check();
            assert.equal(await el('chamber_mode').inputValue(),'range');
            await el('chamber_low').fill('105');await el('chamber_high').fill('115');
            const form=page.locator('.cook-form');
            assert.equal(await el('target').count(),1);assert.equal(await el('chamber_enabled').count(),1);
            assert.ok(await el('chamber_enabled').isChecked());assert.equal(await el('target').inputValue(),'54');
            for(const [key,value] of [['chamber_low','105'],['chamber_high','115']]){
              assert.ok(await el(key).isVisible());assert.equal(await el(key).inputValue(),value);
            }
            assert.equal(await (await policies()).inputValue(),'first_to_target');
            assert.equal(await form.locator('[data-sensor-id]:visible').count(),0);
            assert.match(await form.locator('[data-food-policy-reading]').innerText(),/29\.0\u00b0C.*26\.0\u00b0C.*29\.0\u00b0C.*4\/4/);
            assert.equal(await el('food_sensor').isVisible(),false);await layout();
            await capture('new-food-54-oven-105-115');
            await capture('new-food-54-oven-105-115-form',form);
            if(out){
              const screen=async tag=>{
                await form.evaluate(f=>f.scrollIntoView({block:'start'}));
                const name=[model,width,lang,unit,tag].join('_')+'.png';
                await page.screenshot({path:path.join(out,name),animations:'disabled'});report.captures.push({name,tag,...current});
              };
              await screen('new-first-54-oven-105-115-viewport');
              await el('food_policy').selectOption('food_mean');
              assert.match(await form.locator('[data-food-policy-reading]').innerText(),/27\.5\u00b0C.*26\.0\u00b0C.*29\.0\u00b0C.*4\/4/);
              await screen('new-mean-54-oven-105-115-viewport');
              await el('food_policy').selectOption('first_to_target');
            }
            await button('next').click();assert.ok(await button('submit').isVisible());
            const s=await submitMock();assert.equal(s.target,54);assert.ok(!s.band);assert.equal(s.food_sensor,'first_to_target');
            assert.deepEqual([s.chamber_band.low,s.chamber_band.high],[105,115]);
          });
          await verify('offline',async()=>{
            await stage('offline','cook');
            const pools=page.locator('.probe-availability');assert.match(await pools.innerText(),new RegExp('Offline[^\\n]*\\('+probes.length+'\\)'));
            const food=await pools.locator('[data-reading=food]').allTextContents();
            assert.equal(food.length,probes.length);
            assert.ok(food.every(v=>multi?/0\/4/.test(v)&&!/[-\d]\d*\.\d+\u00b0/.test(v):v.includes('Offline')));
            const oven=await pools.locator('[data-reading=oven]').allTextContents();assert.ok(oven.every(v=>v.includes('Offline')));
            const off=await page.locator('[data-sensor-id]').allTextContents();assert.ok(off.every(v=>v.includes('Offline')));
            if(save&&highlight)await capture('offline');await wizard();
            assert.ok(await el('assignment').locator('option:not([value=""])').evaluateAll(nodes=>nodes.length&&nodes.every(n=>n.disabled)));
            await layout();await stage('offline','probes');
            if(hw)assert.ok(await page.locator('[data-prealarm]').evaluateAll(nodes=>nodes.length===4&&nodes.every(n=>n.disabled)));
            if(!hw)assert.equal(await page.locator('.native-row[data-domain=number]').count(),0);
            await layout();
          });
          if(multi)await verify('partial-stale',async()=>{
            await stage('partial','cook');await wizard();await (await policies()).selectOption('food_mean');
            await el('armed').check();
            await el('target').fill(unit==='F'?'132.8':'56');await button('next').click();
            assert.equal(await button('submit').count(),0);
            assert.ok(await page.locator('.cook-form [role=alert]').isVisible());
            await (await policies()).selectOption('first_to_target');await button('next').click();
            assert.ok(await button('submit').isVisible());await layout();assert.equal((await submitMock()).food_sensor,'first_to_target');
          });
          if(highlight&&probes[0].includes('ambient'))await verify('independent-chamber',async()=>{
            // Cross the locale/unit pairs too; neither preference implies the other.
            const u=unit==='F'?'C':'F';
            await page.evaluate(x=>window.stage(x),{...current,unit:u,kind:'free',view:'cook'});await wizard();
            await el('target').fill(u==='C'?'56':'132.8');await el('chamber_enabled').check();
            if(multi)await (await policies()).selectOption('food_mean');
            await el('chamber_mode').selectOption('range');await el('chamber_low').fill(u==='C'?'100':'212');await el('chamber_high').fill(u==='C'?'120':'248');
            await button('next').click();assert.ok(await button('submit').isVisible());
            const review=await page.locator('.cook-form').innerText();assert.ok(review.includes(u==='C'?'56.0':'132.8'));
            assert.ok(review.includes(u==='C'?'120.0':'248.0'));assert.match(review,/camera|chamber|forno|oven/i);
            await layout();if(save)await capture('combined-'+u);
            const settings=await submitMock();assert.equal(settings.target,56);assert.ok(!settings.band);
            assert.equal(settings.chamber_band.low,100);assert.equal(settings.chamber_band.high,120);
            if(multi)assert.equal(settings.food_sensor,'food_mean');
          });
          if(model==='IHT-2PB')await verify('wired-oven',async()=>{
            await stage('oven-active','cook');const article=page.locator('.cook-list article');
            assert.ok((await article.innerText()).includes(unit==='C'?'200.0':'392.0'));
            if(save)await capture('wired-oven-active');
            await button('edit').click();assert.equal(await el('role').inputValue(),'band');
            assert.equal(Number(await el('high').inputValue()),unit==='C'?215:419);await layout();
            await stage('free','cook');await wizard();await el('assignment').selectOption(JSON.stringify(['iht_2pb','2']));
            await el('role').selectOption('band');await el('low').fill(unit==='C'?'175':'347');await el('high').fill(unit==='C'?'215':'419');
            await button('next').click();assert.ok(await button('submit').isVisible());
            assert.match(await page.locator('.cook-form').innerText(),/forno|oven/i);await layout();
          });
          if(model==='IHT-2PB')await verify('wired-oven-reading-label',async()=>{
            await stage('oven-active','cook');
            const article=page.locator('.cook-list article'),reading=article.locator('[data-reading=oven]');
            assert.equal(await reading.count(),1);assert.equal(await article.locator('[data-reading=food]').count(),0);
            assert.match(await reading.innerText(),/forno|oven/i);
          });
          if(report.cases.length%50===0)console.log(model,width,lang,report.cases.length+' passed');
        }
      }
    }
    report.mockStarts=await page.evaluate(()=>window.mockStarts.length);
    report.writes=await page.evaluate(()=>window.attempts);assert.deepEqual(report.writes,[]);assert.deepEqual(report.external,[]);
    if(out){
      const sheet=await context.newPage();
      for(const width of [390,1280])for(const tag of ['physical','cooks','mean-active','oven','edit','offline','review','wired-oven-active','combined-'+(width===390?'F':'C')]){
        const shots=report.captures.filter(s=>s.width===width&&s.tag===tag);
        if(!shots.length)continue;
        const tiles=[];
        for(const shot of shots){
          const b=await fs.readFile(path.join(out,shot.name));tiles.push(`<section><b>${shot.model} / ${tag}</b><img src="data:image/png;base64,${b.toString('base64')}"></section>`);
        }
        const cols=width===390?3:2, tile=width===390?330:580;
        await sheet.setViewportSize({width:cols*tile,height:800});
        await sheet.setContent(`<style>*{box-sizing:border-box}body{margin:0;display:grid;grid-template-columns:repeat(${cols},1fr);background:#d6dce0;font:14px system-ui;gap:2px}section{min-width:0;height:${width===390?565:425}px;overflow:hidden}b{display:block;background:#173f46;color:white;padding:6px}img{width:100%;display:block}</style>${tiles.join('')}`);
        await sheet.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
        await sheet.screenshot({path:path.join(out,`sheet-${tag}-${width}.png`),fullPage:true});
      }
    }
    report.changedAssets=[];
    for(const [name,sha] of Object.entries(report.assets))if(hash(await fs.readFile(path.join(web,name.slice(1))))!==sha)report.changedAssets.push(name);
    for(const [name,sha] of Object.entries(fixtureHashes))if(hash(await fs.readFile(path.resolve(__dirname,name)))!==sha)report.changedAssets.push(name);
    if(report.changedAssets.length)report.failures.push({step:'asset freeze',error:'Changed during QA: '+report.changedAssets.join(', ')});
  }finally{if(out)await fs.writeFile(path.join(out,'matrix.json'),JSON.stringify(report,null,2));await browser.close();}
  console.log(`${report.cases.length} cases passed; ${report.failures.length} failed; ${report.captures.length} captures; ${report.writes.length} writes; ${report.external.length} external requests.`);
  if(report.failures.length)process.exitCode=1;
}
main().catch(err=>{console.error(err);process.exitCode=1;});
