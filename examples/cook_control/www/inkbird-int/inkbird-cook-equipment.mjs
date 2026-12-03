import {escape as e} from './inkbird-cook-session.mjs?v=1.3.0';

// Layout roles, unlike entity IDs and cook names, survive an HA entity rename.
const tags=[
  [/_base_battery$/,'Base battery','Batteria base'],
  [/_base_(?:temp|temperature)$/,'Base temperature','Temperatura base'],
  [/_temperature_unit$/,'Thermometer unit','Unit\u00e0 del termometro'],
  [/_sound_enabled$/,'Sound enabled','Segnale acustico attivo'],
  [/_muted$/,'Sound muted','Segnale acustico disattivato'],
  [/_display_light_command$/,'Display brightness','Luminosit\u00e0 display'],
  [/_battery_raw_level$/,'Battery level (raw)','Livello batteria (grezzo)',true],
  [/_battery_low_candidate$/,'Possible low battery','Possibile batteria scarica',true],
  [/_active_transport$/,'Active connection','Connessione attiva',true],
  [/_ble_connected$/,'Bluetooth connected','Bluetooth connesso',true],
  [/_wi_?fi_connected$/,'Wi-Fi connected','Wi-Fi connesso',true],
  [/_transport_mode$/,'Connection mode','Modalit\u00e0 di connessione',true],
  [/_request_snapshot$/,'Request device readings','Richiedi letture al dispositivo',true],
  [/_target_high_command$/,'Set physical upper limit','Imposta limite superiore fisico'],
  [/_advance_command$/,'Early warning setting','Preavviso del termometro',true],
  [/_calibration_command$/,'Probe calibration','Calibrazione sonda',true],
];
export function physicalRows(hass,device,t){
  const states=hass?.states||{};
  const buckets={device:[],advanced:[]}, probes={};
  const add=(groups,id,en,it,advanced=false)=>{
    if(!states[id])return;
    groups[advanced?'advanced':'device'].push({entity:id,name:t(en,it)});
  };
  const tagged=(groups,id)=>{
    if(!states[id])return;
    const tag=tags.find(([match])=>match.test(id));
    if(tag)add(groups,id,...tag.slice(1));
    else {
      // Do not guess what an arbitrarily renamed writable control does.
      const label=states[id].attributes?.friendly_name||id.split('.').pop().replace(/_/g,' ');
      add(groups,id,label,label,true);
    }
  };
  for(const id of device.inspection||[])tagged(buckets,id);
  for(const row of device.layout){
    const groups={device:[],advanced:[]};probes[row.id]=groups;
    add(groups,row.entity,device.model==='int14_bw'?'Food temperature':'Temperature',device.model==='int14_bw'?'Temperatura al cuore':'Temperatura');
    add(groups,row.ambient_entity,'Ambient temperature','Temperatura ambiente');
    add(groups,row.target_entity,'Reported physical upper limit','Limite superiore letto dal termometro');
    add(groups,row.battery_entity,'Probe battery','Batteria sonda');
    for(const id of row.control_entities||[])tagged(groups,id);
  }
  return {...buckets,probes};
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
