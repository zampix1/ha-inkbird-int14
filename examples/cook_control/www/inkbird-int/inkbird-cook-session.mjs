export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const selectedDevice = (devices, selected) => devices.find(d => d.id === selected) || devices[0];
export const displayTemperature = (value,unit='C') => unit==='F'?value*9/5+32:value;
export const celsiusTemperature = (value,unit='C') => unit==='F'?(value-32)*5/9:value;
export const displayTemperatureDelta = (value,unit='C') => unit==='F'?value*9/5:value;
export const celsiusTemperatureDelta = (value,unit='C') => unit==='F'?value*5/9:value;
export const formatTemperature = (value,unit='C') => Number.isFinite(value) ? `${displayTemperature(value,unit).toFixed(1)}\u00b0${unit}` : '\u2014';
const csvLine = cells => cells.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',');
const foodPoints = ['temperature','food_1','food_2','food_3','food_4'];
const pointIds = [...foodPoints,'ambient'];
const numeric = v => Number.isFinite(v) ? v : null;
const pointColumn = id => id === 'temperature' ? 'food_core' : id === 'ambient' ? 'chamber' : id;
// Fixed columns keep one row per physical probe, even if a point first appears on a later page.
const csvHeader = csvLine(['time_utc','channel','temperature_c','ambient_c','target_c','armed','battery_percent','food_sensor',
  ...pointIds.flatMap(id=>[pointColumn(id)+'_c',pointColumn(id)+'_epoch_s'])]);
function* csvRows(samples) {
  for (const sample of samples) for (const [id,c] of Object.entries(sample.channels))
    yield '\r\n' + csvLine([new Date(sample.at*1000).toISOString(),id,c.temperature,c.ambient,c.target,c.armed,c.battery,
      foodPoints.includes(c.food_sensor)?c.food_sensor:null,...pointIds.flatMap(point=>{
        const reading=c.sensor_readings?.[point];
        return [numeric(reading?.value),numeric(reading?.epoch)];
      })]);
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
    ...(foodPoints.includes(d.food_sensor)?{food_sensor:d.food_sensor}:{}),...(d.chamber_band?{chamber_band:{...d.chamber_band}}:{})
  }));
  // Old archives did not record dish outcomes. Only prefill a probe and
  // target when an armed sample actually identifies that probe.
  const found = new Map();
  for (const sample of samples) for (const [channel,c] of Object.entries(sample.channels))
    if (c.armed) found.set(channel,{name:summary.layout?.find(l=>l.id===channel)?.name||summary.name,
      cook_name:summary.name,device_id:summary.device_id,channel,armed:false,...(Number.isFinite(c.target)?{target:c.target}:{}),
      ...(foodPoints.includes(c.food_sensor)?{food_sensor:c.food_sensor}:{})});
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
  if(id==='ambient')return t('External head (chamber)','Testa esterna (camera)');
  if(!foodPoints.includes(id))return '';
  return t('Food core','Cuore')+(id==='temperature'?'':' '+id.slice(-1));
}

// Engine.sample retains raw values and point epochs. Only plot a point that was fresh at sample time.
export function recordedPoint(channel,id,at) {
  if(!channel||!pointIds.includes(id))return null;
  if(!channel.sensor_readings)return id==='temperature'||id==='ambient'?numeric(channel[id]):null;
  const p=channel.sensor_readings[id],age=at-p?.epoch;
  return Number.isFinite(p?.epoch)&&age>=-60&&age<=120?numeric(p.value):null;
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
      for(const id of ['temperature','ambient'])if(Number.isFinite(c[id]))add(channel,id);
    }
  }
  return [...channels.keys()].sort((a,b)=>a-b).flatMap(channel=>pointIds.filter(id=>channels.get(channel).has(id)).map(id=>{
    const points=sampleSeries(history,s=>recordedPoint(s.channels[channel],id,s.at));
    const hue=((Number(channel)-1)*53+pointIds.indexOf(id)*97+166)%360;
    return {channel,id,group:id==='ambient'?'chamber':'food',color:`hsl(${hue},65%,42%)`,points};
  }));
}
