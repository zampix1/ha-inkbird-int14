// Optional offline Playwright check. No HA connection, HTTP server or real destinations.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const web=process.argv[2]||fileURLToPath(new URL('./www/inkbird-int',import.meta.url));
const out=process.argv[3];
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,args:['--disable-background-networking']});
try{
  const context=await browser.newContext({serviceWorkers:'block'}), page=await context.newPage();
  const errors=[],external=[];
  page.on('pageerror',err=>errors.push(String(err)));
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://cook.invalid'){external.push(url.origin);return route.abort();}
    if(url.pathname.startsWith('/dashboard/'))return route.fulfill({contentType:'text/html',body:
      '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0;font:14px system-ui;--primary-color:#146b55;--divider-color:#ccc}a{color:inherit}nav#tabs{display:flex;overflow-x:auto;border-bottom:1px solid #ccc}#tabs a{padding:10px;white-space:nowrap}main{min-width:0}hui-entities-card{display:block}hui-entities-card div{padding:5px}</style><nav id="tabs"></nav><main></main>'});
    const module=/^\/local\/inkbird-int\/(inkbird-[a-z0-9-]+\.m?js)$/.exec(url.pathname);
    if(module)return route.fulfill({contentType:'text/javascript',body:await readFile(path.join(web,module[1]))});
    return route.abort();
  });
  const stage=async(view,lang)=>{
    await page.goto('https://cook.invalid/dashboard/'+view);
    await page.evaluate(async({view,lang})=>{
      await import('/local/inkbird-int/inkbird-int-cook-control.js?v=1.5.0');
      const state=(value,attributes={})=>({state:value,attributes});
      const states={'input_select.bbq_language':state(lang,{options:['Italiano','English']}),'sensor.inkbird_cook_control':state('active'),
        'media_player.echo_one':state('idle',{friendly_name:'Echo cucina'}),'media_player.echo_two':state('idle',{friendly_name:'Echo sala'}),
        'media_player.tv':state('on',{friendly_name:'Televisore sala'}),'input_text.bbq_alexa_group_targets':state('media_player.echo_one',{max:255}),
        'input_text.bbq_alexa_group_name':state('Zona giorno'),'input_select.bbq_tts_speaker':state('Zona giorno',{options:['media_player.echo_one','Zona giorno']}),
        'input_select.bbq_tts_engine':state('Alexa (native)',{options:['none','Alexa (native)']}),'input_text.bbq_tv_entity':state('media_player.tv'),
        'input_text.bbq_tv_notify_service':state('tv_living_room'),'input_text.bbq_notify_service':state(''),
        'input_select.bbq_notify_target':state('persistent_notification',{options:['persistent_notification']}),
        'input_boolean.bbq_tts_alerts':state('on'),'input_boolean.bbq_tv_alerts':state('on'),
        'sensor.renamed_probe':state('25'),'sensor.station_base_battery':state('94'),
        'number.station_probe_1_target_high_command':state('68'),'number.station_probe_1_advance_command':state('18'),'button.station_request_snapshot':state('unknown')};
      const station={id:'a',alias:'Station BBQ',model:'int14_bw',inspection:['sensor.station_base_battery','button.station_request_snapshot'],
        layout:[{id:'1',name:'Probe 1',entity:'sensor.renamed_probe',control_entities:['number.station_probe_1_target_high_command','number.station_probe_1_advance_command']}],channels:{1:{name:'Dinner',armed:false}}};
      const handheld={id:'b',alias:'Termometro portatile cucina',model:'iht2pb',inspection:[],layout:[{id:'1',name:'Built-in tip',entity:'sensor.renamed_probe'}],channels:{1:{name:'Old dinner'}}};
      states['sensor.station_head']=state('113');
      station.layout[0].ambient_entity='sensor.station_head';
      for (let n=2;n<=4;n++){
        const id='number.station_probe_'+n+'_advance_command';
        states[id]=state('18');
        station.layout.push({id:String(n),name:'Probe '+n,entity:'sensor.other_'+n,control_entities:[id]});
        station.channels[n]={name:'Probe '+n,armed:false};
      }
      const points=[1,2,3,4].map(n=>({id:'food_'+n,group:'food',entity:'sensor.point_'+n}));
      for (const [i,p] of points.entries()) states[p.entity]=state(String(48+i));
      const multi={id:'c',alias:'Multi',model:'int14s_bw',inspection:[],layout:[{id:'2',name:'Probe 2',
        entity:points[0].entity,ambient_entity:'sensor.station_head',
        temperature_sensors:[...points,{id:'ambient',group:'ambient',entity:'sensor.station_head'}]}],channels:{2:{name:'Probe 2'}}};
      const snapshot={devices:[station,handheld,multi],history:[],tests:[
        {id:'old',created:1,device_name:'Station BBQ',outputs:[{id:'voice',state:'disabled'}]},
        {id:'last',created:2,device_name:'Station BBQ',outputs:[{id:'ha',state:'accepted'},{id:'tv',state:'error',error:'ConnectionError'}]}]};
      window.writes=[];
      const hass={states,user:{id:'fixture',is_admin:true},services:{notify:{mobile_app_test_phone:{},tv_living_room:{}}},
        entities:{'media_player.echo_one':{platform:'alexa_media'},'media_player.echo_two':{platform:'alexa_media'}},
        connection:{subscribeMessage:async cb=>{cb(snapshot);return ()=>{};}},
        callWS:async req=>{window.writes.push(req);await new Promise(r=>setTimeout(r,40));return snapshot;},
        callService:async(domain,action,payload)=>{window.writes.push({domain,action,payload});}};
      window.fixture=hass;
      customElements.define('hui-entities-card',class extends HTMLElement{
        setConfig(c){for(const row of c.entities){const item=document.createElement('div');item.textContent=row.name;this.append(item);}}
      });
      const strategy=customElements.get('ll-strategy-dashboard-inkbird-cook-control');
      const {views}=await strategy.generate({},hass);
      for(const v of views){const a=document.createElement('a');a.textContent=v.title;a.href=v.path;document.querySelector('#tabs').append(a);}
      const add=c=>{
        if(c.type==='vertical-stack'){for(const child of c.cards)add(child);return;}
        const el=document.createElement(c.type.replace('custom:',''));el.setConfig(c);el.hass=hass;document.querySelector('main').append(el);
      };
      for(const c of views.find(v=>v.path===view).cards)add(c);
    },{view,lang});
  };
  for(const [width,height] of [[320,740],[390,844],[1280,900]]){
    await page.setViewportSize({width,height});
    for(const lang of ['Italiano','English']){
      const it=lang==='Italiano';
      for(const view of ['cook','probes','settings']){
        await stage(view,lang);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${lang} ${view} ${width}: page overflow`);
        assert.equal(await page.evaluate(()=>window.writes.length),0,'Page load must never send a command');
        if(view==='cook'){
          await page.getByRole('heading',{name:it?'Cotture e avvisi Home Assistant':'Cooks and Home Assistant alerts',exact:true}).waitFor();
          const tabs=page.locator('#tabs a');
          assert.equal(await tabs.first().textContent(),it?'Cotture (HA)':'Cooks (HA)');
          assert.equal(await tabs.nth(1).textContent(),it?'Termometri fisici':'Physical thermometers');
          if(width<551){
            const physical=page.locator('.mobile-destinations a').first(),box=await physical.boundingBox();
            assert.ok(box&&box.x>=0&&box.x+box.width<=width&&box.height>=44);
            assert.equal(await physical.getAttribute('href'),'probes');
          }
        }else if(view==='probes'){
          await page.getByRole('heading',{name:it?'Sonda 1':'Probe 1',exact:true}).waitFor();
          await page.getByText(it?'Temperatura al cuore':'Food temperature',{exact:true}).waitFor();
          const chamber=page.getByText(it?'Camera (testa della sonda)':'Chamber (probe head)',{exact:true});
          await chamber.waitFor();
          await page.getByText(it?'Imposta limite superiore fisico':'Set physical upper limit',{exact:true}).waitFor();
          assert.equal(await page.locator('[data-section=native]').count(),0);
          await page.getByText(it?'Richiedi letture al dispositivo':'Request device readings',{exact:true}).waitFor();
          const lead=page.locator('select[data-prealarm="1"]');
          assert.equal(await lead.count(),1);
          assert.equal(await lead.inputValue(),'18');
          assert.deepEqual(await lead.locator('option').allTextContents(),[it?'Disattivato':'Off',...[10,20,30,40].map(n=>n+' °C '+(it?'prima':'before'))]);
          await page.evaluate(()=>{fixture.states['input_select.inkbird_unit']={state:'°F'};document.querySelector('inkbird-cook-card').hass={...fixture};});
          assert.deepEqual(await lead.locator('option').allTextContents(),[it?'Disattivato':'Off',...[18,36,54,72].map(n=>n+' °F '+(it?'prima':'before'))]);
          assert.equal(await page.evaluate(()=>window.writes.length),0);
          await lead.selectOption('36');
          assert.deepEqual(await page.evaluate(()=>window.writes.shift()),{domain:'number',action:'set_value',payload:{entity_id:'number.station_probe_1_advance_command',value:36}});
          await page.evaluate(()=>{fixture.states['number.station_probe_1_advance_command'].state='unknown';document.querySelector('inkbird-cook-card').render(true);});
          assert.ok(await lead.isDisabled());assert.equal(await lead.inputValue(),'');
          await page.locator('#device').selectOption('b');
          await page.getByRole('heading',{name:it?'Punta integrata':'Built-in tip',exact:true}).waitFor();
          assert.equal(await lead.count(),0);
          assert.equal(await chamber.count(),0);
          assert.equal(await page.getByText('Dinner',{exact:true}).count(),0);
          await page.locator('#device').selectOption('c');
          await page.getByRole('heading',{name:it?'Sonda 2':'Probe 2',exact:true}).waitFor();
          assert.equal(await page.locator('.device-detail').count(),1);
          for(let n=1;n<=4;n++)await page.getByText((it?'Cuore ':'Food core ')+n,{exact:true}).waitFor();
          await chamber.waitFor();
          assert.equal(await lead.count(),0);
          await page.locator('#device').selectOption('a');
          assert.equal(await page.evaluate(()=>window.writes.length),0);
        }else{
          const settings=page.locator('inkbird-cook-settings');
          assert.equal(await settings.locator('[data-section=advanced]').getAttribute('open'),null);
          const tv=settings.locator('select[data-pref="input_text.bbq_tv_entity"]');
          assert.equal(await tv.locator('option:checked').innerText(),'Televisore sala');
          assert.equal(await page.getByText('ConnectionError',{exact:false}).isVisible(),false);
          await page.locator('[data-section="test-last"] summary').click();
          await page.getByText(/TV: .*ConnectionError/).waitFor();
          await page.locator('[data-section="test-last"] summary').click();
          await settings.locator('[data-section=echo] summary').click();
          await settings.locator('[data-member="media_player.echo_two"]').check();
          assert.equal(await page.evaluate(()=>window.writes.length),0);
          await settings.locator('[data-save-group]').click();
          assert.deepEqual(await page.evaluate(()=>window.writes.shift()),{domain:'input_text',action:'set_value',payload:{
            entity_id:'input_text.bbq_alexa_group_targets',value:'media_player.echo_one,media_player.echo_two'}});
          await settings.locator('[data-section=echo] summary').click();
          await tv.selectOption('media_player.echo_two');
          assert.equal(await page.evaluate(()=>window.writes.shift().payload.value),'media_player.echo_two');
          await page.locator('button[data-test=a]').evaluate(button=>{button.click();button.click();});
          assert.deepEqual(await page.evaluate(()=>window.writes.shift()),{type:'inkbird_cook_control/command',action:'test',payload:{device_id:'a'}});
          assert.equal(await page.evaluate(()=>window.writes.length),0,'Double click must not send a second test');
        }
        if(out&&it&&width!==320)await page.screenshot({path:path.join(out,`fixture-${view}-${width}.png`),fullPage:true});
        if(view==='settings'){
          await page.evaluate(()=>{document.querySelector('inkbird-cook-settings').hass={...fixture,user:{is_admin:false}};});
          assert.equal(await page.locator('inkbird-cook-settings [data-pref]').count(),0);
        }
      }
    }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Offline Chromium: Italian/English, 320/390/1280 px; first/second destinations, native row configs, group/save, TV selector, explicit test, role gate; no external requests.');
}finally{await browser.close();}
