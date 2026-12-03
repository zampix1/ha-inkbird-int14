// Offline browser regression: Playwright, Chromium and Python 3; no HA server or test web server.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');

const engine = `
import json, runpy, sys
data, action, payload = json.load(sys.stdin)
e = runpy.run_path("custom_components/inkbird_cook_control/engine.py")["Engine"](data)
if data is None:
    e.data["preset"] = {"name":"Tomahawk", "target":47}
    e.initialize_presets()
    e.change_preset("preset_save", {"name":"Medium Steak", "target":63})
    e.change_preset("preset_save", {"name":"Forno di casa", "profile":"chamber", "target":0, "band":{"source":"temperature", "low":90, "high":110, "delay":3, "margin":2}})
if action:
    e.change_preset(action, payload)
print(json.dumps([e.data, e.snapshot({}, 1)]))
`;
const fixture = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<script type="module">
import '/assets/inkbird-cook-panel.js';
const panel=document.createElement('inkbird-cook-card');
panel.setConfig({presets:true});
panel.hass={states:{'input_select.bbq_language':{state:'Italiano'},'input_select.inkbird_unit':{state:'F'},'sensor.inkbird_cook_control':{state:'active'}},
  callWS:({action,payload})=>window.rpc(action,payload),
  connection:{subscribeMessage:async cb=>{cb(await window.rpc(null,{}));return ()=>{};}}};
window.addEventListener('location-changed',()=>{
  window.handoff=JSON.parse(sessionStorage.getItem('inkbird-cook-draft'));
  panel.setConfig({});
});
document.body.append(panel);
</script>`;

test('preset library: bilingual library and wizard groups, personal edits, trash and unarmed handoff', async () => {
  const browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||undefined});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
    const errors=[], commands=[];
    page.on('pageerror',err=>errors.push(err.message));
    let data=null;
    await page.exposeFunction('rpc',(action,payload)=>{
      if(action) commands.push(action);
      const response=execFileSync(process.env.PYTHON || 'python',['-c',engine],{cwd:__dirname,encoding:'utf8',input:JSON.stringify([data,action,payload])});
      const [next,snapshot]=JSON.parse(response);
      data=next;
      return snapshot;
    });
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='http://cook.test') return route.abort();
      if(url.pathname==='/dashboard/presets') return route.fulfill({contentType:'text/html',body:fixture});
      if(!/^\/assets\/[\w-]+\.(mjs|js)$/.test(url.pathname)) return route.abort();
      return route.fulfill({contentType:'text/javascript',body:await readFile(path.join(__dirname,'www/inkbird-int',path.basename(url.pathname)))});
    });
    const act=(name,scope=page)=>scope.locator(`[data-library="${name}"]`).click();
    const field=key=>page.locator(`[data-library-field="${key}"]`);
    const item=name=>page.locator('[data-library-id]').filter({has:page.getByText(name,{exact:true})});
    await page.goto('http://cook.test/dashboard/presets');
    await item('Tomahawk').waitFor();
    const foodLabels=()=>page.locator('[data-library-id^="food-"] strong').allTextContents();
    const inLanguage=lang=>page.evaluate(language=>{
      const panel=document.querySelector('inkbird-cook-card'), h=panel._hass;
      panel.hass={...h,states:{...h.states,'input_select.bbq_language':{state:language}}};
    },lang);
    const original=JSON.stringify(data.presets);
    const libraryGroups=()=>page.locator('[data-library-group]').evaluateAll(groups=>groups.map(group=>[
      group.querySelector('h2').textContent, Array.from(group.querySelectorAll('[data-library-id]'),row=>row.dataset.libraryId),
    ]));
    const expectedGroups=(language,personal)=>[
      [language==='Italiano'?'I miei preset':'My presets',personal],
      [language==='Italiano'?'Preset delle pietanze':'Food presets',['food-brisket','food-chicken','food-steak','food-ribs','food-salmon']],
      [language==='Italiano'?'Affumicatura e camera di cottura':'Smoking and cooking chamber',['process-cold_smoke','process-hot_smoke','process-chamber']],
    ];
    assert.deepEqual(await foodLabels(),['Brisket','Pollo','Bistecca a cottura media','Costine di maiale','Salmone']);
    const personalSteak=await item('Medium Steak').getAttribute('data-library-id');
    assert.notEqual(personalSteak,'food-steak');
    const oldOvenId=await item('Forno di casa').getAttribute('data-library-id');
    const initialPersonal=['legacy-custom',personalSteak,oldOvenId];
    assert.deepEqual(await libraryGroups(),expectedGroups('Italiano',initialPersonal));
    await inLanguage('English');
    assert.deepEqual(await libraryGroups(),expectedGroups('English',initialPersonal));
    assert.deepEqual(await foodLabels(),['Beef Brisket','Chicken','Medium Steak','Pork Ribs','Salmon']);
    await inLanguage('Italiano');
    assert.equal(await item('Medium Steak').getAttribute('data-library-id'),personalSteak);
    assert.equal(JSON.stringify(data.presets),original);
    assert.deepEqual(commands,[]);
    await act('edit',item('Forno di casa'));
    assert.equal(await field('source').count(),0);
    await act('cancel');
    assert.equal(JSON.stringify(data.presets),original);
    assert.deepEqual(commands,[]);
    await act('new');
    await field('name').fill('Cena');
    await field('target').fill('149');
    await act('save');
    await item('Cena').waitFor();
    const id=await item('Cena').getAttribute('data-library-id');
    assert.equal(data.presets.find(x=>x.id===id).target,65);
    await act('edit',item('Cena'));
    await field('name').fill('Cena B');
    await act('save-as');
    await item('Cena B').waitFor();
    const cenaB=await item('Cena B').getAttribute('data-library-id');
    await act('edit',item('Cena'));
    await field('name').fill('Cena A');
    await act('save');
    await page.reload();
    assert.equal(await item('Cena A').getAttribute('data-library-id'),id);
    await page.locator('#library-search').fill('CENA');
    assert.equal(await page.locator('[data-library-id]:visible').count(),2);
    await act('duplicate',item('Cena A'));
    await item('Cena A (copia)').waitFor();
    await act('delete',item('Cena A'));
    await item('Cena A').waitFor({state:'detached'});
    await act('trash');
    assert.deepEqual(await libraryGroups(),[['Cestino',[id]]]);
    await act('restore',item('Cena A'));
    await item('Tomahawk').waitFor();
    assert.equal(await item('Cena A').getAttribute('data-library-id'),id);
    await act('delete',item('Cena A (copia)'));
    await item('Cena A (copia)').waitFor({state:'detached'});
    await act('edit', item('Camera di cottura'));
    assert.equal(await field('low').inputValue(),'');
    assert.equal(await field('high').inputValue(),'');
    await field('name').fill('Camera <test>');
    await field('high').fill('212');
    await field('low').fill('176');
    assert.equal(await field('source').count(),0);
    assert.equal(await field('delay').isVisible(),false);
    await page.getByText('Opzioni avviso',{exact:true}).click();
    await field('margin').fill('3.6');
    await field('delay').fill('4');
    await act('save-as');
    await item('Camera <test>').waitFor();
    const processBand={source:'ambient',low:80,high:100,delay:4,margin:2};
    assert.deepEqual(data.presets.find(p=>p.name==='Camera <test>').band,processBand);
    const camera=await item('Camera <test>').getAttribute('data-library-id');
    const activePersonal=[...initialPersonal,id,cenaB,camera];
    assert.deepEqual(await libraryGroups(),expectedGroups('Italiano',activePersonal));
    const beforeHandoff=JSON.stringify(data.presets);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    // The library requires no registered probes. Register one only to let the wizard choose an assignment.
    await page.evaluate(()=>{
      const panel=document.querySelector('inkbird-cook-card');
      panel.data.devices=[{id:'sample',name:'Sample',alias:'Sample',model:'int14_bw',layout:[{id:'1',name:'Probe 1'}],
        channels:{'1':{name:'Probe 1',fresh:false,armed:false,target:0}},session:null}];
    });
    const writes=commands.length;
    await act('use',item('Camera <test>'));
    await page.waitForURL('**/dashboard/cook');
    const [seed,draft,stored]=await page.evaluate(()=>[window.handoff,document.querySelector('inkbird-cook-card').cookingDraft,sessionStorage.getItem('inkbird-cook-draft')]);
    assert.equal(seed.device_id,'sample');
    assert.deepEqual(seed.band,processBand);
    assert.equal(draft.dish,'Camera <test>');
    assert.equal(draft.high,'212');
    assert.equal(draft.margin,'3.6');
    assert.equal(stored,null);
    const choice=page.getByRole('combobox',{name:'Preset',exact:true});
    const wizardGroups=()=>choice.locator('optgroup').evaluateAll(groups=>groups.map(group=>[
      group.label,Array.from(group.children,option=>option.value),
    ]));
    for (const language of ['English','Italiano']) {
      await inLanguage(language);
      assert.deepEqual(await wizardGroups(),expectedGroups(language,activePersonal));
      assert.deepEqual(await choice.locator(':scope > option').evaluateAll(options=>options.map(o=>o.value)),['']);
      assert.equal(await choice.inputValue(),camera);
      assert.equal(await choice.locator(`option[value="${personalSteak}"]`).textContent(),'Medium Steak');
    }
    await choice.selectOption('food-steak');
    assert.equal(await page.getByRole('textbox',{name:'Pietanza o fase'}).inputValue(),'Bistecca a cottura media');
    await choice.selectOption(personalSteak);
    assert.equal(await page.getByRole('textbox',{name:'Pietanza o fase'}).inputValue(),'Medium Steak');
    assert.equal(commands.length,writes);
    assert.equal(JSON.stringify(data.presets),beforeHandoff);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
