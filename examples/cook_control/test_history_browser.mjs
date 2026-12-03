// Optional offline UI smoke test. Requires Playwright and a local Chromium browser.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch(process.env.HISTORY_BROWSER?{executablePath:process.env.HISTORY_BROWSER}:{});
try {
  for(const width of [390,1280]){
    const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',err=>errors.push(String(err)));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='https://archive.invalid')return route.abort();
      if(url.pathname==='/dashboard/history')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><html lang="it"><meta name="viewport" content="width=device-width"><body></body></html>'});
      if(!/^\/inkbird-[a-z-]+\.(mjs|js)$/.test(url.pathname))return route.abort();
      const source=await readFile(new URL('./www/inkbird-int'+url.pathname,import.meta.url));
      return route.fulfill({contentType:'text/javascript',body:source});
    });
    await page.goto('https://archive.invalid/dashboard/history');
    await page.evaluate(async()=>{
      await import('/inkbird-cook-panel.js');
      const started=Date.UTC(2026,11,3,12)/1000,ended=started+3630;
      const dish={name:'Brisket',cook_name:'Cena',channel:'1',target:75,outcome:'finished',started,ended};
      const closed={id:'a'.repeat(32),device_id:'station',device_name:'Station',name:'Serata',started,ended,
        sample_count:2,outcome:'finished',layout:[{id:'1',name:'Brisket'}],dishes:[dish]};
      const open={...closed,id:'b'.repeat(32),name:'Evento aperto',ended:null,outcome:undefined,dishes:[{...dish,name:'Costine'}]};
      const card=document.createElement('inkbird-cook-card');window.panel=card;window.commands=[];
      card.data={history:[closed,open],devices:[]};card.backendStatus='active';card.language='Italiano';
      card.call=async(action,p)=>{
        window.commands.push(action);
        if(action==='history_rename'){closed.name=p.name;return {...closed};}
        if(action!=='history')throw Error('unexpected command');
        return {summary:{...closed},samples:[30,35].map((temperature,i)=>({at:started+i*30,channels:{1:{temperature}}})),
          total_samples:2,total_events:0,events:[],next_offset:null};
      };
      card.setConfig({history:true});document.body.appendChild(card);
    });
    assert.equal(await page.locator('[data-history]').count(),1);
    const partial=page.locator('[data-history-finished]');
    assert.equal(await partial.count(),1);
    assert.ok(await page.locator('time').first().isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const filters=page.locator('[data-history-filters]');
    await filters.locator('[name=food]').fill('Costine');
    await filters.locator('button[type=submit]').click();
    assert.equal(await page.locator('[data-history]').count(),0);
    assert.equal(await partial.count(),1);
    assert.equal(await page.locator('[data-history-rename]').count(),0);
    await filters.locator('button[type=reset]').click();
    await page.locator('[data-history]').click();
    await page.locator('[data-export=json]').waitFor();
    assert.equal(await page.locator('canvas').evaluate(el=>el.clientWidth>0),true);
    page.once('dialog',dialog=>dialog.accept('Cena domenica'));
    await page.locator('[data-history-rename]').click();
    await page.getByRole('heading',{name:'Cena domenica'}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined}));
    const pending=page.waitForEvent('download');
    await page.locator('[data-export=json]').click();
    const download=await pending;
    assert.equal(download.suggestedFilename(),'cook-'+'a'.repeat(32)+'.json');
    const json=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(json.summary.name,'Cena domenica');
    assert.deepEqual(json.samples.map(s=>s.channels[1].temperature),[30,35]);
    assert.deepEqual(json.events,[]);
    await partial.click();
    assert.equal(new URL(page.url()).pathname,'/dashboard/cook');
    const {seed,commands}=await page.evaluate(()=>({seed:Object.values(sessionStorage).map(v=>JSON.parse(v)).find(v=>v.name==='Costine'),commands:window.commands}));
    assert.equal(seed.cook_name,'Cena');assert.equal(seed.target,75);assert.equal(seed.channel,'1');
    assert.deepEqual(commands,['history','history_rename','history']);assert.deepEqual(errors,[]);
    await context.close();console.log(width+'px: archive, filters, date, title, open-event reuse and no overflow passed');
  }
} finally { await browser.close(); }
