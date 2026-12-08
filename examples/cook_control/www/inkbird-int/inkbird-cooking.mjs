import {escape as e, displayTemperature, celsiusTemperature, displayTemperatureDelta, celsiusTemperatureDelta, formatTemperature, recordedPoint, pointLabel, foodPolicies, foodOperand, foodValue, foodCoverage} from './inkbird-cook-session.mjs?v=1.5.0';
import {probeColor, probeFigure, dishGauge, cookTrendLane} from './inkbird-cook-visuals.mjs?v=1.5.0';
import {presetGroups, presetName} from './inkbird-cook-presets.mjs?v=1.5.0';
import {comparison, compareStyle} from './inkbird-cook-compare.mjs?v=1.5.0';
import {prealarmControl, prealarmChoices, prealarmReady, writePrealarm} from './inkbird-cook-equipment.mjs?v=1.5.0';

const draftKey = 'inkbird-cook-draft';
const icon = name => '<ha-icon aria-hidden="true" icon="mdi:' + name + '"></ha-icon>';
const finite = Number.isFinite;
const round = value => Math.round(value * 10000) / 10000;
const state = (p, key) => p._hass?.states?.[key]?.state;
const hasDish = (d, c) => !!d.cook && !!c && (c.started != null || c.armed === true);
const session = d => d?.cook?.id ?? d?.session ?? null;
const eventName = (d, c) => c.cook_name || d.cook?.name || '';
const sameProbe = (r, x) => r.d.id === x.device_id && String(r.l.id) === String(x.channel);
const token = ({d, l, c}) => ({device_id:d.id, channel:String(l.id), expected_session:session(d), expected_generation:c.generation});
const sameToken = (r, x) => r && x && sameProbe(r, x) && session(r.d) === x.expected_session && r.c.generation === x.expected_generation;
const idAttrs = r => ' data-device="' + e(r.d.id) + '" data-probe="' + e(r.l.id) + '"';
const probeName = (p, r) => p.channelName(r.d, r.l, {name:r.l.name});
const assignment = (p, r) => r.d.alias + ' / ' + probeName(p, r);
const figure = r => '<span class="cook-probe" role="img" aria-label="P'+e(r.l.id)+'">' + probeFigure(r.d.model, String(r.l.id), probeColor(r.c),r.d.id) + '<span class="probe-number">P'+e(r.l.id)+'</span></span>';
const date = (p, seconds) => finite(seconds) ? new Date(seconds * 1000).toLocaleString(p.language === 'Italiano' ? 'it-IT' : 'en-GB', {month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'}) : '\u2014';
const timestamp = () => Date.now() / 1000;
const elapsed = start => {
  if (!finite(start)) return '\u2014';
  const minutes = Math.floor(Math.max(0, timestamp() - start) / 60);
  return minutes >= 60 ? Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min' : minutes + ' min';
};
function probes(p) {
  return (p.data.devices || []).flatMap(d => d.layout.map(l => ({d, l, c:d.channels[l.id]})).filter(r => r.c));
}
const liveGroups=p=>(p.data.cook_groups||[]).filter(g=>g.ended==null);
const membersOf=(p,g)=>probes(p).filter(r=>hasDish(r.d,r.c) && g.members.some(m=>sameProbe(r,m) &&
  m.session===session(r.d) && m.started===r.c.started));
const groupOf=(p,r)=>liveGroups(p).find(g=>g.members.some(m=>sameProbe(r,m) && m.session===session(r.d) && m.started===r.c.started));
const preparationOf=(p,r)=>groupOf(p,r)?.members.find(m=>sameProbe(r,m))?.dish_id;
function fresh(r, source = 'temperature') {
  const c = r.c;
  if (!finite(c[source]) || (source==='ambient' && !r.l.ambient_entity)) return false;
  const key=source==='ambient' && 'ambient_epoch' in c ? 'ambient_epoch' : 'epoch';
  const epoch=c[key], age=timestamp()-epoch;
  if (key in c) return finite(epoch) && age>=-60 && age<=120;
  return !!c.fresh && source===(c.band?.source || 'temperature');
}
const grouped=(p,r)=>p.data.capabilities?.grouped_probe_sensors===true && Array.isArray(r?.l.temperature_sensors);
const modelKey=r=>String(r?.d.model || '').toLowerCase().replace(/[-_ ]/g,'');
const wired=r=>modelKey(r)==='iht2pb' && ['2','3'].includes(String(r.l.id));
const supportsHead=r=>modelKey(r)!=='iht2pb' && modelKey(r)!=='int11ib' && (modelKey(r)!=='int12bw' || String(r.l.id)==='1');
function points(p,r) {
  if(!r) return [];
  if(grouped(p,r)) return r.l.temperature_sensors.filter(s=>s?.entity && ((s.group==='food' && /^(temperature|food_[1-4])$/.test(s.id)) || (s.group==='ambient' && s.id==='ambient' && supportsHead(r))));
  return [...(r.l.entity || (!('entity' in r.l) && 'temperature' in r.c)?[{id:'temperature',group:'food'}]:[]),
    ...(r.l.ambient_entity && supportsHead(r)?[{id:'ambient',group:'ambient'}]:[])];
}
const foods=(p,r)=>points(p,r).filter(s=>s.group==='food');
const policiesOn=(p,r)=>p.data.capabilities?.multi_food_policies===true && grouped(p,r) &&
  ['int14sbw','int12ebw'].includes(modelKey(r)) && foods(p,r).some(s=>/^food_[1-4]$/.test(s.id));
const policyText=(p,id)=>id==='first_to_target'?p.t('When the first point reaches the target','Al primo punto che raggiunge l’obiettivo'):
  p.t('When the mean reaches the target','Quando la media raggiunge l’obiettivo');
function ovenSource(p,r) {
  if(!r)return null;
  const iht=modelKey(r)==='iht2pb', id=iht?'temperature':'ambient', group=iht?'food':'ambient';
  if(iht?!wired(r):!supportsHead(r) || !/^in[tg]\d/.test(modelKey(r)))return null;
  if('chamber_source' in r.c && r.c.chamber_source!==id)return null;
  // If a descriptor list exists, an absent member cannot be recovered from a legacy alias.
  if(Array.isArray(r.l.temperature_sensors) && !r.l.temperature_sensors.some(s=>s?.entity && s.id===id && s.group===group))return null;
  return points(p,r).some(s=>s.id===id && s.group===group)?id:null;
}
const hasAmbient=(p,r)=>ovenSource(p,r)==='ambient';
function ratedRange(r,id,oven=id==='ambient') {
  if(!r || !id)return null;
  const published=oven?r.c.chamber_limits_c:r.c.food_limits_c;
  if(Array.isArray(published) && published.length===2 && published.every(finite) && published[0]<published[1])return published;
  const model=modelKey(r);
  if(id==='ambient' && supportsHead(r) && ['int12bw','int14bw','int14sbw','int12ebw'].includes(model))return [0,300];
  if(id==='temperature' && ['int12bw','int14bw','int11ib'].includes(model))return [-10,100];
  if((/^food_[1-4]$/.test(id) || foodPolicies.includes(id)) && ['int14sbw','int12ebw'].includes(model))return [-10,100];
  return model==='iht2pb' && ['1','2','3'].includes(String(r.l.id)) && id==='temperature'?[-50,300]:null;
}
const coreTitle=p=>p.t('Food core','Cuore');
const chamberTitle=p=>p.t('External head (chamber)','Testa esterna (camera)');
const pointName=(p,id)=>pointLabel(id,p.t.bind(p)) || coreTitle(p);
function reading(p,r,id) {
  if(foodPolicies.includes(id) && policiesOn(p,r))return foodOperand(id,key=>reading(p,r,key));
  if(!points(p,r).some(s=>s.id===id))return {value:null,epoch:null,fresh:false};
  let point;
  if(grouped(p,r)) {
    const {value,epoch}=r.c.sensor_readings?.[id] || {},age=timestamp()-epoch;
    point={value,epoch,fresh:finite(value) && finite(epoch) && age>=-60 && age<=120};
  } else point={value:r.c[id],epoch:id==='ambient' && 'ambient_epoch' in r.c?r.c.ambient_epoch:r.c.epoch,fresh:fresh(r,id)};
  const limits=ratedRange(r,id);
  if(r.c.sensor_freshness_sources?.[id]==='outside_sensor_range' || (limits && finite(point.value) && !inside(point.value,...limits)))
    return {value:null,epoch:null,fresh:false,outside:true};
  return point;
}
const available=(p,r)=>points(p,r).some(s=>reading(p,r,s.id).fresh);
const ovenReady=(p,r)=>!!ovenSource(p,r) && reading(p,r,ovenSource(p,r)).fresh;
const assignable=(p,r,role)=>role==='band'?ovenReady(p,r):foods(p,r).some(s=>reading(p,r,s.id).fresh);
const readingStatus=(p,v)=>v.outside?p.t('Outside sensor range','Fuori campo'):v.stats && !v.fresh?p.t('Insufficient fresh points','Punti aggiornati insufficienti'):!finite(v.value)?p.t('Offline','Offline'):v.fresh?p.t('Current','Aggiornata'):p.t('Stale','Non recente');
const readingLabel=(p,kind)=>kind==='oven'?p.t('Oven/BBQ','Forno/BBQ'):p.t('Food temperature','Temperatura della pietanza');
function groupedReadings(p,r,primary=null) {
  const food=foods(p,r), selected=policiesOn(p,r) && !hasDish(r.d,r.c)?'first_to_target':grouped(p,r)?r.c.food_sensor || food[0]?.id:'temperature';
  const head=hasAmbient(p,r), rows=[];
  if(food.length && primary!=='food' && !(primary==='oven' && wired(r)))rows.push(['food',selected]);
  if(head && !primary)rows.push(['oven','ambient']); // Active dishes render the head beside the food dial.
  const compact=rows.map(([kind,id])=>{
    const v=reading(p,r,id);
    return '<div data-reading="'+kind+'"><strong>'+e(readingLabel(p,kind))+(v.stats?' · '+e(pointName(p,id)):'')+'</strong><div>'+e(v.stats?foodValue(v.value,p.unit):p.temp(v.value))+' · '+e(readingStatus(p,v))+'</div>'+
      (v.stats?'<div data-food-coverage>'+e(foodCoverage(v.stats,p.unit,p.t.bind(p)))+'</div>':'')+'</div>';
  }).join('');
  const details=food.length>1?section(p,'food-points:'+r.d.id+':'+r.l.id,p.t('Food sensing points','Punti di misura della pietanza'),food.map(s=>{
    const v=reading(p,r,s.id);
    return '<div data-sensor-id="'+e(s.id)+'">'+e(pointName(p,s.id))+': '+e(p.temp(v.value))+' · '+e(readingStatus(p,v))+'</div>';
  }).join('')):'';
  return compact || details?'<div class="probe-readings">'+compact+details+'</div>':'';
}
const sourceName = (p, band) => !band ? p.t('Food core','Cuore') : band.source === 'ambient' ? p.t('Ambient sensor','Sensore ambiente') : p.t('External probe (oven/BBQ)','Sonda esterna (forno/BBQ)');
const ovenLabel=(p,r)=>wired(r)?sourceName(p,{source:'temperature'}):chamberTitle(p);
const range = (p, band) => band.low == null ? '\u2264 ' + p.temp(band.high) : p.temp(band.low) + ' \u2013 ' + p.temp(band.high);
function chamberReadout(p,r,band) {
  const point=reading(p,r,'ambient'), {value,fresh}=point, t=p.t.bind(p);
  const hasHigh=finite(band?.high), hasLow=finite(band?.low);
  const configured=hasHigh && (band.low==null || (hasLow && band.low<band.high));
  const zone=!fresh || !finite(value)?'unavailable':!configured?'unconfigured':
    value>band.high?'high':hasLow && value<band.low?'low':'in';
  const status=zone==='unavailable'?readingStatus(p,point):zone==='unconfigured'?t('Reading only','Solo lettura'):
    zone==='high'?t('Above maximum','Sopra il massimo'):zone==='low'?t('Below minimum','Sotto il minimo'):
    hasLow?t('In range','In fascia'):t('Within limit','Entro il limite');
  const fmt=new Intl.NumberFormat(p.language==='Italiano'?'it-IT':'en-GB',{maximumFractionDigits:3});
  const n=v=>fmt.format(displayTemperature(v,p.unit));
  const limits=configured?(hasLow?n(band.low)+'–':'≤ ')+n(band.high)+' °'+p.unit:'';
  let track='';
  if(zone!=='unavailable' && configured && hasLow){
    const pad=(band.high-band.low)/4, min=Math.min(value,band.low)-pad, max=Math.max(value,band.high)+pad;
    const percent=x=>(100*(x-min)/(max-min)).toFixed(2)+'%';
    track='<span class="oven-track" aria-hidden="true" style="--lower:'+percent(band.low)+';--upper:'+percent(band.high)+';--sample:'+percent(value)+'"><i></i></span>';
  }
  const alert=fresh && configured && r.c.armed && (r.c.chamber_state==='high'?t('High alert','Avviso sopra limite'):
    r.c.chamber_state==='low'?t('Low alert','Avviso sotto limite'):'');
  return '<div class="dish-oven" data-reading="oven" data-zone="'+zone+'"><div class="oven-top"><strong>'+e(readingLabel(p,'oven'))+'</strong>'+
    '<strong class="oven-value">'+e(p.temp(value))+'</strong></div><div class="oven-band">'+
    (limits?'<span class="oven-limits" title="'+e(chamberSummary(p,band,p.unit))+'">'+e(limits)+'</span>':'')+
    '<span class="oven-status">'+e(status)+'</span></div>'+track+
    (alert?'<small class="oven-alert">'+icon('bell-outline')+' '+e(alert)+'</small>':'')+'</div>';
}
const badgeButton = (action, glyph, label, attrs='', text=false) => '<button type="button" data-cook-action="' + action + '" class="' + (text?'':'icon') + '" title="' + e(label) + '" aria-label="' + e(label) + '"' + attrs + '>' + icon(glyph) + (text?' '+e(label):'') + '</button>';
const option = (value, label, selected, disabled=false) => '<option value="' + e(value) + '"' + (selected?' selected':'') + (disabled?' disabled':'') + '>' + e(label) + '</option>';
const section = (p, key, label, content, forceOpen=false) => '<details data-section="' + e(key) + '" ' + (forceOpen || p.openCards?.has('undefined:'+key)?'open':'') + '><summary>' + e(label) + '</summary>' + content + '</details>';

export const cookingStyle = [
  '.cook-cohort{border-block-start:1px solid var(--divider-color);margin:16px 0;padding-top:12px}.cook-cohort .cook-heading h2{overflow-wrap:anywhere}.group-form fieldset{min-width:0}.group-probe-row{display:flex;align-items:end;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--divider-color);padding:8px 0}.group-probe-row strong{flex:1 1 190px;overflow-wrap:anywhere}.group-probe-row label{flex:1 1 145px}.group-probe-row select{width:100%}',
  '.cook-preparation{padding-top:8px;margin:12px 0;border-top:1px solid var(--divider-color)}.cook-preparation h3{overflow-wrap:anywhere}',
  compareStyle,
  '.cook-home,.cook-form{display:grid;gap:16px;margin:18px 0;overflow-wrap:anywhere}',
  '.cook-heading,.dish-head,.dish-ops{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}',
  '.cook-home h2 small{font-size:14px;font-weight:400}.cook-list{display:grid;gap:0}',
  '.cook-dish{display:grid;grid-template-columns:minmax(160px,1fr) minmax(0,2.4fr);grid-template-areas:"name stats" "state actions" "more more";align-items:center;gap:7px 18px;padding:14px 0;border:0;border-bottom:1px solid var(--divider-color);border-radius:0;background:transparent}',
  '.cook-dish .dish-head{grid-area:name}.cook-dish .dish-ops{grid-area:actions}.cook-dish>p{grid-area:state;margin:0}.cook-dish .dish-stats{grid-area:stats;margin:0}.dish-stats div:first-child dd{font-size:18px;font-weight:650}',
  '.dish-more{grid-area:more;display:flex;flex-wrap:wrap;gap:0 20px;color:var(--secondary-text-color);min-width:0}.dish-more details[open]{flex:1 1 100%}.dish-more summary{font-size:13px}.cook-home .cohort button{max-width:100%;overflow-wrap:anywhere}',
  '.cook-trend{--ink:#168278;margin:8px 0 18px;max-width:820px;color:var(--primary-text-color);font-variant-numeric:tabular-nums}.cook-trend[data-trend=oven]{--ink:#c26b21}.cook-trend figcaption,.trend-legend{display:flex;align-items:baseline;gap:4px 14px;flex-wrap:wrap}.cook-trend figcaption{font-weight:600}.cook-trend figcaption strong{font-size:16px}.cook-trend figcaption small,.trend-times,.trend-axis{color:var(--secondary-text-color)}',
  '.trend-frame{display:grid;grid-template-columns:40px minmax(0,1fr);height:112px;margin-top:8px}.trend-axis,.trend-plot{position:relative}.trend-axis span{position:absolute;right:6px;transform:translateY(-50%);font-size:12px}.trend-plot .spark{display:block;width:100%;height:100%;margin:0}.trend-plot svg line,.trend-plot svg path{vector-effect:non-scaling-stroke}.trend-gridline{stroke:var(--divider-color,#aaa);stroke-width:1}.trend-plot [data-line]{stroke:var(--ink);stroke-width:2.5;stroke-linejoin:round}.trend-plot [data-guide]{stroke:currentColor;stroke-width:1.5;stroke-dasharray:6 4}.trend-plot [data-guide=early]{stroke-dasharray:2 4}.trend-plot [data-band]{fill:var(--ink);opacity:.15}',
  '.trend-frame{grid-template-rows:minmax(0,1fr)}.trend-plot .spark{position:absolute;inset:0}.trend-dot{position:absolute;width:6px;height:6px;border-radius:50%;background:var(--ink);transform:translate(-50%,-50%);pointer-events:none}.trend-empty{position:absolute;bottom:4px;left:4px;background:var(--card-background-color,#fff);padding:2px 6px;font-size:12px}.trend-times{display:flex;justify-content:space-between;margin-left:40px;font-size:12px}.trend-legend{margin:4px 0 0 40px;font-size:13px}.trend-key{display:inline-flex;align-items:center;gap:6px}.trend-key i{display:inline-block;width:20px;border-top:2px dashed currentColor}.trend-key .trend-reading{border-top:3px solid var(--ink)}.trend-key .trend-early{border-top-style:dotted}',
  '@media(max-width:760px){.cook-dish{grid-template-columns:minmax(0,1fr);grid-template-areas:"name" "stats" "state" "actions" "more";gap:9px}.cook-dish .dish-stats{margin:0}}',
  '.dish-head h3{margin:0;font-size:20px;font-weight:700;line-height:1.25}.dish-head>div,.cook-form label,.cook-home details{min-width:0}.dish-ops{justify-content:flex-start}',
  '.dish-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px 14px;margin:10px 0}.dish-stats dt{color:var(--secondary-text-color);font-size:12px}.dish-stats dd{margin:2px 0;font-variant-numeric:tabular-nums}',
  '.cook-home summary,.cook-form summary{cursor:pointer;padding:9px 0}.cook-dish .dish-head{justify-content:flex-start;flex-wrap:nowrap;gap:12px}',
  '.dish-head .dish-assignment{display:block;margin-top:3px;font-size:16px;font-weight:600;line-height:1.35;color:var(--primary-text-color);overflow-wrap:anywhere}',
  '.cook-probe{display:grid;grid-template-rows:132px 24px;justify-items:center;align-items:center;width:44px;gap:4px;flex:none}.cook-probe .probe-figure{display:block;width:44px;height:132px;margin:0}.probe-number{font:700 18px/24px system-ui;font-variant-numeric:tabular-nums;color:var(--primary-text-color);white-space:nowrap}',
  '.probe-pool{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,145px),1fr));gap:12px 8px;margin:8px 0 16px;padding:0;list-style:none}.probe-pool li{display:flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere}.probe-pool small{display:block}.probe-availability h3{margin:0 0 10px}',
  '.probe-readings{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:14px}.probe-readings strong{display:block}.dish-more>.probe-readings{flex-basis:100%}.probe-pool li{display:grid;grid-template-columns:auto minmax(0,1fr);align-content:start}.probe-pool .probe-readings{grid-column:1/-1}',
  '.cook-home .cohort{padding:8px 0;border-bottom:1px solid var(--divider-color)}.cook-home .delivery{margin:0 0 8px}',
  '.cook-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.cook-fields select,.cook-fields input:not([type=checkbox]){width:100%}',
  '.early-field{display:grid;gap:6px;max-width:420px}.early-controls{display:grid;grid-template-columns:100px minmax(0,1fr);align-items:center;gap:12px}.early-controls input{width:100%;margin:0}.early-controls input[type=range]{padding:0;accent-color:var(--primary-color)}',
  '.cook-form fieldset{margin:0;padding:12px 0;border:0;border-top:1px solid var(--divider-color);min-width:0}.cook-form legend{font-weight:600}.cook-form .field{display:grid;gap:4px;align-content:start}',
  '.cook-form{max-width:760px}.cook-form .row{margin-top:8px}.cook-review{margin:0;display:grid;gap:4px}.cook-review div{display:flex;gap:12px;justify-content:space-between}.cook-review dd{margin:0;text-align:end}',
  '@media(max-width:550px){.cook-fields{grid-template-columns:minmax(0,1fr)}.dish-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.dish-ops button:not(.icon){max-width:100%}.cook-review div{flex-wrap:wrap}.cook-form .row button{flex:1}.cook-heading{align-items:flex-start}}',
  `.cook-dish{--dish-ink:var(--cook-series,var(--primary-color,#168278));container:active-dish / inline-size;display:block;padding:6px 10px;border:1px solid var(--divider-color,#aaa);border-top:3px solid var(--dish-ink);border-radius:6px;background:var(--ha-card-background,var(--card-background-color,#fff))}
  .dish-grid{display:grid;grid-template-columns:minmax(0,.92fr) minmax(0,1.28fr);grid-template-areas:"name stats" "mini stats" "times state" "more actions";align-items:center;gap:3px 12px}
  .dish-grid:has(>.dish-more details[open]){grid-template-areas:"name stats" "mini stats" "times state" "more more" "actions actions"}
  .dish-grid>*{min-width:0}.dish-grid .dish-mini{grid-area:mini}.dish-grid .dish-readout{grid-area:stats}.dish-grid .dish-times{grid-area:times}.dish-grid .dish-condition{grid-area:state;margin:0}
  .cook-home .cook-probe,.cook-dish .cook-probe{width:30px;grid-template-rows:62px 22px;gap:1px}
  .cook-home .cook-probe .probe-figure,.cook-dish .cook-probe .probe-figure{width:24px;height:62px}
  .cook-home .probe-number,.cook-dish .probe-number{font-size:17px;line-height:22px}
  .cook-dish .dish-head{display:grid;grid-template-columns:30px minmax(0,1fr);align-items:center;gap:7px;padding-block:2px}
  .dish-side{min-width:0}.dish-head .dish-title h3{font-size:19px;line-height:1.45}.dish-title .dish-assignment{margin-top:0}
  .dish-readout{display:grid;grid-template-columns:minmax(88px,.65fr) minmax(0,1.6fr);align-items:center;gap:8px}
  .dish-primary{text-align:center;font-size:12px;line-height:1.22}.dish-primary>strong{display:block;font-weight:600}.dish-primary small,.dish-primary [data-food-coverage]{font-size:12px;color:var(--secondary-text-color)}
  .dish-instrument{display:grid;justify-items:center;align-items:end;max-width:120px;margin:auto}.dish-instrument>*{grid-area:1/1}
  .dish-gauge{display:block;width:100%;height:auto}.dish-instrument b{font-size:20px;line-height:1.2;font-variant-numeric:tabular-nums;white-space:nowrap}
  .dish-side{border-inline-start:1px solid var(--divider-color,#aaa);padding-inline-start:9px}
  .cook-dish .dish-stats{grid-template-columns:repeat(auto-fit,minmax(min(100%,94px),1fr));gap:3px 8px}
  .cook-dish .dish-stats dd,.cook-dish .dish-stats div:first-child dd{font-size:14px;font-weight:650;margin:0}
  .dish-side .probe-readings{font-size:13px;gap:2px 8px}.dish-side .probe-readings strong{font-size:12px}.dish-side .probe-readings details{flex-basis:100%}
  .dish-side .probe-readings summary,.cook-dish .dish-more summary{padding:3px 0}
  .dish-oven{--oven-tone:var(--primary-text-color);display:grid;gap:2px;margin:0 0 5px;font-variant-numeric:tabular-nums}
  .oven-top,.oven-band{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:0 5px}
  .oven-top>strong:first-child{font-size:14px;line-height:1.2}.oven-top .oven-value{font-size:24px;line-height:1.06;white-space:nowrap}
  .oven-band{font-size:12px;line-height:1.25}.oven-limits{color:var(--secondary-text-color);white-space:nowrap}.oven-status{font-weight:650;color:var(--oven-tone)}
  .dish-oven[data-zone=in]{--oven-tone:color-mix(in srgb,var(--success-color,#297652) 70%,var(--primary-text-color,CanvasText))}
  .dish-oven:is([data-zone=high],[data-zone=low]){--oven-tone:color-mix(in srgb,var(--warning-color,#a45712) 65%,var(--primary-text-color,CanvasText))}
  .dish-primary[data-reading=oven] .dish-instrument b{font-size:23px}
  .dish-oven:is([data-zone=high],[data-zone=low]) .oven-value{color:var(--oven-tone)}
  .dish-oven:is([data-zone=unconfigured],[data-zone=unavailable]) .oven-status,.dish-oven[data-zone=unavailable] .oven-value{color:var(--secondary-text-color)}
  .oven-track{height:5px;position:relative;background:var(--divider-color,#aaa);margin:2px 4px 2px 0;border-radius:2px}
  .oven-track:before{content:"";position:absolute;inset:0 calc(100% - var(--upper)) 0 var(--lower);background:var(--success-color,#297652);opacity:.65}
  .oven-track i{position:absolute;left:var(--sample);top:50%;width:7px;height:7px;transform:translate(-50%,-50%);border-radius:50%;background:var(--primary-text-color,#202427);box-shadow:0 0 0 1.5px var(--card-background-color,#fff)}
  .oven-alert{color:var(--secondary-text-color);line-height:1.3}.oven-alert ha-icon{--mdc-icon-size:14px}
  .cook-dish .dish-condition,.dish-times,.dish-mini{font-size:12px;line-height:1.3}.dish-condition ha-icon{--mdc-icon-size:16px}
  .dish-mini{--ink:var(--dish-ink);margin:0;min-width:0;color:var(--primary-text-color);font-variant-numeric:tabular-nums}
  .dish-mini figcaption{font-weight:600}.dish-mini .trend-frame{height:34px;margin:2px 0;grid-template-columns:30px minmax(0,1fr)}
  .dish-mini .trend-axis span,.dish-mini .trend-times{font-size:11px}.dish-mini .trend-times{margin-left:34px}.dish-mini .trend-times.single{justify-content:center}
  .dish-mini-plot{position:absolute;inset:0;display:block;width:100%;height:100%}.dish-mini-plot [data-mini-line]{stroke:var(--ink);stroke-width:2}
  .dish-mini-plot [data-mini-guide]{stroke:currentColor;stroke-width:1;stroke-dasharray:6 4}.dish-mini-plot [data-mini-guide=early]{stroke-dasharray:2 4}
  .dish-mini-plot [data-mini-band]{fill:var(--ink);opacity:.15}.dish-mini .trend-dot{width:5px;height:5px}
  .dish-times{display:flex;gap:1px 9px;flex-wrap:wrap;color:var(--secondary-text-color)}
  .cook-dish .dish-more{gap:0 12px}.dish-more details[open]{min-width:0}
  .cook-dish .dish-ops{gap:4px}.cook-dish .dish-ops button{min-height:34px;padding:3px 7px;font-size:13px;line-height:1.2}
  .cook-dish .dish-ops .icon{width:34px;padding:3px}.cook-dish :is(button,summary):focus-visible{outline:2px solid currentColor;outline-offset:2px}
  @container active-dish (max-width:510px){.dish-grid,.dish-grid:has(>.dish-more details[open]){grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);grid-template-areas:"name state" "stats stats" "mini times" "more more" "actions actions";gap:5px 8px}.dish-times{display:grid}.dish-readout{grid-template-columns:minmax(90px,1fr) minmax(0,2fr)}}
  @container active-dish (max-width:310px){.dish-grid,.dish-grid:has(>.dish-more details[open]){grid-template-columns:minmax(0,1fr);grid-template-areas:"name" "stats" "state" "mini" "times" "more" "actions"}.dish-times{display:flex}}
  @media(min-width:1050px){
    @container active-dish (min-width:355px) and (max-width:510px){
      .dish-grid,.dish-grid:has(>.dish-more details[open]){grid-template-columns:minmax(0,1.09fr) minmax(70px,.72fr) minmax(0,1.38fr)}
      .dish-grid{grid-template-areas:"name gauge stats" "mini mini times" "state more more" "actions actions actions";gap:3px 6px}
      .dish-grid:has(>.dish-more details[open]){grid-template-areas:"name gauge stats" "mini mini times" "state state state" "more more more" "actions actions actions"}
      .dish-readout{display:contents}.dish-primary{grid-area:gauge}.dish-side{grid-area:stats;padding-inline-start:5px}
      .cook-dish .dish-stats{display:grid;grid-template-columns:1fr;gap:2px;margin:1px 0}
      .dish-stats>div{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:0 4px}
      .dish-head .dish-title h3{line-height:1.28}
    }
  }
  @media(pointer:coarse){.cook-dish .dish-ops button{min-height:44px}.cook-dish .dish-ops .icon{width:44px}.cook-dish summary{min-height:32px;align-content:center}}`
].join('');

function delivery(p, r, chamber=false) {
  const c=r.c, outputs=(chamber?c.chamber_delivery:c.delivery) || [], notice=chamber?c.chamber_notice_id:c.notice_id;
  if (!outputs.length) return '';
  const labels = {accepted:p.t('Service accepted','Accettato dal servizio'),queued:p.t('Queued','In coda'),sending:p.t('Sending','Invio in corso'),error:p.t('Error','Errore'),unknown:p.t('Check delivery','Esito da verificare'),disabled:p.t('Disabled','Disattivato'),cancelled:p.t('Cancelled','Annullato'),skipped:p.t('TV off','TV spenta')};
  const failed = outputs.some(o => ['error','unknown'].includes(o.state));
  const rows = outputs.map(o => '<div>' + e(o.label) + ': ' + e(labels[o.state] || o.state) + (o.error?' ('+e(o.error)+')':'') + (notice && ['error','unknown'].includes(o.state) ? badgeButton('retry','refresh',p.t('Retry this output','Riprova questa uscita'),idAttrs(r)+' data-stream="'+(chamber?'chamber':'primary')+'" data-notice="'+e(notice)+'" data-output="'+e(o.id)+'"'):'') + '</div>').join('');
  const title=failed?p.t('Check alert delivery','Verifica consegna avviso'):p.t('Alert delivery','Consegna avviso');
  const source=chamber?chamberTitle(p):c.band?p.t('Oven/BBQ','Forno/BBQ'):pointName(p,c.food_sensor || foods(p,r)[0]?.id);
  return section(p, (chamber?'chamber-delivery:':'delivery:')+r.d.id+':'+r.l.id, title+(grouped(p,r)?' · '+source:''), '<div class="delivery">'+rows+'</div>');
}

export function dishLive(p, d, l) {
  const r = {d, l, c:d.channels[l.id]}, c = r.c;
  if (!hasDish(d,c)) return '';
  const b=c.band, t=p.t.bind(p), started=c.started ?? d.cook?.started, preparation=preparationOf(p,r);
  const food=grouped(p,r)?c.food_sensor || foods(p,r)[0]?.id:'temperature';
  const validSource=!b || (!!ovenSource(p,r) && b.source===ovenSource(p,r));
  const src=b?b.source:food;
  const kind=b?'oven':'food';
  const v=reading(p,r,src), recent=v.fresh, measured=v.value;
  const label=!validSource?p.t('Oven/BBQ','Forno/BBQ'):b && wired(r)?ovenLabel(p,r):grouped(p,r)?pointName(p,src):sourceName(p,b);
  const condition = !b && c.outside_food ? t('Probe out of food','Sonda fuori dalla pietanza') :
    !b && c.food_in_position===false ? t('Waiting for a reading after reinsertion','In attesa della lettura dopo il reinserimento') :
    preparation?(c.armed?t('Probe and dish alerts','Avvisi sonda e pietanza'):t('Alerts on the preparation','Avvisi sulla pietanza')) :
    !validSource?p.t('Edit the dish: this is not an oven sensor.','Modifica la pietanza: questo non è un sensore forno.') : !c.armed ? p.t('HA alerts off','Avvisi HA spenti') : !recent ? p.t('Awaiting reading','In attesa di lettura') :
    b ? (c.band_state === 'high' ? p.t('High alert','Avviso sopra limite') : c.band_state === 'low' ? p.t('Low alert','Avviso sotto limite') : measured > b.high ? p.t('Above maximum','Sopra il massimo') : b.low != null && measured < b.low ? p.t('Below minimum','Sotto il minimo') : p.t('Within range','In intervallo')) :
    c.reached ? p.t('Target reached','Obiettivo raggiunto') : c.status === 'ready' ? p.t('Confirming target','Verifica obiettivo') : p.t('HA alerts on','Avvisi HA attivi');
  const head=!b && hasAmbient(p,r) && !groupOf(p,r);
  const trendLabel=p.t('Temperature trend','Andamento temperatura')+' / '+label+(head?' + '+chamberTitle(p):'');
  const recentSamples=(d.recent || []).filter(s=>finite(s.at) && s.at>=(started ?? 0));
  const guide=(id,label,value)=>({id,label,value});
  const bandGuides=band=>[guide('low',p.t('Oven minimum','Minimo forno'),band?.low),guide('high',p.t('Oven maximum','Massimo forno'),band?.high)];
  const foodGuides=c.target>0?[guide('target',p.t('Current target','Obiettivo attuale'),c.target),
    guide('early',p.t('Early alert','Preavviso HA'),(c.armed || preparation) && c.early_delta_c>0?c.target-c.early_delta_c:null)]:[];
  const lane=(kind,id,title,refs,mini=false)=>{
    const point=reading(p,r,id);
    return cookTrendLane({kind,label:title,guides:refs.filter(g=>finite(g.value)),current:point.value,status:readingStatus(p,point),
      rows:recentSamples.map(s=>({at:s.at,value:validSource?recordedPoint(s.channels?.[l.id],id,s.at):null})),
      unit:p.unit,language:p.language,t,mini,windowStart:started,windowEnd:Math.floor(timestamp())});
  };
  const graph=!validSource?'':b?lane('oven',src,ovenLabel(p,r),bandGuides(b)):
    lane('food',src,label,foodGuides)+(head?lane('oven','ambient',chamberTitle(p),bandGuides(c.chamber_band?.source==='ambient'?c.chamber_band:null)):'');
  const details=graph+'<p>'+p.t('Started','Inizio')+': '+date(p,c.started ?? d.cook?.started)+' &middot; '+p.t('Last reading','Ultima lettura')+': '+date(p,v.epoch)+'</p>'+
    (head && c.chamber_band?.source==='ambient' && c.chamber_band.mode==='target'?'<p>'+e(t('Oven target','Obiettivo forno')+': '+chamberSummary(p,c.chamber_band,p.unit))+'</p>':'')+
    (b?'<p>'+p.t('Alert delay','Ritardo avviso')+': '+e(b.delay)+' min &middot; '+p.t('Re-entry margin','Margine di rientro')+': '+e(delta(b.margin,p.unit))+' \u00b0'+p.unit+'</p>':'')+
    (recent && finite(c.rate) && src==='temperature'?'<p>'+p.t('Trend','Variazione')+': '+displayTemperatureDelta(c.rate,p.unit).toFixed(1)+' \u00b0'+p.unit+'/h</p>':'');
  const refs=!validSource?[]:b?bandGuides(b):foodGuides;
  const pendingPosition=!b && !c.outside_food && c.food_in_position===false;
  const mainValue=pendingPosition?p.temp(null):validSource && v.stats?foodValue(measured,p.unit):p.temp(validSource?measured:null);
  const primaryLabel=!b && c.outside_food?t('Reading out of food','Lettura fuori dalla pietanza'):readingLabel(p,kind)+(v.stats?' · '+label:'');
  const primary='<div class="dish-primary" data-reading="'+kind+'"><strong>'+e(primaryLabel)+'</strong>'+
    '<div class="dish-instrument">'+dishGauge(measured,ratedRange(r,src,!!b),refs,validSource && recent && c.food_in_position!==false)+'<b>'+e(mainValue)+'</b></div>'+
    (validSource?'<small>'+e(readingStatus(p,v))+'</small>':'')+(validSource && v.stats?'<div data-food-coverage>'+e(foodCoverage(v.stats,p.unit,t))+'</div>':'')+'</div>';
  const metric=(label,value)=>'<div><dt>'+e(label)+'</dt><dd>'+e(value)+'</dd></div>';
  let metrics=b?metric(t('Oven range','Intervallo forno'),range(p,b)):metric(t('HA target','Obiettivo HA'),c.target>0?p.temp(c.target):'\u2014');
  if(!b && haEarly(p) && finite(c.early_delta_c) && c.target>0)
    metrics+=metric(t('HA early alert','Preavviso HA'),(c.armed || preparation) && c.early_delta_c>0?p.temp(c.target-c.early_delta_c):t('Off','Disattivato'));
  if(l.battery_entity && finite(c.battery) && c.battery>=0 && c.battery<=100)
    metrics+=metric(t('Probe battery','Batteria sonda'),c.battery+'%'+(c.battery_suspect===true?t(' (suspect)',' (dato sospetto)'):''));
  if(l.target_entity && finite(c.device_target))
    metrics+=metric(t('Physical alarm limit','Soglia allarme fisico'),p.temp(c.device_target));
  const secondary=groupedReadings(p,r,kind);
  const chamber=head?chamberReadout(p,r,c.chamber_band?.source==='ambient'?c.chamber_band:null):'';
  const instruments='<div class="dish-readout">'+primary+'<div class="dish-side">'+chamber+secondary+'<dl class="dish-stats">'+metrics+'</dl></div></div>';
  return instruments+
    '<p class="dish-condition">'+icon(c.armed?'bell-outline':'bell-off-outline')+' '+e(condition)+
    (c.rest?' &middot; '+p.t('Rest until','Riposo fino alle')+' '+date(p,c.rest):'')+(c.snooze?' &middot; '+p.t('Reminder at','Promemoria alle')+' '+date(p,c.snooze):'')+
    (c.stall_progress?.tracking?' &middot; '+p.t('Checking for a stall','Verifica stallo')+' '+elapsed(timestamp()-c.stall_progress.elapsed):'')+'</p>'+
    lane(b?'oven':'food',src,b && validSource?ovenLabel(p,r):label,refs,true)+
    '<div class="dish-times"><span>'+e(t('Elapsed','Trascorso'))+': '+e(elapsed(started))+'</span><span>'+e(t('Deadline','Scadenza'))+': '+e(date(p,c.expires ?? d.cook?.expires))+'</span></div>'+
    '<div class="dish-more">'+
    section(p,'trend:'+d.id+':'+l.id,trendLabel,details)+delivery(p,r)+(grouped(p,r)?delivery(p,r,true):'')+'</div>';
}

export function dishRow(p, d, l) {
  const c=d.channels[l.id], r={d,l,c}, attrs=idAttrs(r);
  if (!hasDish(d,c)) return '';
  const group=groupOf(p,r), preparation=preparationOf(p,r);
  const command=(action,glyph,label,short)=>'<button type="button" data-cook-action="'+action+'" title="'+e(label)+'" aria-label="'+e(label)+'"'+attrs+'>'+icon(glyph)+' '+e(short)+'</button>';
  return '<article class="cook-dish"'+attrs+'><div class="dish-grid"><div class="dish-head">'+figure(r)+'<div class="dish-title"><h3>'+e(c.name)+'</h3><small class="dish-assignment">'+e(eventName(d,c))+' &middot; '+e(assignment(p,r))+'</small></div></div>'+
    dishLive(p,d,l)+'<div class="dish-ops">'+(!group?badgeButton('edit','pencil-outline',p.t('Edit dish','Modifica pietanza'),attrs):'')+
    (!c.band && p.data.capabilities?.cross_device_cooks?command('position',c.outside_food?'thermometer-plus':'thermometer-minus',
      c.outside_food?p.t('Probe back in the food','Sonda reinserita'):p.t('Probe out of the food','Sonda sfilata'),
      c.outside_food?p.t('Back in food','Reinserita'):p.t('Out of food','Sfilata')):'')+
    (!preparation?badgeButton('extend','clock-plus-outline',p.t('Extend deadline','Prolunga scadenza'),attrs):'')+
    (!preparation && !c.band && !c.rest?command('rest','timer-outline',p.t('Removed from heat: start rest','Tolto dal calore: avvia riposo'),p.t('Off heat','Tolto dal calore')):'')+
    (c.armed && c.reached && !c.band?badgeButton('snooze','alarm-snooze',p.t('Snooze reminder','Rinvia promemoria'),attrs):'')+
    (c.snooze || c.rest || (c.armed && c.reached && !c.band)?badgeButton('dismiss','bell-off-outline',p.t('Cancel reminders','Annulla promemoria'),attrs):'')+
    (!preparation?badgeButton('finish-dish','check-circle-outline',c.band?p.t('Stop chamber recording','Termina monitoraggio camera'):p.t('Finish dish','Termina pietanza'),attrs,true):'')+'</div></div></article>';
}

function compareActive(p,active) {
  const t=p.t.bind(p), end=Math.floor(timestamp());
  const series=active.map(r=>{
    const {d,l,c}=r, start=Math.max(c.started ?? d.cook?.started ?? 0,end-3600);
    const samples=(d.recent || []).filter(s=>finite(s.at)&&s.at>=start&&s.at<=end);
    const track=(id,guides)=>({guides,rows:samples.map(s=>({at:s.at,value:recordedPoint(s.channels?.[l.id],id,s.at)}))});
    const oven=ovenSource(p,r),band=c.band || c.chamber_band,food=c.food_sensor || foods(p,r)[0]?.id;
    const core=!c.band && food?track(food,c.target>0?[
      {id:'target',label:t('Target','Obiettivo'),value:c.target},
      {id:'early',label:t('Early alert','Preavviso HA'),value:(c.armed || preparationOf(p,r)) && c.early_delta_c>0?c.target-c.early_delta_c:null}
    ]:[]):null;
    // A wired external probe represents the oven only when assigned that role.
    const chamber=oven && (c.band?c.band.source===oven:oven==='ambient' && !groupOf(p,r))?track(oven,band?.source===oven?[
      {id:'low',label:t('Oven minimum','Minimo forno'),value:band.low},
      {id:'high',label:t('Oven maximum','Massimo forno'),value:band.high}
    ]:[]):null;
    return {key:JSON.stringify([d.id,String(l.id)]),label:c.name+' · '+assignment(p,r),food:core,oven:chamber};
  });
  return comparison(series,p.compareMode,p.compareProbe,p.unit,p.language,t,end);
}

function overview(p) {
  const all=probes(p), active=all.filter(r=>hasDish(r.d,r.c)), free=all.filter(r=>!hasDish(r.d,r.c));
  const groups=liveGroups(p), standalone=active.filter(r=>!groupOf(p,r));
  const dishCount=standalone.length+groups.reduce((sum,g)=>sum+
    (g.dishes?Object.values(g.dishes).filter(d=>d.ended==null).length:membersOf(p,g).length),0);
  const pools=[true,false].map(online=>{
    const rows=free.filter(r=>available(p,r)===online);
    return '<div><b>'+ (online?p.t('Free and online','Libere e online'):p.t('Offline / no recent reading','Offline / senza lettura recente'))+' ('+rows.length+')</b><ul class="probe-pool">'+rows.map(r=>'<li'+idAttrs(r)+'>'+figure(r)+'<span><b>'+e(probeName(p,r))+'</b><small>'+e(r.d.alias)+'</small></span>'+groupedReadings(p,r)+'</li>').join('')+'</ul></div>';
  }).join('');
  const events=(p.data.devices||[]).filter(d=>d.cook && !groups.some(g=>g.members.some(m=>m.session===session(d)))).map(d=>{
    const dishes=active.filter(r=>r.d===d), names=[...new Set(dishes.map(r=>eventName(d,r.c)))];
    if (!names.length) names.push(d.cook.name);
    const attrs=' data-device="'+e(d.id)+'" data-session="'+e(session(d) ?? '')+'"';
    return '<div class="cohort"><div class="dish-ops"><b>'+e(d.alias)+'</b>'+names.map(name=>badgeButton('add','plus',p.t('Add dish','Aggiungi pietanza')+': '+name,attrs+' data-event="'+e(name)+'"',true)).join('')+badgeButton('finish','stop-circle-outline',p.t('Finish all on this thermometer','Termina tutte su questo termometro'),attrs,true)+'</div></div>';
  }).join('');
  return '<section class="cook-home"><div class="cook-heading"><h2>'+p.t('Active dishes','Pietanze in corso')+' <small>('+dishCount+')</small></h2><div class="row"><button class="primary" data-cook-action="new">'+icon('plus')+' '+p.t('New cook','Nuova cottura')+'</button>'+
    (p.data.capabilities?.cross_device_cooks?'<button data-group-action="start">'+icon('thermometer-probe')+' '+p.t('Multi-probe cook','Cottura multisonda')+'</button>':'')+'</div></div>'+
    groups.map(g=>renderGroup(p,g,membersOf(p,g))).join('')+
    (events?'<div class="cook-cohorts">'+events+'</div>':'')+
    (standalone.length?'<div class="cook-list" style="--dish-cols:'+Math.min(4,standalone.length<=2?standalone.length:Math.ceil(standalone.length/2))+'">'+standalone.map(r=>dishRow(p,r.d,r.l)).join('')+'</div>':!groups.length?'<p class="muted">'+p.t('No dishes cooking.','Nessuna pietanza in cottura.')+'</p>':'')+
    (standalone.length?'<section class="cook-compare">'+compareActive(p,standalone)+'</section>':'')+
    (free.length?'<section class="probe-availability"><h3>'+p.t('Unassigned probes','Sonde non assegnate')+'</h3>'+pools+'</section>':'')+'</section>';
}

const absolute = (n,u) => finite(n) ? String(round(displayTemperature(n,u))) : '';
const delta = (n,u) => finite(n) ? String(round(displayTemperatureDelta(n,u))) : '';
const exact = (n,u,convert=displayTemperature) => finite(n)?String(convert(n,u)):'';
function recipeFields(p, seed, unit) {
  const b=seed.band, isBand=!!b || (!!seed.profile && !['food','target','core'].includes(seed.profile) && !(seed.target>0));
  return {dish:seed.dish_name || seed.name || '', target:seed.target>0?absolute(seed.target,unit):'', role:isBand?'band':'core',
    source:b?b.source ?? '':'ambient', originalBand:b, low:exact(b?.low,unit), high:exact(b?.high,unit), delay:b?.delay ?? 2,
    margin:b && b.margin!==autoMargin(b.low,b.high)?exact(b.margin,unit,displayTemperatureDelta):''};
}
function assignSensors(p,d,r,existing=false) {
  const first=foods(p,r)[0]?.id, cfg=existing && grouped(p,r)?r.c:{};
  d.food_sensor=d.initialFood=cfg.food_sensor || (!existing && policiesOn(p,r)?'first_to_target':first);
  d.foodLimits=ratedRange(r,d.food_sensor || 'temperature');
  d.initialChamber=cfg.chamber_band || null;
  loadChamber(d,d.initialChamber);
}
function loadChamber(d,b) {
  d.loadedChamber=b;d.chamberDirty=false;d.chamber_enabled=!!b;d.chamber_mode=b?.mode==='target'?'target':'range';
  d.chamber_target=exact(b?.target,d.unit);d.chamber_tolerance=exact(b?.tolerance,d.unit,displayTemperatureDelta);
  d.chamber_low=exact(b?.low,d.unit);d.chamber_high=exact(b?.high,d.unit);
  d.chamber_delay=b?.delay ?? 2;
  d.chamber_margin=b && b.margin!==autoMargin(b.low,b.high)?exact(b.margin,d.unit,displayTemperatureDelta):'';
}
function restoreHistorySensors(p,d,r) {
  const seed=d.historyRecipe, original=r && sameProbe(r,seed);
  d.historyFoodMissing=false;d.historyChamberMissing=false;d.skipHistoryChamber=false;
  const id=seed.food_sensor;
  if(original && ((policiesOn(p,r) && foodPolicies.includes(id)) || (foods(p,r).some(s=>s.id===id) && reading(p,r,id).fresh)))d.food_sensor=id;
  else {d.food_sensor='';d.historyFoodMissing=true;}
  if(d.role==='core' && seed.chamber_band!=null) {
    const b=archivedChamber(seed.chamber_band), limits=ratedRange(r,'ambient');
    if(b && original && !d.historyFoodMissing && grouped(p,r) && hasAmbient(p,r) && reading(p,r,'ambient').fresh &&
       (!limits || [b.low,b.high].every(n=>n===null || inside(n,...limits))))loadChamber(d,b);
    else d.historyChamberMissing=true;
  }
}

function makeDraft(p, seed={}, mode='new', r=null) {
  const unit=p.unit, c=r?.c || {}, rule=c.stall || {};
  const initialEarly=mode==='edit' ? c.early_delta_c ?? 0 : 0;
  const historyReuse=mode==='new' && (seed.fromHistory===true || (!seed.preset_id && (seed.food_sensor!=null || seed.chamber_band!=null)));
  const d={mode, unit, step:1, preset:seed.preset_id || '', event:seed.cook_name || seed.event_name || seed.name || '',
    ...recipeFields(p,seed,unit), device_id:seed.device_id || '', channel:String(seed.channel ?? ''), hours:seed.hours ?? 24,
    armed:historyReuse?false:seed.armed ?? true, stall:rule.enabled ?? state(p,'input_boolean.bbq_stall_alerts')==='on', minutes:rule.minutes ?? 45,
    rate:delta(rule.rate ?? 1,unit), min_temp:absolute(rule.min_temp ?? 40,unit), rest_auto:c.rest_auto === true, rest_minutes:c.rest_minutes ?? '',
    expected:r ? token(r) : null, initialEarly, early_delta_c:initialEarly, prealarm:null, linked:false, error:''};
  const builtin=(p.data.presets||[]).find(x=>x.builtin && x.id===d.preset && !x.deleted);
  // A preset describes the cook. A saved dish also records which hardware was used.
  d.savedOvenSource=seed.band && (historyReuse || mode==='edit' || !seed.preset_id)?{value:d.source}:null;
  setEarlyLead(d,mode==='edit'?initialEarly:customEarly(p)?builtin?.early_delta_c || 0:0);
  if(mode==='add') {d.lockDevice=seed.device_id; d.expectedSession=session(p.data.devices.find(x=>x.id===d.lockDevice));}
  if(mode==='edit') d.step=2;
  const free=probes(p).filter(x=>!hasDish(x.d,x.c) && (!d.lockDevice || x.d.id===d.lockDevice));
  // A reused assignment is a preference, not permission to move a dish to another probe.
  const best=free.find(x=>assignable(p,x,d.role) && (historyReuse?sameProbe(x,d):
    (!d.device_id || d.device_id===x.d.id) && (!d.channel || d.channel===String(x.l.id))));
  if (!r && !best) d.channel='';
  if (!r && best) {d.device_id=best.d.id;d.channel=String(best.l.id);}
  if (!r && d.role==='band' && !historyReuse && (seed.preset_id || !seed.band))d.source=ovenSource(p,best) || '';
  assignSensors(p,d,r || best,mode==='edit');
  if(historyReuse) {
    d.historyRecipe={device_id:seed.device_id,channel:seed.channel,food_sensor:seed.food_sensor,chamber_band:seed.chamber_band,band:seed.band};
    restoreHistorySensors(p,d,best);
  }
  return d;
}

export function openCookingDraft(p, seed={}) {
  if (p.config?.history || p.config?.presets || p.config?.device || p.config?.test) {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(p.config?.history?{...seed,fromHistory:true,armed:false}:seed));
      const path=location.pathname.replace(/\/[^/]+\/?$/, '/cook');
      history.pushState(null,'',path); window.dispatchEvent(new Event('location-changed'));
    } catch (err) {p.error=err.message; p.render(true);}
    return;
  }
  p.cookingDraft=makeDraft(p,seed); p.render(true);
}

export function renderCooking(p) {
  if(p.groupDraft)return renderGroupForm(p,p.groupDraft);
  if (p.data.devices?.length || p.data.capabilities || p.data.history?.length) {
    let seed;
    try {
      const raw=sessionStorage.getItem(draftKey);
      if (raw!==null) {
        try {seed=JSON.parse(raw);} catch {sessionStorage.removeItem(draftKey);}
        if(p.data.devices?.length || seed?.fromHistory)sessionStorage.removeItem(draftKey);
        else seed=null;
      }
    } catch { /* Storage is optional for the main cooking flow. */ }
    if (seed && typeof seed==='object' && !Array.isArray(seed)) p.cookingDraft=makeDraft(p,seed);
  }
  return p.cookingDraft ? renderForm(p,p.cookingDraft) : overview(p);
}
const field = (label,control) => '<label class="field">'+e(label)+control+'</label>';

function renderGroup(p,g,rows) {
  const t=p.t.bind(p), phase=g.phases.at(-1), btn=(key,label,glyph)=>'<button data-group="'+e(g.id)+
    '" data-group-action="'+key+'">'+icon(glyph)+' '+e(label)+'</button>';
  const tasks=Object.entries(g.tasks).map(([kind,task])=>{
    const name=kind==='check'?task.message:t('Stop recording','Termina rilevazioni');
    return '<div class="row"><small>'+e(date(p,task.at)+' · '+name)+'</small>'+
      '<button data-group="'+e(g.id)+'" data-group-action="cancel-'+kind+'" title="'+e(t('Cancel timer','Annulla timer'))+
      '" aria-label="'+e(t('Cancel timer','Annulla timer'))+'">'+icon('close')+'</button></div>';
  }).join('');
  const chamber=g.members.find(m=>m.role==='chamber' && m.stale_since!=null && rows.some(r=>sameProbe(r,m)));
  const oven=g.dishes?rows.find(r=>r.c.band && g.members.some(m=>m.role==='chamber' && sameProbe(r,m))):null;
  const chamberStatus=oven?reading(p,oven,oven.c.band.source):null;
  const cards=list=>'<div class="cook-list" style="--dish-cols:'+Math.max(1,Math.min(4,list.length<=2?list.length:Math.ceil(list.length/2)))+'">'+
    list.map(r=>dishRow(p,r.d,r.l)).join('')+'</div>';
  const preparations=g.dishes?Object.entries(g.dishes).map(([id,dish])=>{
    if(dish.ended!=null)return '<div class="row"><strong>'+e(dish.name)+'</strong><small>'+
      e(t('Finished','Terminata')+' · '+date(p,dish.ended))+'</small></div>';
    const assigned=rows.filter(r=>preparationOf(p,r)===id), rule=phase.dishes?.[id];
    const status=dish.status==='waiting'?t('Check readings','Letture da verificare'):
      dish.status==='reached'?t('Target detected on all assigned probes','Obiettivo rilevato su tutte le sonde'):
      dish.status==='confirming'?t('Confirming target','Verifica obiettivo'):t('Monitoring','Monitoraggio');
    return '<section class="cook-preparation" data-preparation-card="'+e(id)+'"><div class="cook-heading"><div><h3>'+e(dish.name)+'</h3>'+
      '<small role="status">'+e(status+' · '+dish.fresh_count+'/'+dish.probe_count+' '+t('current probes','sonde aggiornate'))+'</small></div>'+
      '<div class="row">'+(finite(dish.minimum)?'<span>'+e(t('Lowest','Minima')+' '+p.temp(dish.minimum))+'</span>':'')+
      (rule?'<span>'+e(t('Target','Obiettivo')+' '+p.temp(rule.target))+'</span>':'')+
      '<button data-group="'+e(g.id)+'" data-group-action="finish-preparation" data-preparation="'+e(id)+'">'+
      icon('check-circle-outline')+' '+e(t('Finish dish','Termina pietanza'))+'</button></div></div>'+cards(assigned)+'</section>';
  }).join('')+cards(rows.filter(r=>!preparationOf(p,r))):cards(rows);
  return '<section class="cook-cohort" data-cook-group="'+e(g.id)+'"><div class="cook-heading"><div><h2>'+e(g.name)+
    '</h2><small>'+e(phase.name+' · '+elapsed(g.started))+'</small></div><div class="row">'+
    btn('phase',t('Change phase','Cambia fase'),'swap-horizontal')+btn('check',t('Reminder','Promemoria'),'bell-plus-outline')+
    btn('finish-timer',t('Stop in…','Termina tra…'),'timer-outline')+
    btn('finish',t('Finish cook','Termina cottura'),'stop-circle-outline')+'</div></div>'+
    (oven?'<p class="row"><strong>'+e(t('Shared chamber','Camera condivisa'))+'</strong><span>'+
      e((chamberStatus.fresh?p.temp(chamberStatus.value):readingStatus(p,chamberStatus))+' · '+range(p,oven.c.band))+'</span></p>':'')+
    (chamber?'<p role="status" class="dish-condition">'+icon('alert-circle-outline')+' '+e(t('Chamber probe offline','Sonda camera non aggiornata'))+'</p>':'')+
    tasks+preparations+
    '<section class="cook-compare" data-group-compare="'+e(g.id)+'">'+compareActive(p,rows)+'</section></section>';
}

function preparationIds(d) {
  if(!d.aggregate)return [];
  return d.mode==='start'?Array.from({length:Number(d.values.dish_count)||1},(_,i)=>String(i+1)):
    Object.keys(d.group.dishes).filter(id=>d.group.dishes[id].ended==null);
}

function renderGroupForm(p,d) {
  const t=p.t.bind(p), v=d.values;
  const title={start:t('New multi-probe cook','Nuova cottura multisonda'),phase:t('Change cook phase','Cambia fase della cottura'),
    check:t('Cook reminder','Promemoria di cottura'),'finish-timer':t('Stop recording in…','Termina rilevazioni tra…')}[d.mode];
  const make=(key,label,type='text',attrs='')=>field(label,'<input name="'+key+'" type="'+type+'" '+attrs+' value="'+e(v[key])+'">');
  const num=(key,label,attrs='')=>make(key,label,'number','step="any" '+attrs);
  const select=(key,label,choices)=>field(label,'<select name="'+key+'">'+choices.map(([value,name])=>'<option value="'+e(value)+'" '+
    (v[key]===value?'selected':'')+'>'+e(name)+'</option>').join('')+'</select>');
  const timer=['check','finish-timer'].includes(d.mode);
  let html='';
  if(timer) {
    html=num('minutes',t('Minutes from now','Minuti da adesso'),'required min="1" max="1440"')+
      (d.mode==='check'?make('message',t('Reminder text','Testo del promemoria'),'text','required maxlength="160"'):'');
  } else {
    const ids=preparationIds(d);
    const dishLabel=id=>v['dish_name'+id] || d.group?.dishes?.[id]?.name || t('Dish','Pietanza')+' '+id;
    const configureDishes=d.aggregate && d.mode==='start'?'<fieldset><legend>'+t('Dishes','Pietanze')+'</legend>'+
      select('dish_count',t('Number of dishes','Numero di pietanze'),['1','2','3','4','5','6','7','8'].map(n=>[n,n]))+
      ids.map(id=>make('dish_name'+id,t('Dish','Pietanza')+' '+id,'text','required maxlength="100"')).join('')+'</fieldset>':'';
    if(d.mode==='start') html=make('name',t('Cook name','Nome della cottura'),'text','required maxlength="100"')+
      configureDishes+'<fieldset><legend>'+t('Probe assignments','Assegnazione sonde')+'</legend>'+
      d.rows.map((r,i)=>{
        const role=v['role'+i]||'', sources=foods(p,r).filter(s=>reading(p,r,s.id).fresh);
        const choices=[['',t('Unassigned','Non assegnata')]];
        if(sources.length) choices.push(...(d.aggregate?ids.map(id=>['dish:'+id,dishLabel(id)]):
          [['reference',t('Food reference (alerts)','Riferimento carne (avvisi)')],['food',t('Additional food reading','Altra lettura carne')]]));
        if(ovenReady(p,r))choices.push(['chamber',t('Cooking chamber','Camera di cottura')]);
        const points=sources.map(s=>[s.id,pointName(p,s.id)]);
        if(policiesOn(p,r))for(const id of foodPolicies)if(reading(p,r,id).fresh)points.push([id,policyText(p,id)]);
        return '<div class="group-probe-row"><strong>'+e(assignment(p,r))+'</strong>'+select('role'+i,t('Role','Ruolo'),choices)+
          (role?make('label'+i,t('Probe label (optional)','Nome sonda (facoltativo)'),'text','maxlength="100"'):'')+
          ((['food','reference'].includes(role) || role.startsWith('dish:')) && points.length?select('source'+i,t('Food reading','Lettura della pietanza'),points):'')+'</div>';
      }).join('')+'</fieldset>';
    const camera=d.mode==='phase'?d.camera:d.rows.some((_,i)=>v['role'+i]==='chamber');
    const unit=' (\u00b0'+d.unit+')';
    const alertFields=id=>'<div class="row">'+
      num('target'+id,t('Food target','Obiettivo al cuore')+unit,'required')+num('early'+id,t('Early alert at','Preavviso a')+unit)+'</div>'+
      (id?'<label><input type="checkbox" name="probe_alerts'+e(id)+'" '+((v['probe_alerts'+id]??d.mode==='start')?'checked':'')+
        '>'+t('Also alert for individual probes','Avvisa anche per le singole sonde')+'</label>':'')+
      '<details><summary>'+t('Alert text','Testo degli avvisi')+'</summary>'+
      make('early_message'+id,t('At early alert','Al preavviso'),'text','maxlength="160"')+
      make('target_message'+id,t('At target','All’obiettivo'),'text','maxlength="160"')+'</details>';
    html+='<fieldset><legend>'+t('Phase and alerts','Fase e avvisi')+'</legend>'+
      make('phase',t('Phase name','Nome fase'),'text','required maxlength="100"')+(d.aggregate?'':alertFields(''))+'</fieldset>'+
      ids.map(id=>'<fieldset><legend data-dish-label="'+e(id)+'">'+e(dishLabel(id))+'</legend>'+alertFields(id)+'</fieldset>').join('');
    if(camera)html+='<fieldset><legend>'+t('Cooking chamber','Camera di cottura')+'</legend>'+
      select('band_mode',t('Chamber limits','Limiti camera'),[['target',t('Target ± tolerance','Obiettivo ± tolleranza')],['range',t('Min / max','Min / max')]])+
      '<div class="row">'+(v.band_mode==='range'?
        num('low',t('Minimum','Minimo')+unit,'required')+num('high',t('Maximum','Massimo')+unit,'required'):
        num('oven',t('Target','Obiettivo')+unit,'required')+num('tolerance',t('Tolerance ±','Tolleranza ±')+unit,'required min="0.1"'))+'</div>'+
      '<div class="row">'+num('delay',t('Alert delay (min)','Ritardo avviso (min)'),'required min="0" max="60"')+
      num('margin',t('Re-entry margin','Margine di rientro')+unit,'required min="0.1" max="'+displayTemperatureDelta(10,d.unit)+'"')+'</div></fieldset>';
  }
  return '<form class="cook-form group-form" data-group-form><h2>'+e(title)+'</h2>'+html+
    (d.error?'<p class="error" role="alert">'+e(d.error)+'</p>':'')+
    '<div class="row"><button type="button" data-group-action="close">'+t('Cancel','Annulla')+
    '</button><button type="submit" class="primary" '+(p.groupPending?'disabled':'')+'>'+t('Save','Salva')+'</button></div></form>';
}

async function saveGroup(p,action,payload) {
  if(p.groupPending)return;
  p.groupPending=true;p.error='';
  if(p.groupDraft)p.groupDraft.error='';
  p.render(true);
  try {p.data=await p.call(action,payload);p.groupDraft=null;}
  catch(err){if(p.groupDraft)p.groupDraft.error=err.message||String(err);else p.error=err.message||String(err);}
  finally{p.groupPending=false;p.render(true);}
}

function bindGroup(p,root,all) {
  const t=p.t.bind(p), existing=g=>({group_id:g.id,expected_revision:g.revision});
  root.querySelectorAll('[data-group-action]').forEach(button=>button.onclick=()=>{
    if(p.groupPending)return;
    const {groupAction:mode,group:id}=button.dataset, g=liveGroups(p).find(x=>x.id===id);
    if(mode==='close'){p.groupDraft=null;p.render(true);return;}
    if(mode!=='start' && !g)return;
    if(mode==='finish'){
      if(confirm(t('Finish this cook and archive its readings?','Terminare questa cottura e archiviare le rilevazioni?')))
        saveGroup(p,'group_finish',existing(g));
      return;
    }
    if(mode==='finish-preparation'){
      const dishId=button.dataset.preparation, dish=g.dishes?.[dishId];
      if(dish?.ended==null && dish && confirm(t('Finish only this dish?','Terminare solo questa pietanza?')+' '+dish.name))
        saveGroup(p,'group_finish_dish',{...existing(g),dish_id:dishId});
      return;
    }
    if(mode.startsWith('cancel-')){
      saveGroup(p,'group_timer',{...existing(g),kind:mode.slice(7),minutes:null});return;
    }
    const unit=p.unit, phase=g?.phases.at(-1), band=phase?.band;
    const aggregate=mode==='start'?p.data.capabilities?.grouped_dishes===true:!!g?.dishes;
    const values={
      dish_count:'1',
      phase:phase?'':t('Cooking','Cottura'),target:absolute(phase?.target,unit),
      early:phase?.early_delta_c?absolute(phase.target-phase.early_delta_c,unit):'',
      early_message:phase?.early_message,target_message:phase?.target_message,
      band_mode:band && band.mode!=='target'?'range':'target',low:absolute(band?.low??110,unit),high:absolute(band?.high??130,unit),
      oven:absolute(band?.target??120,unit),tolerance:delta(band?.tolerance??10,unit),delay:band?.delay??5,
      margin:delta(band?.margin??2,unit),minutes:mode==='finish-timer'?20:undefined};
    for(const [id,rule] of Object.entries(phase?.dishes||{})){
      values['target'+id]=absolute(rule.target,unit);
      values['early'+id]=rule.early_delta_c?absolute(rule.target-rule.early_delta_c,unit):'';
      values['probe_alerts'+id]=!!rule.probe_alerts;
      for(const field of ['early_message','target_message'])values[field+id]=rule[field];
    }
    const camera=!!g && membersOf(p,g).some(r=>g.members.some(m=>m.role==='chamber' && sameProbe(r,m)));
    p.groupDraft={mode,unit,group:g,aggregate,camera,expected:g&&existing(g),values,
      rows:mode==='start'?all.filter(r=>!session(r.d) && !r.c.armed && (assignable(p,r,'core') || ovenReady(p,r))):[]};
    p.render(true);
  });
  const form=root.querySelector('[data-group-form]');
  if(!form)return;
  const d=p.groupDraft, read=()=>{
    d.values={...d.values,...Object.fromEntries(new FormData(form))};
    form.querySelectorAll('input[name^=probe_alerts]').forEach(el=>{d.values[el.name]=el.checked;});
  };
  form.oninput=event=>{
    read();
    const match=/^dish_name([1-8])$/.exec(event.target.name);
    if(match){
      const label=event.target.value.trim()||t('Dish','Pietanza')+' '+match[1];
      form.querySelectorAll('option[value="dish:'+match[1]+'"],[data-dish-label="'+match[1]+'"]').forEach(el=>{el.textContent=label;});
    }
  };
  form.onchange=event=>{
    read();
    if(event.target.name==='dish_count'){
      const allowed=new Set(preparationIds(d).map(id=>'dish:'+id));
      d.rows.forEach((_,i)=>{if(d.values['role'+i]?.startsWith('dish:')&&!allowed.has(d.values['role'+i]))d.values['role'+i]='';});
    }
    if(event.target.name.startsWith('role') || ['band_mode','dish_count'].includes(event.target.name))p.render(true);
  };
  form.onsubmit=event=>{
    event.preventDefault();read();
    const v=d.values;
    if(d.mode==='check' || d.mode==='finish-timer')return saveGroup(p,'group_timer',
      {...d.expected,kind:d.mode==='check'?'check':'finish',minutes:Number(v.minutes),message:v.message});
    const phase={name:v.phase}, ids=preparationIds(d);
    const thresholds=id=>{
      const target=round(celsiusTemperature(Number(v['target'+id]),d.unit)), early=v['early'+id];
      const lead=!early?0:round(target-celsiusTemperature(Number(early),d.unit));
      if(!finite(lead) || lead<0 || (early && lead===0))throw new Error(t('The early alert must be below the target.','Il preavviso deve essere sotto l’obiettivo.'));
      return {target,early_delta_c:lead,early_message:v['early_message'+id],target_message:v['target_message'+id],
        ...(id?{probe_alerts:!!v['probe_alerts'+id]}:{})};
    };
    try{
      if(d.aggregate)phase.dishes=Object.fromEntries(ids.map(id=>[id,thresholds(id)]));
      else Object.assign(phase,thresholds(''));
    }catch(error){d.error=error.message;p.render(true);return;}
    if((d.mode==='phase' && d.camera) || d.rows.some((_,i)=>v['role'+i]==='chamber')){
      const target=round(celsiusTemperature(Number(v.oven),d.unit)),tolerance=round(celsiusTemperatureDelta(Number(v.tolerance),d.unit));
      phase.band={...(v.band_mode==='range'?{
        low:round(celsiusTemperature(Number(v.low),d.unit)),high:round(celsiusTemperature(Number(v.high),d.unit))
      }:{mode:'target',target,tolerance,low:round(target-tolerance),high:round(target+tolerance)}),
        delay:Number(v.delay),margin:round(celsiusTemperatureDelta(Number(v.margin),d.unit))};
    }
    if(d.mode==='phase')return saveGroup(p,'group_phase',{...d.expected,phase});
    const members=d.rows.flatMap((r,i)=>{
      const role=v['role'+i];if(!role)return [];
      const name=v['label'+i]?.trim() || (role==='chamber'?t('Chamber','Camera'):probeName(p,r));
      return [{...token(r),name,role:role.startsWith('dish:')?'food':role,
        ...(role.startsWith('dish:')?{dish_id:role.slice(5)}:{}),
        ...(role!=='chamber'&&v['source'+i]?{food_sensor:v['source'+i]}:{})}];
    });
    const dishes=d.aggregate?Object.fromEntries(ids.map(id=>[id,v['dish_name'+id]])):undefined;
    return saveGroup(p,'group_start',{name:v.name,phase,members,...(d.aggregate?{dishes}:{})});
  };
}

function input(d,key,type='text',attrs='') {
  return '<input data-draft="'+key+'" type="'+type+'" value="'+e(d[key])+'" '+attrs+'>';
}
function toggle(d,key,label) {return '<label><input type="checkbox" data-draft="'+key+'" '+(d[key]?'checked':'')+'>'+e(label)+'</label>';}
function select(key, options) {return '<select data-draft="'+key+'">'+options+'</select>';}
function restDefault(p) {
  const raw=state(p,'input_number.bbq_rest_minutes'), v=Number(raw);
  return raw!=null && raw!=='' && finite(v) ? v : 5;
}
function recipients(p) {
  const usable=v=>v && !['unknown','unavailable','persistent_notification'].includes(v);
  const mobile=[state(p,'input_text.bbq_notify_service'),state(p,'input_select.bbq_notify_target')].find(v=>v && !['unknown','unavailable'].includes(v));
  const names=['Home Assistant'];
  if(usable(mobile)) names.push(mobile);
  if(state(p,'input_boolean.bbq_tts_alerts')==='on') {
    const speaker=state(p,'input_select.bbq_tts_speaker'); names.push(p._hass?.states?.[speaker]?.attributes?.friendly_name || speaker || p.t('Voice','Voce'));
  }
  if(state(p,'input_boolean.bbq_tv_alerts')==='on') {
    const tv=state(p,'input_text.bbq_tv_entity'); names.push(p._hass?.states?.[tv]?.attributes?.friendly_name || tv || 'TV');
  }
  return names.join(' / ');
}
const earlySteps=[0,10,20,30,40];
const haEarly=p=>p.data.capabilities?.ha_early_alert===true;
const customEarly=p=>haEarly(p) && p.data.capabilities?.ha_early_alert_custom===true;
const physicalRaw=n=>earlySteps.includes(n)?n*1.8:null;
const one=n=>Math.round(n*10)/10;
function setEarlyLead(d,lead){
  d.early_delta_c=lead; d.early_enabled=lead>0;
  d.early_temp=d.early_enabled && d.target!==''?String(one(Number(d.target)-displayTemperatureDelta(lead,d.unit))):'';
}
function earlyLimits(d){
  const target=d.target===''?NaN:Number(d.target);
  const min=Math.max(target-displayTemperatureDelta(40,d.unit),d.foodLimits?displayTemperature(d.foodLimits[0],d.unit):-Infinity);
  return {min:Math.ceil(min*10-1e-8)/10,max:(Math.ceil(target*10-1e-8)-1)/10};
}
function readEarlyLead(d){
  if(!d.early_enabled)return 0;
  const {min,max}=earlyLimits(d), n=d.early_temp===''?NaN:Number(d.early_temp);
  if(!inside(n,min,max) || one(n)!==n)return null;
  return Number(celsiusTemperatureDelta(Number(d.target)-n,d.unit).toFixed(6));
}
function earlyPreview(p,d){
  if(!finite(d.early_delta_c))return p.t('Choose a temperature below the food target.','Scegli una temperatura inferiore all’obiettivo al cuore.');
  return p.t('Alert at','Avviso a')+' '+formatTemperature(celsiusTemperature(Number(d.early_temp),d.unit),d.unit)+' · '+
    one(displayTemperatureDelta(d.early_delta_c,d.unit))+' °'+d.unit+' '+p.t('before the target','prima dell’obiettivo');
}
function customEarlyField(p,d){
  const t=p.t.bind(p), label=t('Alert me at','Avvisami a')+' (°'+d.unit+')', {min,max}=earlyLimits(d);
  return toggle(d,'early_enabled',t('Warn me before the food target','Avvisami prima dell’obiettivo al cuore'))+
    (!d.early_enabled?'':'<div class="early-field"><label for="early-temperature">'+e(label)+'</label><div class="early-controls">'+
    '<input id="early-temperature" data-draft="early_temp" type="number" step="0.1" value="'+e(d.early_temp)+'"'+(finite(min)?' min="'+min+'" max="'+max+'"':'')+'>'+
    '<input data-early-slider type="range" aria-label="'+e(label)+'" step="0.1" min="'+(finite(min)?min:0)+'" max="'+(finite(max)?max:1)+'" value="'+e(d.early_temp)+'"'+(finite(min)?'':' disabled')+'></div>'+
    '<output data-early-preview for="early-temperature">'+e(earlyPreview(p,d))+'</output></div>');
}
const earlyLabel=p=>p.t('HA early alert (below HA target)','Preavviso HA (sotto l’obiettivo HA)');
const physicalLabel=p=>p.t('Thermometer prealarm (below physical target)','Preavviso del termometro (sotto l’obiettivo fisico)');
const unchanged=p=>p.t('Do not change','Non modificare');
const staleAlarm=p=>p.t('The probe or prealarm changed. Choose the setting again.','La sonda o il preavviso sono cambiati. Seleziona di nuovo l’impostazione.');
const earlyLabelFor=(p,d,n)=>n===0?p.t('Disabled','Disattivato'):delta(n,d.unit)+' °'+d.unit;
const controlFor=(p,d,r)=>d.role==='core' && r?.d.model==='int14_bw' ? prealarmControl(p._hass,r.d,r.l) : null;
const matchesControl=(control,choice)=>control && finite(control.raw) && control.entity===choice.entity && control.raw===choice.observed;
function validChoice(p,d,r) {
  const choice=d.prealarm;
  return (!d.linked || (haEarly(p) && d.armed && choice?.raw===physicalRaw(d.early_delta_c))) &&
    (!choice || (sameToken(r,choice) && prealarmReady(p._hass,r.d) && matchesControl(controlFor(p,d,r),choice) &&
      prealarmChoices(p.t.bind(p),d.unit).some(([raw])=>raw===choice.raw)));
}
function physicalFields(p,d,r) {
  const control=controlFor(p,d,r), t=p.t.bind(p);
  if(!control && !d.prealarm) return '';
  const ready=finite(control?.raw) && prealarmReady(p._hass,r.d), choices=prealarmChoices(t,d.unit);
  const canLink=ready && haEarly(p) && d.armed, linkable=canLink && physicalRaw(d.early_delta_c)!==null;
  const selected=d.prealarm?.raw;
  return '<fieldset><legend>'+t('Thermometer prealarm','Preavviso del termometro')+'</legend>'+
    ((linkable || d.linked)?toggle(d,'linked',t('Use the same lead for both','Usa lo stesso anticipo per entrambi')):'')+
    (canLink && !linkable?'<small>'+t('HA only at this lead. The base supports','Solo HA con questo anticipo. La base accetta')+' '+earlySteps.slice(1).map(n=>delta(n,d.unit)).join(', ')+' °'+d.unit+'.</small>':'')+
    (d.linked?'<p>'+t('Home Assistant uses the food target set here. The thermometer uses its own target, which stays unchanged. With different targets, the alerts occur at different temperatures.',
      'Home Assistant calcola l’anticipo rispetto all’obiettivo della pietanza impostato qui. Il termometro usa il proprio obiettivo, che non cambia. Se gli obiettivi sono diversi, i due avvisi scattano a temperature diverse.')+'</p>':
      field(t('Lead below the thermometer target','Anticipo rispetto all’obiettivo del termometro'),'<select data-draft="prealarm"'+(!ready && !d.prealarm?' disabled':'')+'>'+option('',unchanged(p),selected==null)+
        choices.map(([raw,label])=>option(raw,label,selected===raw,!ready)).join('')+'</select>'))+
    (!ready?'<small>'+t('Thermometer prealarm unavailable','Preavviso del termometro non disponibile')+'</small>':'')+'</fieldset>';
}
export function alarmFields(p,d,r) {
  const u=d.unit, t=p.t.bind(p);
  const num=(key,attrs)=>input(d,key,'number',attrs);
  return '<fieldset><legend>'+t('Home Assistant alerts','Avvisi Home Assistant')+'</legend>'+
    toggle(d,'armed',t('Enable alerts','Attiva avvisi'))+
    (d.armed?'<small>'+e(recipients(p))+'</small>':'')+
    (d.armed && d.role==='core'?(customEarly(p)?customEarlyField(p,d):haEarly(p)?field(earlyLabel(p),select('early_delta_c',
      earlySteps.map(n=>option(n,earlyLabelFor(p,d,n),d.early_delta_c===n)).join(''))):
      '<p class="muted" role="status">'+t('HA early alert','Preavviso HA')+': '+t('Available after Home Assistant restarts','Disponibile dopo il riavvio di Home Assistant')+'</p>'):'')+
    (d.armed && d.role==='core'?'<div class="row">'+toggle(d,'stall',t('Notify me if the temperature barely changes','Avvisami se la temperatura resta quasi ferma'))+'</div>'+
    (d.stall?field(t('Observation (min)','Durata verifica (min)'),num('minutes','min="5" max="180"'))+
      '<details data-section="stall-advanced" '+(d.advanced?'open':'')+'><summary>'+t('Advanced stall settings','Stallo: opzioni avanzate')+'</summary><div class="cook-fields">'+
      field(t('Maximum variation','Variazione massima')+' (\u00b0'+u+'/h)',num('rate','step="any" min="'+delta(.1,u)+'" max="'+delta(10,u)+'"'))+
      field(t('Minimum temperature','Temperatura minima')+' (\u00b0'+u+')',num('min_temp','step="any" min="'+absolute(0,u)+'" max="'+absolute(150,u)+'"'))+'</div></details>':''):'')+
    '</fieldset>'+(d.role==='core'?'<fieldset><legend>'+t('Rest','Riposo')+'</legend>'+
    field(t('Rest duration (min)','Durata riposo (min)'),num('rest_minutes','min="0" max="1440" placeholder="'+t('Default','Predefinita')+': '+restDefault(p)+'"'))+
    (d.armed && d.role==='core'?toggle(d,'rest_auto',t('Start rest automatically at target','Avvia il riposo automaticamente al raggiungimento dell’obiettivo')):'')+'</fieldset>':'');
}

function settingsOf(d) {
  const number=v=>v==='' || v==null ? NaN : Number(v);
  const abs=v=>round(celsiusTemperature(number(v),d.unit)), diff=v=>round(celsiusTemperatureDelta(number(v),d.unit));
  let band=null;
  if(d.role==='band'){
    const saved=d.originalBand;
    const limit=key=>finite(saved?.[key]) && d[key]===exact(saved[key],d.unit)?saved[key]:celsiusTemperature(number(d[key]),d.unit);
    const low=d.low===''?null:limit('low'), high=limit('high');
    const margin=d.margin===''?autoMargin(low,high):finite(saved?.margin) && d.margin===exact(saved.margin,d.unit,displayTemperatureDelta)?
      saved.margin:celsiusTemperatureDelta(number(d.margin),d.unit);
    band={source:d.source,low,high,margin,delay:number(d.delay)};
    if(saved?.mode==='target' && saved.low===low && saved.high===high)Object.assign(band,{mode:'target',target:saved.target,tolerance:saved.tolerance});
  }
  const settings={name:d.dish.trim(),target:band||d.target===''?0:abs(d.target),armed:d.armed,band,rest_auto:d.role==='core' && d.armed && d.rest_auto,rest_minutes:d.rest_minutes===''?null:number(d.rest_minutes),
    stall:{enabled:d.armed && !band && d.stall}};
  if(settings.stall.enabled) Object.assign(settings.stall,{minutes:number(d.minutes),rate:diff(d.rate),min_temp:abs(d.min_temp)});
  return settings;
}
const inside=(v,lo,hi)=>finite(v) && v>=lo && v<=hi;
const autoMargin=(low,high)=>finite(low) && high>low?Math.min(1,(high-low)/4):1;
function chamberRule(d) {
  if(d.role!=='core' || !d.chamber_enabled)return null;
  if(d.loadedChamber && !d.chamberDirty)return d.loadedChamber;
  const number=v=>v==='' || v==null?NaN:Number(v);
  const temp=v=>celsiusTemperature(number(v),d.unit), diff=v=>celsiusTemperatureDelta(number(v),d.unit);
  const center=temp(d.chamber_target), tolerance=diff(d.chamber_tolerance);
  const low=d.chamber_mode==='target'?center-tolerance:temp(d.chamber_low);
  const high=d.chamber_mode==='target'?center+tolerance:temp(d.chamber_high);
  return {source:'ambient',...(d.chamber_mode==='target'?{mode:'target',target:center,tolerance}:{}),low,high,
    delay:number(d.chamber_delay),margin:d.chamber_margin===''?autoMargin(low,high):diff(d.chamber_margin)};
}
const bandKeys=['source','low','high','delay','margin','mode','target','tolerance'];
function archivedChamber(rule) {
  if(rule?.source!=='ambient')return null;
  const b={low:null,delay:2,margin:autoMargin(rule.low,rule.high),
    ...Object.fromEntries(bandKeys.filter(key=>rule[key]!==undefined).map(key=>[key,rule[key]]))};
  if(!inside(b.high,-50,350) || !inside(b.delay,0,60) ||
    !inside(b.margin,0,10) || b.margin<=0 || (b.low!==null && (!inside(b.low,-50,350) || b.high-b.low<=2*b.margin)))return null;
  if(b.mode===undefined)return b.target===undefined && b.tolerance===undefined?b:null;
  return b.mode==='target' && finite(b.target) && finite(b.tolerance) && b.tolerance>0 && finite(b.low) &&
    Math.abs(b.low-(b.target-b.tolerance))<=1.000001e-6 && Math.abs(b.high-(b.target+b.tolerance))<=1.000001e-6?b:null;
}
const sameBand=(a,b)=>a===b || !!a && !!b && bandKeys.every(k=>a[k]===b[k]);
function sensorPatch(p,d,r) {
  const patch={};
  if(!grouped(p,r))return patch;
  const baseline=d.mode==='edit'?d.initialFood:foods(p,r)[0]?.id;
  if(d.role==='core' && (d.food_sensor!==baseline || (d.mode!=='edit' && policiesOn(p,r))))patch.food_sensor=d.food_sensor;
  const chamber=chamberRule(d);
  if(!sameBand(chamber,d.initialChamber))patch.chamber_band=chamber;
  return patch;
}
function validate(p,d) {
  const r=probes(p).find(r=>sameProbe(r,d)), t=p.t.bind(p);
  if(d.mode==='edit' && (!sameToken(r,d.expected) || !hasDish(r.d,r.c))) return t('This dish has changed. Reopen it.','La pietanza è cambiata. Riaprila dalla lista.');
  if(d.mode==='add' && (!r || session(r.d)!==d.expectedSession)) return t('The cook is no longer available.','La cottura non è più disponibile.');
  if(!d.dish.trim() || d.dish.trim().length>100 || !d.event.trim() || d.event.trim().length>100) return t('Enter the cook and dish names (1–100 characters).','Inserisci i nomi di cottura e pietanza (1–100 caratteri).');
  if(!r || (d.mode!=='edit' && (hasDish(r.d,r.c) || !available(p,r)))) return t('Choose a free probe with a recent reading.','Scegli una sonda libera con una lettura recente.');
  const s=settingsOf(d), b=s.band;
  const fixed=ovenSource(p,r),id=b?fixed:d.food_sensor;
  const policy=!b && policiesOn(p,r) && foodPolicies.includes(id);
  if(b && (!fixed || fixed!==b.source))return invalidOven(p,r);
  if(!b && d.historyFoodMissing && !d.food_sensor)return t('Choose a food point to replace the unavailable history selection.','Scegli un punto al cuore al posto della selezione dello storico non disponibile.');
  if((!policy && !points(p,r).some(s=>s.id===id)) || (b && !['temperature','ambient'].includes(b.source))) return t('Select a supported sensor.','Seleziona un sensore disponibile.');
  const needsFresh=b || d.mode!=='edit' || d.food_sensor!==d.initialFood || (d.armed && !d.initial?.armed);
  if(needsFresh && (!policy || d.armed) && !reading(p,r,id).fresh) return policy && id==='food_mean'?
    t('The mean needs four fresh food points to enable alerts.','Per attivare gli avvisi sulla media servono quattro punti aggiornati della pietanza.'):
    t('The selected sensor has no recent reading within its range.','Il sensore selezionato non ha letture recenti nel suo campo di misura.');
  const chamber=chamberRule(d);
  if(!b && d.historyChamberMissing && !chamber && !d.skipHistoryChamber)return t('Set new chamber limits or confirm reuse without them.','Imposta nuovi limiti camera o conferma il riutilizzo senza di essi.');
  if(!grouped(p,r) && (chamber || (!b && d.food_sensor!==d.initialFood) || d.initialChamber))return t('Probe settings changed. Reopen this form.','La configurazione della sonda è cambiata. Riapri il modulo.');
  const limits=ratedRange(r,id,!!b);
  if(limits && (b?[d.low,d.high]:[d.target]).some(v=>v!=='' && !inside(Number(v),...limits.map(n=>displayTemperature(n,d.unit)))))
    return rangeIssue(p,d.unit,limits,b?ovenLabel(p,r):coreTitle(p));
  if(chamber) {
    if(!hasAmbient(p,r))return t('No chamber sensor on this probe.','Nessun sensore camera su questa sonda.');
    const limits=ratedRange(r,'ambient');
    if(limits && [chamber.low,chamber.high].some(v=>finite(v) && !inside(v,...limits)))return rangeIssue(p,d.unit,limits,chamberTitle(p));
    if(chamber!==d.loadedChamber && (!inside(chamber.low,-50,350) || !inside(chamber.high,-50,350) || chamber.low>=chamber.high))
      return t('Enter both chamber limits, or a target and a positive tolerance.','Inserisci entrambi i limiti camera oppure un obiettivo e una tolleranza positiva.');
    if(chamber!==d.loadedChamber && (!inside(chamber.delay,0,60) || !inside(chamber.margin,0,10) || chamber.margin<=0 || 2*chamber.margin>=chamber.high-chamber.low))
      return t('Check chamber alert delay and re-entry margin.','Verifica il ritardo avviso e il margine di rientro della camera.');
    if(!sameBand(chamber,d.initialChamber) && !reading(p,r,'ambient').fresh)return t('The chamber sensor has no recent reading.','Il sensore camera non ha letture recenti.');
  }
  if(!validChoice(p,d,r)) return staleAlarm(p);
  if(!b && d.armed && customEarly(p) && d.early_enabled && !(d.early_delta_c>0 && d.early_delta_c<=40))return t('Choose a valid temperature below the food target.','Scegli una temperatura di preavviso valida, inferiore all’obiettivo al cuore.');
  if(!b && d.armed && !customEarly(p) && d.early_delta_c!==d.initialEarly && (!haEarly(p) || !earlySteps.includes(d.early_delta_c))) return t('HA early alert unavailable. Reopen the form.','Preavviso HA non disponibile. Riapri il modulo.');
  if(!b && d.armed && limits && d.early_delta_c>0 && s.target-d.early_delta_c<limits[0])return rangeIssue(p,d.unit,limits,earlyLabel(p));
  if(!inside(s.target,0,350) || (!b && d.armed && s.target<=0)) return t('Enter a valid food target.','Inserisci un obiettivo al cuore valido.');
  if(b && (!inside(b.high,-50,350) || (b.low!==null && (!inside(b.low,-50,350) || b.low>=b.high)))) return t('Enter the limits for this process.','Inserisci i limiti di temperatura per questo processo.');
  if(b && (!inside(b.delay,0,60) || !inside(b.margin,0,10) || b.margin<=0 || (b.low!==null && 2*b.margin>=b.high-b.low))) return t('Check delay and re-entry margin.','Verifica ritardo e margine di rientro.');
  if(s.stall.enabled && (!inside(s.stall.minutes,5,180) || !inside(s.stall.rate,.1,10) || !inside(s.stall.min_temp,0,150))) return t('Check the stall settings.','Verifica le impostazioni dello stallo.');
  if(s.rest_minutes!==null && !inside(s.rest_minutes,0,1440) || s.rest_auto && !(s.rest_minutes ?? restDefault(p))) return t('Enter a valid rest duration.','Inserisci una durata di riposo valida.');
  if(d.mode!=='edit' && !inside(Number(d.hours),1,48)) return t('Choose a deadline from 1 to 48 hours.','Scegli una scadenza tra 1 e 48 ore.');
  return '';
}
function rangeIssue(p,unit,limits,label) {
  return label+': '+p.t('use a temperature between','usa una temperatura tra')+' '+formatTemperature(limits[0],unit)+' '+p.t('and','e')+' '+formatTemperature(limits[1],unit)+'.';
}
function invalidOven(p,r) {
  return ovenSource(p,r)?p.t('The saved oven reading does not match this probe. Confirm the new reading or choose another probe.',
    'La lettura forno salvata non corrisponde a questa sonda. Conferma la nuova lettura o scegli un’altra sonda.'):
    p.t('Choose a probe with an external head, or IHT-2PB external probe 1 or 2.','Scegli una sonda con testa esterna oppure Esterna 1 o Esterna 2 di IHT-2PB.');
}
const bounds=(limits,unit)=>limits?' min="'+displayTemperature(limits[0],unit)+'" max="'+displayTemperature(limits[1],unit)+'"':'';

function assignmentFields(p,d,r) {
  const t=p.t.bind(p), free=probes(p).filter(x=>!hasDish(x.d,x.c) && (!d.lockDevice || x.d.id===d.lockDevice));
  const oven=d.role==='band', fixed=ovenSource(p,r);
  const choices=option('',t('Select a probe','Seleziona una sonda'),!r) + free.map(x=>{
    const ready=assignable(p,x,d.role),note=ready?'':oven && !ovenSource(p,x)?t('food only','solo pietanza'):t('no recent reading','senza lettura recente');
    return option(JSON.stringify([x.d.id,String(x.l.id)]),assignment(p,x)+(note?' ('+note+')':''),sameProbe(x,d),!ready);
  }).join('');
  const food=foods(p,r);
  const policy=policiesOn(p,r), explicit=food.some(s=>s.id===d.food_sensor), missing=!explicit && !(policy && foodPolicies.includes(d.food_sensor));
  const value=policy && foodPolicies.includes(d.food_sensor)?reading(p,r,d.food_sensor):null;
  const selector=policy?field(t('Notify me','Quando avvisarmi'),select('food_policy',
    (!foodPolicies.includes(d.food_sensor)?option(explicit?d.food_sensor:'',explicit?pointName(p,d.food_sensor)+' · '+t('saved point','punto salvato'):t('Select a criterion','Scegli un criterio'),true):'')+
    foodPolicies.map(id=>option(id,policyText(p,id),d.food_sensor===id)).join('')))+
    (value?'<small data-food-policy-reading>'+e(pointName(p,d.food_sensor))+': '+e(foodValue(value.value,d.unit))+' · '+e(foodCoverage(value.stats,d.unit,t))+'</small>':''):
    food.length>1?section(p,'food-point',t('Food sensing point','Punto di misura della pietanza'),field(t('Point used','Punto utilizzato'),select('food_sensor',
    (missing?option('',t('Choose a food point','Scegli un punto al cuore'),true):'')+food.map(s=>{
      const v=reading(p,r,s.id);
      return option(s.id,pointName(p,s.id)+' · '+p.temp(v.value)+' · '+readingStatus(p,v),d.food_sensor===s.id);
    }).join(''))),missing):food.length===1 && missing?badgeButton('use-food','check',t('Use','Usa')+' '+pointName(p,food[0].id),'',true):'';
  const problem=oven && (!fixed || !ovenReady(p,r) || fixed!==d.source);
  const suggestions=problem?free.filter(x=>ovenReady(p,x)).map(x=>assignment(p,x)).join('; '):'';
  const limits=ratedRange(r,oven?fixed:d.food_sensor,oven);
  return '<fieldset><legend>'+t('Probe','Sonda')+'</legend><div class="cook-fields">'+(d.mode==='edit'?'<p>'+e(assignment(p,r))+'</p>':field(t('Assigned probe','Sonda assegnata'),select('assignment',choices)))+
    ((fixed || oven || !r)?field(t('What are you monitoring?','Cosa vuoi monitorare?'),select('role',option('core',t('Food','Pietanza'),!oven)+
      option('band',t('Oven/BBQ only','Solo forno/BBQ'),oven,!!r && !fixed))):'')+
    (!oven?field(t('Food core target','Obiettivo al cuore')+' (°'+d.unit+')',input(d,'target','number','step="any"'+bounds([Math.max(0,limits?.[0] ?? 0),limits?.[1] ?? 350],d.unit)))+selector:
      field(t('Minimum (optional)','Minimo (facoltativo)')+' (°'+d.unit+')',input(d,'low','number','step="any"'+bounds(limits,d.unit)))+
      field(t('Maximum','Massimo')+' (°'+d.unit+')',input(d,'high','number','step="any"'+bounds(limits,d.unit))))+'</div>'+
    (problem?'<p role="status">'+(!fixed || fixed!==d.source?invalidOven(p,r):t('No recent oven/BBQ reading.','Nessuna lettura recente del forno/BBQ.'))+'</p>'+
      (fixed && fixed!==d.source && ovenReady(p,r)?badgeButton('use-oven','check',t('Use','Usa')+' '+ovenLabel(p,r),'',true):'')+
      '<p>'+e(suggestions?t('Available probes: ','Sonde disponibili: ')+suggestions:t('No compatible free probe is online.','Nessuna sonda compatibile libera e online.'))+'</p>':'')+
    (oven && fixed==='ambient' && ['int14bw','int12bw'].includes(modelKey(r))?'<p>'+t('Insert the tip into the food past the mark; keep the head outside.','Punta nella pietanza oltre la tacca, testa all’esterno.')+'</p>':'')+
    (oven?section(p,'oven-options',t('Oven alert options','Opzioni avviso forno'),field(t('Alert delay (min)','Ritardo avviso (min)'),input(d,'delay','number','step="any" min="0" max="60"'))+
      field(t('Re-entry margin','Margine di rientro')+' (°'+d.unit+')',input(d,'margin','number','step="any" placeholder="'+t('Automatic','Automatico')+'"'))):'')+'</fieldset>';
}

function chamberFields(p,d,r) {
  if(d.role!=='core' || !grouped(p,r))return '';
  const t=p.t.bind(p), u=' (°'+d.unit+')';
  if(!hasAmbient(p,r))return d.chamber_enabled?'<fieldset>'+toggle(d,'chamber_enabled',t('Keep saved oven range (sensor unavailable)','Mantieni l’intervallo forno salvato (sensore non disponibile)'))+'</fieldset>':'';
  const num=(key,label)=>field(label,input(d,'chamber_'+key,'number','step="any"'+(['target','low','high'].includes(key)?bounds(ratedRange(r,'ambient'),d.unit):'')));
  return '<fieldset>'+toggle(d,'chamber_enabled',d.armed?t('Alert me if the oven/BBQ goes outside the range','Avvisami se il forno/BBQ esce dall’intervallo'):
    t('Monitor the oven/BBQ temperature range','Monitora l’intervallo di temperatura del forno/BBQ'))+
    (d.chamber_enabled?'<div class="cook-fields">'+field(t('Oven/BBQ limits','Limiti forno/BBQ'),select('chamber_mode',
      option('range',t('Min / Max','Min / Max'),d.chamber_mode==='range')+option('target',t('Target ± tolerance','Obiettivo ± tolleranza'),d.chamber_mode==='target')))+
      (d.chamber_mode==='target'?num('target',t('Chamber monitoring target','Obiettivo di monitoraggio camera')+u)+num('tolerance',t('Tolerance ±','Tolleranza ±')+u):
        num('low',t('Minimum','Minimo')+u)+num('high',t('Maximum','Massimo')+u))+
      '</div>'+section(p,'chamber-options',t('Chamber alerts: options','Avvisi camera: opzioni'),'<div class="cook-fields">'+
        num('delay',t('Alert delay (min)','Ritardo avviso (min)'))+field(t('Re-entry margin','Margine di rientro')+u,
          input(d,'chamber_margin','number','step="any" placeholder="'+t('Automatic','Automatico')+'"'))+'</div>'):'')+'</fieldset>';
}
function chamberSummary(p,b,unit) {
  const temp=v=>{
    const n=displayTemperature(v,unit);
    return (Number.isInteger(n)?n.toFixed(1):String(n))+'°'+unit;
  };
  const limits=(b.low==null?'≤ ':temp(b.low)+' – ')+temp(b.high);
  return b.mode==='target'?temp(b.target)+' ± '+displayTemperatureDelta(b.tolerance,unit)+' °'+unit+' ('+limits+')':limits;
}
function reviewedSensors(p,d,r) {
  if(d.role==='band' && !grouped(p,r))return JSON.stringify([modelKey(r),ovenSource(p,r),d.source==='ambient'?r?.l.ambient_entity:r?.l.entity]);
  if(!grouped(p,r))return '';
  const id=d.role==='band'?ovenSource(p,r):d.food_sensor;
  return JSON.stringify(points(p,r).filter(s=>s.id===id || (foodPolicies.includes(id) && /^food_[1-4]$/.test(s.id)) || (d.role==='core' && d.chamber_enabled && s.id==='ambient')).map(s=>[s.id,s.entity]));
}
function renderForm(p,d) {
  const r=probes(p).find(x=>sameProbe(x,d)), t=p.t.bind(p), editing=d.mode==='edit', adding=d.mode==='add';
  const title=editing?t('Edit dish','Modifica pietanza'):adding?t('Add dish','Aggiungi pietanza'):t('New cook','Nuova cottura');
  const error=d.error?'<p role="alert" class="error">'+e(d.error)+'</p>':'';
  const btn=(a,label,primary=false)=>'<button type="button" data-cook-action="'+a+'"'+(primary?' class="primary"':'')+(p.cookingPending?' disabled':'')+'>'+e(label)+'</button>';
  if(d.mode==='extend' || d.mode==='rest') {
    const ext=d.mode==='extend', heading=ext?t('Extend deadline','Prolunga scadenza'):t('Removed from heat','Tolto dal calore');
    return '<section class="cook-form"><h2>'+heading+' &middot; '+e(d.dish)+'</h2>'+
      (ext?'<p>'+t('Current deadline','Scadenza attuale')+': '+date(p,r?.c.expires)+'</p>'+field(t('Hours from now','Ore da adesso'),input(d,'hours','number','min="1" max="48" step="any"'))+
      '<small data-next-deadline>'+date(p,timestamp()+Number(d.hours)*3600)+'</small>':'<p>'+t('Rest duration','Durata riposo')+': '+e(r?.c.rest_minutes ?? restDefault(p))+' min</p>') +
      error+'<div class="row">'+btn('cancel',t('Cancel','Annulla'))+(!ext?btn('edit-rest',t('Change duration','Modifica durata')):'')+btn('submit',ext?t('Extend','Prolunga'):t('Start rest timer','Avvia timer riposo'),true)+'</div></section>';
  }
  const unit=d.unit;
  let content='';
  if (d.step===1) content='<div class="cook-fields">'+(adding?'<p>'+e(d.event)+'</p>':field(t('Cook name','Nome cottura'),input(d,'event','text','maxlength="100"')))+
    field('Preset',select('preset',option('',t('No preset','Senza preset'),!d.preset)+presetGroups(p,p.data.presets || []).filter(([,rows])=>rows.length).map(([label,rows])=>'<optgroup label="'+e(label)+'">'+rows.map(x=>option(x.id,presetName(p,x),d.preset===x.id)).join('')+'</optgroup>').join('')))+
    field(t('Food or phase','Pietanza o fase'),input(d,'dish','text','maxlength="100"'))+'</div>';
  if (d.step===2) content=(editing?field(t('Food or phase','Pietanza o fase'),input(d,'dish','text','maxlength="100"')):'')+
    (r||!editing?assignmentFields(p,d,r):'')+chamberFields(p,d,r)+alarmFields(p,d,r)+'<div data-physical-fields>'+physicalFields(p,d,r)+'</div>'+(editing?'':field(t('Recording deadline (hours from start)','Scadenza registrazione (ore dall’avvio)'),input(d,'hours','number','min="1" max="48" step="any"')));
  if (d.step===3) {
    const s=settingsOf(d), fmt=n=>formatTemperature(n,unit), b=s.band;
    const values=[[t('Cook','Cottura'),d.event],[t('Food or phase','Pietanza o fase'),d.dish],[t('Probe','Sonda'),r?assignment(p,r):'\u2014'],[sourceName(p,b),b?(b.low==null?'\u2264 '+fmt(b.high):fmt(b.low)+' \u2013 '+fmt(b.high)):s.target>0?fmt(s.target):'\u2014'],
      [t('HA alerts','Avvisi HA'),s.armed?recipients(p):t('Off','Spenti')],[t('Deadline','Scadenza'),d.hours+' h / '+date(p,timestamp()+Number(d.hours)*3600)]];
    if(b)values[3]=[ovenLabel(p,r)+' · '+t('range','intervallo'),chamberSummary(p,b,unit)];
    else if(grouped(p,r))values[3][0]=
      pointName(p,d.food_sensor)+' · '+t('food target','obiettivo al cuore');
    if(!b && foodPolicies.includes(d.food_sensor))values.push([t('Notify me','Quando avvisarmi'),policyText(p,d.food_sensor)]);
    const chamber=chamberRule(d);
    if(grouped(p,r) && chamber)values.push([chamberTitle(p)+' · '+t('monitoring','monitoraggio'),chamberSummary(p,chamber,unit)]);
    if(!b && s.armed && haEarly(p)) values.push([earlyLabel(p)+(grouped(p,r)?' · '+pointName(p,d.food_sensor):''),d.early_delta_c?earlyLabelFor(p,d,d.early_delta_c)+' / '+t('Alert at','Avviso a')+' '+fmt(s.target-d.early_delta_c):earlyLabelFor(p,d,0)]);
    if(d.prealarm || controlFor(p,d,r)) values.push([physicalLabel(p),d.prealarm?prealarmChoices(t,unit).find(([raw])=>raw===d.prealarm.raw)?.[1]:unchanged(p)]);
    if(d.linked) values.push([t('Use the same lead for both','Usa lo stesso anticipo per entrambi'),t('Offsets only; targets unchanged','Solo anticipi; obiettivi invariati')]);
    content='<dl class="cook-review">'+values.map(([k,v])=>'<div><dt>'+e(k)+'</dt><dd>'+e(v)+'</dd></div>').join('')+'</dl>';
  }
  if(d.historyRecipe && d.step<3) {
    if(!r)content+='<p role="status">'+t('The recorded probe is unavailable. Select a free probe.','La sonda dello storico non è disponibile. Scegli una sonda libera.')+'</p>';
    if(d.historyFoodMissing && !d.food_sensor && d.role==='core') {
      const id=d.historyRecipe.food_sensor;
      content+='<p role="status">'+(id?e(pointName(p,id))+': '+t('recorded point unavailable.','punto dello storico non disponibile.'):
        t('No food point was recorded.','Lo storico non indica un punto al cuore.'))+' '+t('Choose a food point.','Scegli un punto al cuore.')+'</p>';
    }
    if(d.role==='core' && d.historyChamberMissing && !d.chamber_enabled)content+='<p role="status">'+
      t('The saved chamber rule could not be restored on this probe.','Non è stato possibile ripristinare il monitoraggio camera su questa sonda.')+'</p>'+
      (r && d.step===2?toggle(d,'skipHistoryChamber',t('Continue without the saved chamber rule','Continua senza il monitoraggio camera dello storico')):'');
  }
  return '<section class="cook-form"><div class="cook-heading"><h2>'+title+'</h2><small>'+(editing?e(d.event):d.step+' / 3')+'</small></div>'+content+error+
    '<div class="row">'+btn('cancel',t('Cancel','Annulla'))+(!editing && d.step>1?btn('back',t('Back','Indietro')):'')+
    (editing || d.step===3?btn('submit',editing?t('Save changes','Salva modifiche'):adding?t('Add dish','Aggiungi pietanza'):t('Start cook','Avvia cottura'),true):btn('next',d.step===2?t('Review','Riepilogo'):t('Next','Avanti'),true))+'</div></section>';
}
function editDraft(p,r) {
  const d=makeDraft(p,{...r.c, device_id:r.d.id,channel:r.l.id,cook_name:eventName(r.d,r.c)},'edit',r);
  d.initial=settingsOf(d);
  return d;
}
function changedSettings(before, after) {
  const patch={};
  for (const [k,v] of Object.entries(after)) {
    if(k==='stall') {
      const fields=Object.fromEntries(Object.entries(v).filter(([field,value])=>value!==before.stall[field]));
      if(Object.keys(fields).length) patch.stall=fields;
    } else if(JSON.stringify(v)!==JSON.stringify(before[k])) patch[k]=v;
  }
  return patch;
}

async function command(p,action,payload,choice=null) {
  if(p.cookingPending) return;
  p.cookingPending=true;
  const draft=p.cookingDraft;
  let saved=false;
  p.error=''; if(draft) draft.error='';
  try {
    p.render(true);
    const assigned=data=>probes({data}).find(r=>sameProbe(r,choice));
    if(action) {
      const result=await p.call(action,payload);
      saved=true; p.cookingDraft=null;
      if(choice) {
        // A successful cook may advance the session/generation itself. Reject a different
        // probe mapping or a competing subscription update while the request was in flight.
        const live=assigned(p.data), committed=assigned(result);
        if(!committed || !hasDish(committed.d,committed.c) || committed.c.band ||
          (choice.expected_session!=null && session(committed.d)!==choice.expected_session) ||
          !(sameToken(live,choice) || sameToken(live,token(committed))) ||
          !matchesControl(controlFor(p,draft,live),choice)) throw new Error(staleAlarm(p));
      }
      p.data=result;
    }
    if(choice) {
      const r=assigned(p.data);
      if(!r || !prealarmReady(p._hass,r.d) || !matchesControl(controlFor(p,draft,r),choice)) throw new Error(staleAlarm(p));
      await writePrealarm(p._hass,r.d,r.l,choice.raw);
    }
    p.cookingDraft=null;
  } catch(err) {
    if(saved) p.error=p.t('Cook saved in HA. Thermometer prealarm not confirmed.','Cottura salvata in HA. Preavviso del termometro non confermato.')+' '+(err.message || String(err));
    else if(draft) draft.error=err.message || String(err);
    else p.error=err.message || String(err);
  } finally {p.cookingPending=false; p.render(true);}
}
function fail(p,message) {
  if(p.cookingDraft) p.cookingDraft.error=message;
  else p.error=message;
  p.render(true);
}
function changeField(p,d,el,displayed) {
  if(p.cookingPending || p.cookingDraft!==d || el.disabled) return;
  const key=el.hasAttribute('data-early-slider')?'early_temp':el.dataset.draft==='food_policy'?'food_sensor':el.dataset.draft;
  const compatible=physicalRaw(d.early_delta_c)!==null, linked=d.linked;
  d.error='';
  if(key==='prealarm' || key==='linked') {
    if(key==='linked'?!el.checked:el.value==='') {
      d.prealarm=null; d.linked=false;
    } else {
      const r=probes(p).find(x=>sameProbe(x,d));
      const raw=key==='linked'?physicalRaw(d.early_delta_c):Number(el.value);
      if(!displayed || !sameToken(r,displayed) || !prealarmReady(p._hass,r.d) || !matchesControl(controlFor(p,d,r),displayed) ||
        !prealarmChoices(p.t.bind(p),d.unit).some(([n])=>n===raw) ||
        (key==='linked' && !(haEarly(p) && d.armed))) return fail(p,staleAlarm(p));
      d.linked=key==='linked'; d.prealarm={...displayed,raw};
    }
  } else if(key==='early_delta_c') {
    const value=Number(el.value);
    if(d.role!=='core' || !d.armed || !haEarly(p) || !earlySteps.includes(value)) return fail(p,staleAlarm(p));
    d.early_delta_c=value;
    if(d.linked) d.prealarm.raw=physicalRaw(value);
  } else if(key==='early_enabled'){
    if(!customEarly(p)||!d.armed||d.role!=='core')return;
    setEarlyLead(d,el.checked?5:0);
    d.early_delta_c=readEarlyLead(d);
  } else if(key==='early_temp'){
    if(!customEarly(p)||!d.armed||!d.early_enabled||d.role!=='core')return;
    d.early_temp=el.value;
    d.early_delta_c=readEarlyLead(d);
  } else if(key==='assignment') {
    const pair=el.value?JSON.parse(el.value):['',''];
    [d.device_id,d.channel]=pair;
  } else if(key==='preset') {
    const preset=(p.data.presets || []).find(x=>x.id===el.value && !x.deleted);
    d.preset=el.value;
    d.savedOvenSource=null;d.historyRecipe=null;d.historyFoodMissing=false;d.historyChamberMissing=false;
    Object.assign(d,recipeFields(p,preset ? {...preset,name:presetName(p,preset)} : {},d.unit));
    if(customEarly(p))setEarlyLead(d,preset?.builtin?preset.early_delta_c || 0:0);
    if(preset && !d.event.trim()) d.event=presetName(p,preset);
  } else d[key]=el.type==='checkbox'?el.checked:el.value;
  if(customEarly(p) && ['target','early_temp','early_enabled'].includes(key)){
    if(key==='target' && d.early_enabled)d.early_delta_c=readEarlyLead(d);
    const raw=physicalRaw(d.early_delta_c);
    if(d.linked){
      if(raw===null){d.linked=false;d.prealarm=null;}
      else d.prealarm.raw=raw;
    }
    if(key!=='early_enabled'){
      const root=p.shadowRoot, slider=root.querySelector('[data-early-slider]'), num=root.querySelector('[data-draft="early_temp"]'), preview=root.querySelector('[data-early-preview]');
      if(num && slider && preview){
        const {min,max}=earlyLimits(d);
        slider.disabled=!finite(min);
        if(finite(min)){num.min=slider.min=min;num.max=slider.max=max;}
        if(num!==el)num.value=d.early_temp;
        if(slider!==el && finite(d.early_delta_c))slider.value=d.early_temp;
        num.setAttribute('aria-invalid',String(!finite(d.early_delta_c)));
        preview.textContent=earlyPreview(p,d);
      }
      if(compatible!==(raw!==null) || linked!==d.linked){
        const host=root.querySelector('[data-physical-fields]');
        if(host){host.innerHTML=physicalFields(p,d,probes(p).find(x=>sameProbe(x,d)));bindDraftInputs(host,p,d,displayed);}
      }
    }
  }
  if(key.startsWith('chamber_'))d.chamberDirty=true;
  if(['assignment','preset','role','food_sensor'].includes(key)) {
    d.prealarm=null; d.linked=false;
    const r=probes(p).find(x=>sameProbe(x,d));
    if(key==='role')d.savedOvenSource=null;
    if(d.role==='band')d.source=d.savedOvenSource?d.savedOvenSource.value:ovenSource(p,r) || '';
    if(key==='assignment' || key==='preset') {
      assignSensors(p,d,r);
      if(d.historyRecipe)restoreHistorySensors(p,d,r);
    }
  }
  if(key==='armed' && !d.armed && d.linked) {d.linked=false;d.prealarm=null;}
  if(el.tagName==='SELECT' || el.type==='checkbox') p.render(true);
  else if(key==='hours' && d.mode==='extend') {
    const preview=p.shadowRoot.querySelector('[data-next-deadline]');
    if(preview) preview.textContent=date(p,timestamp()+Number(d.hours)*3600);
  }
}

function handle(p,el,rendered) {
  if(p.cookingPending) return;
  const a=el.dataset.cookAction, d=p.cookingDraft, all=probes(p);
  const old=rendered.find(x=>x.device_id===el.dataset.device && x.channel===el.dataset.probe);
  const r=old ? all.find(x=>sameProbe(x,old)) : d && all.find(x=>sameProbe(x,d));
  const device=p.data.devices.find(x=>x.id===el.dataset.device);
  const t=p.t.bind(p), stale=()=>fail(p,t('This dish has changed. Reopen it.','La pietanza è cambiata. Riaprila dalla lista.'));
  if((a==='add' || a==='finish') && (!device?.cook || el.dataset.session!==String(session(device) ?? '')))return stale();
  if(old && (!sameToken(r,old) || !hasDish(r.d,r.c))) return stale();
  if(d?.expected && (!sameToken(r,d.expected) || !hasDish(r.d,r.c)) && !['cancel','back'].includes(a)) return stale();
  if(a==='new') return openCookingDraft(p);
  if(a==='cancel') {p.cookingDraft=null;p.render(true);return;}
  if(a==='use-oven' && d?.role==='band' && ovenReady(p,r)) {
    d.source=ovenSource(p,r);d.savedOvenSource={value:d.source};d.error='';
  } else if(a==='use-food' && d?.role==='core' && foods(p,r).length===1) {
    d.food_sensor=foods(p,r)[0].id;d.error='';
  } else if(a==='edit' || a==='edit-rest') {if(r) p.cookingDraft=editDraft(p,r);}
  else if(a==='add') {
    if(!device?.cook) return stale();
    p.cookingDraft=makeDraft(p,{device_id:device.id,cook_name:el.dataset.event},'add');
  } else if(a==='rest' || a==='extend') {
    if(a==='rest' && (r.c.band || r.c.rest)) return stale();
    p.cookingDraft={mode:a,dish:r.c.name,...token(r),expected:token(r),hours:Math.min(48,Math.max(24,Math.ceil((r.c.expires-timestamp())/3600)+1))||24};
  } else if(a==='position') {
    return command(p,'probe_position',{...token(r),outside:!r.c.outside_food});
  } else if(a==='finish' && device?.cook) {
    const names=all.filter(x=>x.d.id===device.id && hasDish(x.d,x.c)).map(x=>x.c.name+' ('+probeName(p,x)+')');
    const label=t('Finish ALL dishes on','Terminare TUTTE le pietanze su')+' '+device.alias+'?';
    if(confirm([label,...names].join('\n'))) return command(p,'finish',{device_id:device.id,expected_session:session(device)});
    return;
  } else if(a==='finish-dish') {
    if(confirm(t('Finish only this dish?','Terminare solo questa pietanza?')+'\n'+r.c.name+' / '+assignment(p,r))) return command(p,'finish_dish',token(r));
    return;
  } else if(a==='dismiss' || (a==='snooze' && r.c.armed && r.c.reached && !r.c.band)) return command(p,a,token(r));
  else if(a==='retry') {
    const chamber=el.dataset.stream==='chamber', notice=chamber?r.c.chamber_notice_id:r.c.notice_id;
    const outputs=chamber?r.c.chamber_delivery:r.c.delivery;
    if(notice!==el.dataset.notice || !outputs?.some(o=>o.id===el.dataset.output && ['error','unknown'].includes(o.state))) return stale();
    if(confirm(t('Retry this output? Check whether the message already arrived.','Riprovare questa uscita? Verifica che il messaggio non sia già arrivato.'))) return command(p,'retry',{notice_id:el.dataset.notice,output_id:el.dataset.output});
    return;
  } else if(a==='back') {d.step--;d.error='';}
  else if(a==='next') {
    if(d.step===1 && (!d.event.trim() || !d.dish.trim())) return fail(p,t('Enter the cook and dish names.','Inserisci i nomi di cottura e pietanza.'));
    if(d.step===2) {
      const error=validate(p,d);
      if(error) return fail(p,error);
      d.reviewToken=token(r);d.reviewSensors=reviewedSensors(p,d,r);
    }
    d.step++; d.error='';
  } else if(a==='submit') {
    if(d.mode==='extend') {
      if(!inside(Number(d.hours),1,48) || timestamp()+Number(d.hours)*3600<=r.c.expires) return fail(p,t('Choose 1–48 hours from now, later than the current deadline.','Scegli da 1 a 48 ore da adesso, oltre la scadenza attuale.'));
      return command(p,'extend',{...d.expected,hours:Number(d.hours)});
    }
    if(d.mode==='rest') {
      if(!(r.c.rest_minutes ?? restDefault(p))) return fail(p,t('Set a positive rest duration first.','Imposta prima una durata di riposo maggiore di zero.'));
      return command(p,'rest',d.expected);
    }
    const error=validate(p,d);
    if(error) return fail(p,error);
    const settings=settingsOf(d);
    Object.assign(settings,sensorPatch(p,d,r));
    if(haEarly(p) && d.armed && d.role==='core' && d.early_delta_c!==d.initialEarly) settings.early_delta_c=d.early_delta_c;
    if(d.mode==='edit') {
      const patch=changedSettings(d.initial,settings);
      if(!Object.keys(patch).length && !d.prealarm) {p.cookingDraft=null;p.render(true);return;}
      return command(p,Object.keys(patch).length?'configure':null,{...d.expected,settings:patch},d.prealarm);
    }
    if(d.step!==3 || !sameToken(r,d.reviewToken) || reviewedSensors(p,d,r)!==d.reviewSensors) return fail(p,t('Probe assignment changed. Review it again.','Assegnazione sonda cambiata. Ricontrolla il riepilogo.'));
    return command(p,'start_dish',{...d.reviewToken,name:d.event.trim(),settings,hours:Number(d.hours)},d.prealarm);
  }
  p.render(true);
}

function bindDraftInputs(root,p,d,displayed){
  root.querySelectorAll('[data-draft],[data-early-slider]').forEach(el=>{
    el.disabled=el.disabled || !!p.cookingPending;
    if(el.tagName==='SELECT' || el.type==='checkbox') el.onchange=()=>changeField(p,d,el,displayed);
    else el.oninput=()=>changeField(p,d,el,displayed);
  });
}
export function bindCooking(p) {
  const root=p.shadowRoot, d=p.cookingDraft, rendered=probes(p);
  const r=d && rendered.find(x=>sameProbe(x,d)), control=r && controlFor(p,d,r);
  const displayed=control && {...token(r),entity:control.entity,observed:control.raw};
  const expected=rendered.map(token);
  root.querySelectorAll('[data-cook-action]').forEach(el=>{
    el.disabled=!!p.cookingPending; el.onclick=()=>handle(p,el,expected);
  });
  root.querySelectorAll('.cook-compare').forEach(compare=>compare.onclick=event=>{
    const button=event.target.closest('button');
    if(!button || !compare.contains(button))return;
    const {compareMode:mode,compareProbe:key}=button.dataset;
    if(mode)p.compareMode=mode;
    else if(key)p.compareProbe=p.compareProbe===key?null:key;
    else return;
    const g=liveGroups(p).find(g=>g.id===compare.dataset.groupCompare);
    compare.innerHTML=compareActive(p,g?membersOf(p,g):probes(p).filter(r=>hasDish(r.d,r.c) && !groupOf(p,r)));
    [...compare.querySelectorAll('button')].find(b=>mode?b.dataset.compareMode===mode:b.dataset.compareProbe===key)?.focus({preventScroll:true});
  });
  bindGroup(p,root,rendered);
  bindDraftInputs(root,p,d,displayed);
  const advanced=root.querySelector('[data-section="stall-advanced"]');
  if(advanced) advanced.ontoggle=()=>{d.advanced=advanced.open;};


}

