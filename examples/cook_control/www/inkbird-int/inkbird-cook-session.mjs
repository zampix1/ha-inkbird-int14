export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const selectedDevice = (devices, selected) => devices.find(d => d.id === selected) || devices[0];
export const displayTemperature = (value,unit='C') => unit==='F'?value*9/5+32:value;
export const celsiusTemperature = (value,unit='C') => unit==='F'?(value-32)*5/9:value;
export const displayTemperatureDelta = (value,unit='C') => unit==='F'?value*9/5:value;
export const celsiusTemperatureDelta = (value,unit='C') => unit==='F'?value*5/9:value;
export const formatTemperature = (value,unit='C') => Number.isFinite(value) ? `${displayTemperature(value,unit).toFixed(1)}\u00b0${unit}` : '\u2014';
const csvLine = cells => cells.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',');
const foodPoints = ['temperature','food_1','food_2','food_3','food_4'];
export const foodPolicies=['first_to_target','food_mean'];
const foodSelections=[...foodPoints,...foodPolicies];
const pointIds = [...foodPoints,'ambient'];
const numeric = v => Number.isFinite(v) ? v : null;
const count = v => Number.isSafeInteger(v) && v>=0 ? v : null;
const pointColumn = id => id === 'temperature' ? 'food_core' : id === 'ambient' ? 'chamber' : id;
// Fixed columns keep one row per physical probe, even if a point first appears on a later page.
const csvHeader = csvLine(['time_utc','channel','temperature_c','ambient_c','target_c','armed','battery_percent','food_sensor',
  ...pointIds.flatMap(id=>[pointColumn(id)+'_c',pointColumn(id)+'_epoch_s']),
  'food_min_c','food_max_c','food_fresh_count','food_total_count']);
function* csvRows(samples) {
  for (const sample of samples) for (const [id,c] of Object.entries(sample.channels))
    yield '\r\n' + csvLine([new Date(sample.at*1000).toISOString(),id,c.temperature,c.ambient,c.target,c.armed,c.battery,
      foodSelections.includes(c.food_sensor)?c.food_sensor:null,...pointIds.flatMap(point=>{
        const reading=c.sensor_readings?.[point];
        return [numeric(reading?.value),numeric(reading?.epoch)];
      }),numeric(c.food_stats?.min),numeric(c.food_stats?.max),count(c.food_stats?.fresh_count),count(c.food_stats?.total_count)]);
}
export const csv = history => csvHeader + [...csvRows(history.samples)].join('');

async function* historyPages(call, id, first, field) {
  let page = first, offset = 0;
  const total = field === 'samples' ? first.total_samples : first.total_events;
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid archive size');
  if (field === 'events' && !total) return;
  while (true) {
    if (offset || field === 'events')
      page = await call('history',{session_id:id,mode:field,offset,limit:first.total_samples,event_limit:first.total_events});
    const rows = page[field], next = offset + rows.length;
    if (next > total || (next < total && (!rows.length || page.next_offset !== next)) || (next === total && page.next_offset !== null))
      throw new Error('Incomplete archive page');
    yield rows;
    if (next === total) return;
    offset = next;
  }
}

export async function* historyChunks(call,id,format) {
  if (!['csv','json'].includes(format)) throw new Error('Unknown archive format');
  const first = await call('history',{session_id:id,mode:'samples',offset:0});
  yield format === 'csv' ? csvHeader : '{"summary":'+JSON.stringify(first.summary,archiveField)+',"samples":[';
  for (const field of (format === 'csv' ? ['samples'] : ['samples','events'])) {
    if (field === 'events') yield '],"events":[';
    let comma = '';
    for await (const rows of historyPages(call,id,first,field)) {
      if (!rows.length) continue;
      if (format === 'csv') yield [...csvRows(rows)].join('');
      else { yield comma + rows.map(row => JSON.stringify(row,archiveField)).join(','); comma = ','; }
    }
  }
  if (format === 'json') yield ']}';
}

// Entity wiring is useful for live HA controls, not for interpreting an exported recording.
function archiveField(key,value) {
  if(key==='entity'||key==='entity_id'||key.endsWith('_entity')||key.endsWith('_entities'))return undefined;
  if(key==='temperature_sensors' && Array.isArray(value))return value.filter(s=>pointIds.includes(s?.id))
    .map(s=>({id:s.id,group:s.id==='ambient'?'ambient':'food'}));
  if(key==='sensor_readings' && value && typeof value==='object')return Object.fromEntries(
    pointIds.filter(id=>Object.hasOwn(value,id)).map(id=>[id,{value:numeric(value[id]?.value),epoch:numeric(value[id]?.epoch)}]));
  return value;
}

// With a writable file each page is flushed before the next request.
// Without one, never offer a truncated file or an unbounded in-memory Blob.
export async function writeHistory(chunks,writable,mime,cap=16*1024*1024) {
  const parts = [], encoder = new TextEncoder();
  let bytes = 0;
  try {
    for await (const chunk of chunks) {
      if (writable) { await writable.write(chunk); continue; }
      const part = encoder.encode(chunk);
      bytes += part.byteLength;
      if (bytes > cap) throw new RangeError('Archive exceeds the in-memory download limit');
      parts.push(part);
    }
    if (writable) { await writable.close(); return null; }
    return new Blob(parts,{type:mime});
  } catch (error) {
    if (writable) { try { await writable.abort(); } catch {} }
    throw error;
  }
}

export function archiveMatches(row,{food='',device='',from='',to=''}={}) {
  if (row.ended == null || (device && device !== row.device_id)) return false;
  const date = new Date(row.started*1000);
  const local = [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  if ((from && local < from) || (to && local > to)) return false;
  const names = [row.name,...(row.dishes||[]).flatMap(d=>[d.name,d.cook_name]),...(row.layout||[]).map(c=>c.name)];
  return names.some(n => (n||'').toLocaleLowerCase().includes(food.trim().toLocaleLowerCase()));
}

export function historyDrafts(summary,samples) {
  if (summary.dishes?.length) return summary.dishes.map(d=>({
    name:d.name||d.cook_name||summary.name,cook_name:d.cook_name||summary.name,device_id:summary.device_id,channel:d.channel,armed:false,
    ...(Number.isFinite(d.target)?{target:d.target}:{}),...(d.band?{band:{...d.band}}:{}),
    ...(foodSelections.includes(d.food_sensor)?{food_sensor:d.food_sensor}:{}),...(d.chamber_band?{chamber_band:{...d.chamber_band}}:{})
  }));
  // Old archives did not record dish outcomes. Only prefill a probe and
  // target when an armed sample actually identifies that probe.
  const found = new Map();
  for (const sample of samples) for (const [channel,c] of Object.entries(sample.channels))
    if (c.armed) found.set(channel,{name:summary.layout?.find(l=>l.id===channel)?.name||summary.name,
      cook_name:summary.name,device_id:summary.device_id,channel,armed:false,...(Number.isFinite(c.target)?{target:c.target}:{}),
      ...(foodSelections.includes(c.food_sensor)?{food_sensor:c.food_sensor}:{})});
  return found.size ? [...found.values()] : [{name:summary.name,device_id:summary.device_id,armed:false}];
}
export async function loadHistory(call, sessionId) {
  const result = {samples:[]};
  let offset = 0;
  let limit;
  do {
    const page = await call('history', {session_id:sessionId, offset,...(limit===undefined?{}:{limit})});
    if(offset===0){
      result.summary=page.summary;result.events=[...page.events];limit=page.total_samples;
      let eventOffset=page.next_event_offset;
      while(eventOffset!=null){
        const more=await call('history',{session_id:sessionId,mode:'events',offset:eventOffset,event_limit:page.total_events});
        result.events.push(...more.events);eventOffset=more.next_offset;
      }
    }
    result.samples.push(...page.samples);
    offset = page.next_offset;
  } while (offset !== null);
  return result;
}

export function series(history, channel, field = 'temperature') {
  return sampleSeries(history,s=>s.channels[channel]?.[field] ?? null);
}

function sampleSeries(history,read) {
  const breaks=new Set(history.overview_breaks), points=[];
  history.samples.forEach((s,i)=>{
    if(breaks.has(i))points.push({x:s.at,y:null});
    points.push({x:s.at,y:read(s)});
  });
  return points;
}

export function pointLabel(id,t) {
  if(id==='first_to_target')return t('Hottest food point','Punto più caldo');
  if(id==='food_mean')return t('Mean of four food points','Media dei quattro punti');
  if(id==='ambient')return t('External head (chamber)','Testa esterna (camera)');
  if(!foodPoints.includes(id))return '';
  return t('Food core','Cuore')+(id==='temperature'?'':' '+id.slice(-1));
}

export function foodOperand(policy,read) {
  const rows=foodPoints.slice(1).map(read), fresh=rows.filter(v=>v?.fresh && Number.isFinite(v.value));
  const values=fresh.map(v=>v.value), n=values.length;
  const stats={min:n?Math.min(...values):null,max:n?Math.max(...values):null,fresh_count:n,total_count:4};
  const ready=policy==='first_to_target'?n>0:policy==='food_mean' && n===4;
  return {stats,fresh:ready,outside:!ready && rows.some(v=>v?.outside),value:!ready?null:policy==='food_mean'?values.reduce((a,b)=>a+b,0)/4:stats.max,
    epoch:!ready?null:policy==='food_mean'?Math.min(...fresh.map(v=>v.epoch)):Math.max(...fresh.filter(v=>v.value===stats.max).map(v=>v.epoch))};
}
export function foodValue(v,unit) {
  if(!Number.isFinite(v))return '\u2014';
  return displayTemperature(v,unit).toFixed(2).replace(/(\.\d)0$/,'$1')+'°'+unit;
}
export function foodCoverage(stats,unit,t) {
  if(!stats || stats.total_count!==4 || !Number.isInteger(stats.fresh_count) || stats.fresh_count<0 || stats.fresh_count>4)return '';
  return (stats.fresh_count && Number.isFinite(stats.min) && Number.isFinite(stats.max)?
    'Min / Max: '+foodValue(stats.min,unit)+' – '+foodValue(stats.max,unit)+' · ':'')+
    stats.fresh_count+'/4 '+t('fresh points','punti aggiornati');
}

// Archive review uses what was saved, never the active wizard's point selection or defaults.
export function archiveFoodLabel(id,t) {
  if(id==='first_to_target')return t('First point to target (hottest reading)','Primo punto a raggiungere l’obiettivo (lettura più alta)');
  if(id==='food_mean')return t('Mean of four food points','Media dei quattro punti al cuore');
  return foodPoints.includes(id)?pointLabel(id,t):'';
}
export function archiveFoodStats(stats,unit,t) {
  if(!stats)return '';
  const parts=[];
  if(Number.isFinite(stats.min))parts.push('Min: '+foodValue(stats.min,unit));
  if(Number.isFinite(stats.max))parts.push('Max: '+foodValue(stats.max,unit));
  const fresh=count(stats.fresh_count), total=count(stats.total_count);
  if(fresh!==null)parts.push((total===null?fresh:fresh+'/'+total)+' '+t('fresh points','punti aggiornati'));
  else if(total!==null)parts.push(t('Total points','Punti totali')+': '+total);
  return parts.join(' · ');
}

// Engine.sample retains raw values and point epochs. Only plot a point that was fresh at sample time.
export function recordedPoint(channel,id,at) {
  if(channel?.outside_food && id!=='ambient')return null;
  if(foodPolicies.includes(id)) {
    if(channel?.food_sensor!==id)return null;
    if(channel.sensor_readings)return foodOperand(id,key=>{
      const value=recordedPoint(channel,key,at);
      return {value,epoch:channel.sensor_readings[key]?.epoch,fresh:value!==null && value>=-10 && value<=100};
    }).value;
    const stats=channel.food_stats, age=at-channel.epoch;
    return stats?.total_count===4 && Number.isInteger(stats.fresh_count) && stats.fresh_count>0 && stats.fresh_count<=4 &&
      (id!=='food_mean' || stats.fresh_count===4) && Number.isFinite(channel.epoch) && age>=-60 && age<=120?numeric(channel.temperature):null;
  }
  if(!channel||!pointIds.includes(id))return null;
  if(!channel.sensor_readings){
    if(id==='ambient')return numeric(channel.ambient);
    // A flat archive value without a selection predates point IDs. A recorded
    // policy result is never a tip reading, including in mixed-version archives.
    return id===(channel.food_sensor??'temperature')?numeric(channel.temperature):null;
  }
  const p=channel.sensor_readings[id],age=at-p?.epoch;
  return channel.sensor_freshness_sources?.[id]!=='outside_sensor_range' && Number.isFinite(p?.epoch)&&age>=-60&&age<=120?numeric(p.value):null;
}

export function historyTracks(history){
  const channels=new Map();
  const add=(channel,point)=>{
    if(!/^[1-9]\d*$/.test(channel)||!pointIds.includes(point))return;
    channel=String(channel);
    if(!channels.has(channel))channels.set(channel,new Set());
    channels.get(channel).add(point);
  };
  for(const l of history.summary?.layout||[])for(const s of l.temperature_sensors||[])add(l.id,s.id);
  for(const sample of history.samples)for(const [channel,c] of Object.entries(sample.channels)){
    if(c.sensor_readings){
      for(const id of pointIds)if(Object.hasOwn(c.sensor_readings,id))add(channel,id);
    }else{
      // Older flat temperatures do not identify any numbered sensing point.
      if(Number.isFinite(c.temperature) && foodPoints.includes(c.food_sensor??'temperature'))add(channel,c.food_sensor??'temperature');
      if(Number.isFinite(c.ambient))add(channel,'ambient');
    }
  }
  return [...channels.keys()].sort((a,b)=>a-b).flatMap(channel=>pointIds.filter(id=>channels.get(channel).has(id)).map(id=>{
    const points=sampleSeries(history,s=>recordedPoint(s.channels[channel],id,s.at));
    const hue=((Number(channel)-1)*53+pointIds.indexOf(id)*97+166)%360;
    return {channel,id,group:id==='ambient'?'chamber':'food',color:`hsl(${hue},65%,42%)`,points};
  }));
}

export function groupedHistory(group, archives){
  return {
    samples:[{at:group.started},{at:group.ended}],
    phases:group.phases,
    tracks:group.members.flatMap((m,i)=>{
      const archive=archives.get(m.session);
      if(!archive)return [];
      const ended=archive.summary.dishes?.find(d=>d.channel===m.channel && d.started===m.started)?.ended ?? group.ended;
      const points=sampleSeries(archive,s=>s.at>=m.started && s.at<=ended?recordedPoint(s.channels[m.channel],m.source,s.at):null);
      return [{...m,group:m.role==='chamber'?'chamber':'food',points,color:'hsl('+((166+i*53)%360)+',65%,42%)'}];
    })
  };
}
