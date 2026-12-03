import assert from 'node:assert/strict';
import {selectedDevice,csv,loadHistory,series,escape,displayTemperature,celsiusTemperature,displayTemperatureDelta,celsiusTemperatureDelta} from './www/inkbird-int/inkbird-cook-session.mjs';
import {devices,channelEntity,connection,renderDiagram,devicePicker} from './www/inkbird-int/inkbird-int-cook-model.mjs';
import {dial,probeFigure,sparkline,probeColor} from './www/inkbird-int/inkbird-cook-visuals.mjs';
import {prealarmReady,writePrealarm} from './www/inkbird-int/inkbird-cook-equipment.mjs';

// The native INT command includes all four physical probes, not all sensing points.
{
  const layout=Array.from({length:4},(_,i)=>({id:String(i+1),prealarm_entity:'number.renamed_'+i,control_entities:['number.renamed_'+i]}));
  const writes=[], hass={states:Object.fromEntries(layout.map(l=>[l.prealarm_entity,{state:'18'}])),callService:(...args)=>writes.push(args)};
  const station={model:'int14_bw',layout};
  assert.ok(prealarmReady(hass,station));
  for(const rows of [layout.slice(0,3),[layout[0],layout[1],layout[2],layout[2]]]){
    const partial={...station,layout:rows};
    assert.equal(prealarmReady(hass,partial),false);
    await assert.rejects(writePrealarm(hass,partial,layout[0],36));
  }
  assert.equal(writes.length,0);
}

const oldSingleCook=class{};
const registry=new Map([['ll-strategy-dashboard-inkbird-int-cook-control',oldSingleCook]]);
globalThis.HTMLElement=class{};
globalThis.customElements={get:name=>registry.get(name),define:(name,cls)=>registry.set(name,cls)};
globalThis.window={};
await import('./www/inkbird-int/inkbird-int-cook-control.js');
const Strategy=registry.get('ll-strategy-dashboard-inkbird-cook-control');
assert.notEqual(Strategy,oldSingleCook,'The concurrent dashboard must not reuse a cached single-cook constructor');
assert.equal(registry.get('ll-strategy-dashboard-inkbird-int-cook-control'),oldSingleCook);
const states={'input_select.bbq_language':{state:'Italiano'}};
const copy=structuredClone(states),result=await Strategy.generate({}, {states});
assert.deepEqual(states,copy);
assert.deepEqual(result.views.map(v=>v.path),['cook','probes','presets','history','settings']);
assert.equal(result.views[0].cards[0].type,'custom:inkbird-cook-card');
assert.equal(result.views[1].cards[0].device,true);
assert.equal(result.views[2].cards[0].presets,true);
assert.equal(result.views[3].cards[0].history,true);
assert.equal(result.views[4].icon,'mdi:cog-outline');
assert.deepEqual(result.views.slice(0,4).map(v=>v.icon),Array(4).fill(undefined),'Show destination text, not icon-only tabs');
assert.deepEqual((await Strategy.generate({}, {states:{}})).views.map(v=>v.title),
  ['Cooks (HA)','Physical thermometers','Presets','History','Settings']);
assert.ok(Strategy.shouldRegenerate({}, {states:{}}, {states}));
assert.equal(registry.has('ll-strategy-dashboard-inkbird-bbq'),false);

const panel=Object.create(registry.get('inkbird-cook-card').prototype);
panel.language='Italiano';
panel.config={};
assert.equal(panel.pageTitle,'Cotture e avvisi Home Assistant');
panel.config={device:true};
assert.equal(panel.pageTitle,'Termometri fisici');
panel.language='English';
assert.equal(panel.pageTitle,'Physical thermometers');
panel.config={};
assert.equal(panel.pageTitle,'Cooks and Home Assistant alerts');
panel.language='Italiano';
assert.equal(result.views[0].title,'Cotture (HA)');
assert.equal(result.views[1].title,'Termometri fisici');
panel._hass={states:{sensor_base_battery:{state:'unavailable'}}};
const physicalDevice={id:'fixture',alias:'Station',model:'int14_bw',layout:[{id:'1',name:'Probe 1'}],channels:{1:{name:'Dinner',status:'reached',reached:true,target:75,delivery:[]}}};
panel.data={devices:[physicalDevice]};
const physicalBefore=structuredClone(physicalDevice);
const physicalHtml=panel.renderDevice(physicalDevice);
assert.match(panel.renderDevice({...physicalDevice,model:'int14s_bw'}),/Sola lettura/);
assert.match(panel.renderDevice({...physicalDevice,model:'int14_bw',inspection:['select.station_transport']}),/Impostazioni del termometro/);
assert.match(physicalHtml,/<h3>Sonda 1<\/h3>/);
assert.doesNotMatch(physicalHtml,/Dinner|Soglia HA|Allarme HA|data-reminder|data-setting|data-retry/);
assert.deepEqual(physicalDevice,physicalBefore,'Rendering physical controls must not mutate cook state');
assert.doesNotMatch(panel.renderCook(),/data-setting|id="cookname"|id="start"/,'A free probe must not implicitly start a cook');
assert.doesNotMatch(panel.renderConnection({inspection:['sensor_base_battery']}),/unavailable%|NaN/);
panel._hass.states.sensor_base_battery.state='0';
assert.match(panel.renderConnection({inspection:['sensor_base_battery']}),/0%/);
panel.history={summary:{layout:[{id:'1',name:'Musetto'}]}};
assert.match(panel.eventText({kind:'finished'}),/Cottura terminata/);
assert.match(panel.eventText({kind:'settings',channel:'1',settings:{target:85,armed:true}}),/Musetto.*85.0.*Allarme HA attivo/);
assert.doesNotMatch(panel.eventText({kind:'settings',settings:{name:'<script>'}}),/<script>/);
for(const [c,f] of [[0,32],[30,86],[75,167],[85,185],[100,212]]){assert.equal(displayTemperature(c,'F'),f);assert.equal(celsiusTemperature(f,'F'),c);}
assert.equal(displayTemperatureDelta(2,'F'),3.6);
assert.equal(celsiusTemperatureDelta(3.6,'F'),2);
panel._hass.states['input_select.inkbird_unit']={state:'\u00b0F'};
assert.equal(panel.stallValue('rate','1.8'),1);
assert.equal(panel.stallValue('min_temp','104'),40);
assert.equal(panel.stallValue('minutes','45'),45);
const alarmDraft={unit:'F',role:'core',armed:true,stall:false,min_temp:'104',rate:'1.8',minutes:45,rest_minutes:''};
assert.doesNotMatch(panel.renderAlarmOptions(alarmDraft),/data-draft="min_temp"/);
assert.match(panel.renderAlarmOptions({...alarmDraft,stall:true}),/Temperatura minima \(°F\)<input data-draft="min_temp"[^>]+value="104"/);

const list=[{id:'int',channels:{1:{target:85,armed:true}}},{id:'iht1',channels:{1:{target:60,armed:true}}},{id:'iht2',channels:{2:{target:70,armed:true}}}];
const before=structuredClone(list);
for(const id of ['iht1','int','iht2','int'])assert.equal(selectedDevice(list,id).id,id);
assert.equal(selectedDevice(list,'removed').id,'int');
assert.deepEqual(list,before,'Changing view must not mutate any cook or require a HA service');

let pages=0;
const history=await loadHistory(async(action,payload)=>{
  assert.equal(action,'history');assert.equal(payload.session_id,'session');
  pages++;
  return {summary:{name:'Cook'},events:[],samples:[{at:1000+payload.offset,channels:{1:{temperature:pages===1?85:null,ambient:110,target:85,armed:true}}}],next_offset:pages===1?1000:null};
},'session');
assert.equal(pages,2);assert.equal(history.samples.length,2);
assert.deepEqual(series(history,'1').map(p=>p.y),[85,null]);
assert.match(csv(history),/temperature_c/);assert.match(csv(history),/"85"/);
assert.equal(escape('<img onerror="bad">'),'&lt;img onerror=&quot;bad&quot;&gt;');
assert.match(dial({temperature:83,target:85,armed:true,fresh:true,status:'cooking'},{target:'target',noTarget:'No target'}),/stroke-dasharray|83.0/);
assert.equal(probeColor({temperature:83,target:85,armed:true,fresh:true,status:'cooking'}),'#b85a27');
assert.equal(probeColor({temperature:90,target:85,armed:true,fresh:false,status:'ready'}),'#88988d');
assert.doesNotMatch(dial({temperature:null,target:0},{target:'target',noTarget:'No target'}),/NaN|target 0/);
assert.match(probeFigure('int14_bw','1','#abc'),/wireless probe/);
assert.match(probeFigure('iht2pb','1','#abc'),/built-in tip/);
assert.match(probeFigure('iht2pb','3','#abc'),/external probe/);
assert.doesNotMatch(sparkline(history.samples,'1','#abc','Trend'),/NaN|undefined/);

const prefix='sensor.test_station',ip='sensor.test_handheld',second='sensor.test_handheld_two',now=Date.now();
for(let n=1;n<=4;n++)for(const channel of ['internal','ambient'])states[`${prefix}_probe_${n}_${channel}_temperature`]={state:'22'};
states[`${prefix}_last_ble_update_epoch`]={state:String(now/1000-10)};
for(const p of [ip,second])for(const channel of ['built_in','external_1','external_2'])states[`${p}_${channel}_temperature`]={state:'unknown'};
states[`${ip}_last_update_epoch`]={state:String(now/1000-10)};
assert.equal(devices(states).length,3);
assert.equal(channelEntity(states,ip,4),null);
assert.equal(channelEntity(states,ip,3),`${ip}_external_2_temperature`);
assert.equal(connection(states,prefix,now).fresh,true);
assert.equal(connection(states,ip,now).fresh,true);
assert.equal(connection({...states,[`${ip}_last_update_epoch`]:{state:String(now/1000-121)}},ip,now).fresh,false);
assert.equal((renderDiagram(states,prefix,1).match(/<circle /g)||[]).length,2);
assert.equal((renderDiagram(states,ip,1).match(/<circle /g)||[]).length,1);
for(const card of devicePicker(states).cards)assert.equal(card.tap_action.confirmation,undefined);
assert.equal(devices({...states,[`${prefix}_configured_model_profile`]:{state:'int14s_bw'}}).length,2);
console.log('Cook Control: three devices, view-only selection, correct probe layouts, freshness, history pagination/export and read-only strategy passed.');
