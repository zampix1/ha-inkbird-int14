import {escape as e} from './inkbird-cook-session.mjs?v=1.4.0';

// Layout roles, unlike entity IDs and cook names, survive an HA entity rename.
const tags=[
  [/_base_battery$/,'Base battery','Batteria base'],
  [/_base_(?:temp|temperature)$/,'Base temperature','Temperatura base'],
  [/_temperature_unit$/,'Thermometer unit','Unit\u00e0 del termometro'],
  [/_sound_enabled$/,'Sound enabled','Segnale acustico attivo'],
  [/_muted$/,'Sound muted','Segnale acustico disattivato'],
  [/_display_light_command$/,'Display brightness','Luminosit\u00e0 display'],
  [/_battery_raw_level$/,'Battery level (raw)','Livello batteria (grezzo)'],
  [/_battery_low_candidate$/,'Possible low battery','Possibile batteria scarica'],
  [/_active_transport$/,'Active connection','Connessione attiva'],
  [/_ble_connected$/,'Bluetooth connected','Bluetooth connesso'],
  [/_wi_?fi_connected$/,'Wi-Fi connected','Wi-Fi connesso'],
  [/_transport_mode$/,'Connection mode','Modalit\u00e0 di connessione'],
  [/_request_snapshot$/,'Request device readings','Richiedi letture al dispositivo'],
  [/_target_high_command$/,'Set physical upper limit','Imposta limite superiore fisico'],
  [/_calibration_command$/,'Probe calibration','Calibrazione sonda'],
];
const leadValues=[0,18,36,54,72];
export function prealarmChoices(t,unit){
  return leadValues.map((raw,i)=>[raw,i===0?t('Off','Disattivato'):
    (unit==='F'?raw:i*10)+' \u00b0'+unit+' '+t('before','prima')]);
}
export function prealarmControl(hass,device,layout){
  if(device?.model!=='int14_bw'||!layout)return null;
  const ids=(layout.control_entities||[]).filter(id=>id.startsWith('number.') &&
    (Object.hasOwn(layout,'prealarm_entity')?id===layout.prealarm_entity:id.endsWith('_probe_'+layout.id+'_advance_command')));
  if(ids.length!==1 || !hass?.states?.[ids[0]])return null;
  const value=hass.states[ids[0]].state;
  const raw=Number(value);
  return {entity:ids[0],raw:value!=null && String(value).trim()!=='' && Number.isInteger(raw) && raw>=0 && raw<=255?raw:null};
}
export function prealarmReady(hass,device){
  return device?.model==='int14_bw' && device.layout?.length===4 &&
    ['1','2','3','4'].every(id=>prealarmControl(hass,device,device.layout.find(l=>String(l.id)===id))?.raw!=null);
}
export async function writePrealarm(hass,device,layout,raw){
  const it=hass?.states?.['input_select.bbq_language']?.state==='Italiano';
  const control=prealarmControl(hass,device,layout);
  if(!leadValues.includes(raw)||control?.raw==null)throw new Error(it?'Preavviso del termometro non disponibile.':'Thermometer pre-alarm unavailable.');
  if(raw===control.raw)return;
  // The number service constructs a four-probe payload, using defaults for missing siblings.
  if(!prealarmReady(hass,device))throw new Error(it?'In attesa dei valori delle altre sonde. Nessun comando inviato.':'Waiting for the other probe values. No command sent.');
  await hass.callService('number','set_value',{entity_id:control.entity,value:raw});
}
export function physicalRows(hass,device,t){
  const states=hass?.states||{};
  const deviceRows=[], probes={};
  const add=(rows,id,en,it)=>{
    if(!states[id])return;
    rows.push({entity:id,name:t(en,it)});
  };
  const tagged=(groups,id)=>{
    if(!states[id])return;
    const tag=tags.find(([match])=>match.test(id));
    if(tag)add(groups,id,...tag.slice(1));
    else {
      // Do not guess what an arbitrarily renamed writable control does.
      const label=states[id].attributes?.friendly_name||id.split('.').pop().replace(/_/g,' ');
      add(groups,id,label,label);
    }
  };
  for(const id of device.inspection||[])tagged(deviceRows,id);
  for(const row of device.layout){
    const groups=[];probes[row.id]=groups;
    const points=row.temperature_sensors ?? [
      {id:'temperature',group:'food',entity:row.entity},{id:'ambient',group:'ambient',entity:row.ambient_entity},
    ];
    for(const point of points.filter(s=>s.group==='food')){
      const index=/^food_([1-9]\d*)$/.exec(point.id)?.[1];
      const wired=device.model==='iht2pb' && ['2','3'].includes(String(row.id));
      if(wired)add(groups,point.entity,'Probe temperature','Temperatura sonda');
      else add(groups,point.entity,index?'Food core '+index:'Food temperature',index?'Cuore '+index:'Temperatura al cuore');
    }
    for(const point of points.filter(s=>s.group==='ambient')){
      add(groups,point.entity,'Chamber (probe head)','Camera (testa della sonda)');
    }
    add(groups,row.target_entity,'Reported physical upper limit','Limite superiore letto dal termometro');
    add(groups,row.battery_entity,'Probe battery','Batteria sonda');
    const lead=prealarmControl(hass,device,row);
    for(const id of row.control_entities||[])if(id!==lead?.entity)tagged(groups,id);
  }
  return {device:deviceRows,probes};
}

export function testsView(data,t,openSections=new Set(),busy=false){
  const tests=[...(data.tests||[])].sort((a,b)=>b.created-a.created);
  const labels={accepted:t('Accepted by service','Accettato dal servizio'),queued:t('Queued','In coda'),sending:t('Sending','Invio in corso'),
    error:t('Error','Errore'),unknown:t('Check delivery','Consegna da verificare'),disabled:t('Disabled','Disattivato'),
    skipped:t('TV off','TV spenta'),cancelled:t('Cancelled','Annullato')};
  const outputName=o=>({ha:'Home Assistant',mobile:t('Phone / notification','Telefono / notifica'),tv:'TV',voice:t('Voice','Voce')})[o.id]||o.label;
  const summary=test=>{
    const count=test.outputs.reduce((n,o)=>(n[o.state]=(n[o.state]||0)+1,n),Object.create(null));
    return Object.entries(count).map(([state,n])=>`${n} ${e(labels[state]||state)}`).join(' &middot; ');
  };
  const result=test=>{
    const key='test-'+test.id, date=Number(test.created);
    return `<details data-section="${e(key)}" ${openSections.has('undefined:'+key)?'open':''}><summary>${e(test.device_name)}${date?' &middot; '+e(new Date(date*1000).toLocaleString(t('en','it'))):''}: ${summary(test)}</summary><ul>${test.outputs.map(o=>`<li>${e(outputName(o))}: ${e(labels[o.state]||o.state)}${o.error?' &middot; '+e(o.error):''}</li>`).join('')}</ul></details>`;
  };
  return `<section class="test-results"><p>${t('Send a test to the configured destinations. Service acceptance does not confirm that anyone heard or saw it.','Invia una prova alle destinazioni configurate. Un servizio che accetta il messaggio non ne conferma la ricezione.')}</p>
    <div class="row">${data.devices.map(d=>`<button data-test="${e(d.id)}" ${busy?'disabled':''}><ha-icon icon="mdi:bullhorn-outline"></ha-icon> ${t('Test','Prova')}: ${e(d.alias)}</button>`).join('')}</div>
    ${tests.length?`<h3>${t('Latest test','Ultima prova')}</h3>${result(tests[0])}${tests.length>1?`<details data-section="older-tests" ${openSections.has('undefined:older-tests')?'open':''}><summary>${t('Previous tests','Prove precedenti')} (${tests.length-1})</summary>${tests.slice(1).map(result).join('')}</details>`:''}`:
      `<p class="muted">${t('No recent test results.','Nessun risultato di prova recente.')}</p>`}</section>`;
}
