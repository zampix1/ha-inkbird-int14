import {escape as e, selectedDevice, formatTemperature as temp,displayTemperature,celsiusTemperature,displayTemperatureDelta,celsiusTemperatureDelta,historyTracks,pointLabel,foodPolicies,foodValue,archiveFoodLabel,archiveFoodStats,archiveMatches,historyDrafts,historyChunks,writeHistory} from './inkbird-cook-session.mjs?v=1.4.1';
import {cookingStyle, renderCooking, openCookingDraft, bindCooking, dishRow, dishLive, alarmFields} from './inkbird-cooking.mjs?v=1.4.1';
import {physicalRows,prealarmChoices,prealarmControl,prealarmReady,writePrealarm,testsView} from './inkbird-cook-equipment.mjs?v=1.4.1';
import {renderPresets,bindPresets} from './inkbird-cook-presets.mjs?v=1.4.1';
import {groupedHistory} from './inkbird-cook-session.mjs?v=1.4.1';

const style = `
:host{display:block;color:var(--primary-text-color);font:14px system-ui;letter-spacing:0;max-width:1400px;margin:0 auto;padding:12px 20px 28px}
*{box-sizing:border-box}button,input,select{font:inherit;letter-spacing:0;color:inherit}
button{cursor:pointer;background:var(--secondary-background-color,#eee);border:1px solid var(--divider-color,#ccc);border-radius:6px;min-height:42px;padding:8px 12px}
button:hover{border-color:var(--primary-color)}button:disabled{opacity:.5;cursor:default}button.primary{background:var(--primary-color);color:var(--text-primary-color,#fff)}
ha-icon{--mdc-icon-size:20px;vertical-align:middle}.icon{width:42px;padding:8px;flex:none}
input,select{background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#ccc);border-radius:5px;padding:10px;min-width:0;max-width:100%;min-height:42px}
input[type=checkbox]{accent-color:var(--primary-color);width:22px;min-height:22px;height:22px}input[type=number]{width:100px}
label{display:flex;gap:8px;align-items:center;flex-wrap:wrap}label.field{align-items:flex-start;flex-direction:column;gap:5px}.field input{width:100%}
h1{font-size:24px;margin:0}h2{font-size:18px;margin:0}h3{font-size:16px;margin:0}p{margin:8px 0;line-height:1.5}.muted,small{color:var(--secondary-text-color);line-height:1.5}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 0 18px;border-bottom:1px solid var(--divider-color)}
.toolbar,.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.toolbar select{max-width:100%;flex:1;min-width:190px}.toolbar{margin:18px 0}
.overview{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.overview button{font-size:13px;text-align:left}.overview .chosen{border:2px solid var(--primary-color)}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:18px 0}
article{background:var(--ha-card-background,var(--card-background-color,#fff));border:1px solid var(--divider-color);border-radius:8px;padding:18px;min-width:0;overflow-wrap:anywhere}
.status{font-size:13px;font-weight:600;color:var(--probe-color)}
.probe-card{border-top:3px solid var(--probe-color)}.probe-tag{color:var(--probe-color);font-weight:700;margin-right:8px}
.instrument{display:grid;grid-template-columns:30px 144px minmax(0,1fr);gap:14px;align-items:center;min-height:170px;margin:8px 0}.probe-figure{width:30px;height:166px;display:block;margin:auto}
.dial{position:relative;width:136px;height:136px;margin:auto}.dial svg{width:100%;height:100%;display:block}.dial-label{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px}.dial-label strong{font:650 27px ui-monospace,monospace;white-space:nowrap}.dial-label small{font:13px system-ui}.dial-label span{font-size:12px;color:var(--secondary-text-color)}
.metrics{display:grid;gap:7px;font-size:14px;min-width:0}.metrics div{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}.metrics b{font-weight:600}.metrics small{font-size:12px}
.spark{display:block;width:100%;height:64px;margin:8px 0}.spark-empty{height:64px;display:flex;align-items:center;font-size:12px;color:var(--secondary-text-color);border-bottom:1px solid var(--divider-color)}
.probe-settings{border-top:1px solid var(--divider-color);padding-top:10px;margin-top:12px}.probe-settings summary{cursor:pointer;min-height:32px;color:var(--secondary-text-color)}.probe-settings .settings{padding-top:12px}.custom-preset{border-left:3px solid var(--primary-color);padding:12px;display:grid;gap:12px;background:var(--secondary-background-color)}
.settings{display:grid;gap:14px}.error{border-left:4px solid var(--error-color,#c33);padding:12px;margin:12px 0;overflow-wrap:anywhere}
.session{display:flex;justify-content:space-between;gap:12px;align-items:end;flex-wrap:wrap;padding:16px 0;border-bottom:1px solid var(--divider-color)}.session .field{flex:1;min-width:180px}
.history{width:100%;border-collapse:collapse;margin:16px 0}.history td,.history th{padding:12px 8px;border-bottom:1px solid var(--divider-color);text-align:left;overflow-wrap:anywhere}.history button{text-align:left}
canvas{display:block;width:100%;height:260px}.legend{display:flex;gap:12px;flex-wrap:wrap;margin:8px 0}.legend span{border-bottom:3px solid var(--line);padding:3px}
.split{display:flex;justify-content:space-between;gap:8px;align-items:center}.split>*{min-width:0}.event{padding:8px 0;border-bottom:1px solid var(--divider-color)}
.delivery{display:grid;gap:5px;margin:8px 0;font-size:12px}.delivery .failed{color:var(--error-color,#b32b2b)}.device-detail{padding:20px 0;border-bottom:1px solid var(--divider-color)}.native-device{margin:16px 0}.stall-progress{font-size:12px;margin:6px 0}.alarm-options{margin-top:12px;border-top:1px solid var(--divider-color);padding-top:10px}.alarm-options summary{min-height:32px;cursor:pointer}.alarm-options .settings{margin-top:10px}
@media(max-width:760px){.grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:550px){h1{font-size:22px}.history th:nth-child(3),.history td:nth-child(3){display:none}.session button{flex:1}.grid{gap:10px}article{padding:14px}.instrument{grid-template-columns:26px 128px minmax(0,1fr);gap:9px}.dial{width:124px;height:124px}.metrics{font-size:13px;gap:6px}}
@media(max-width:360px){:host{padding-left:10px;padding-right:10px}.instrument{grid-template-columns:24px 120px minmax(0,1fr);gap:6px}.dial{width:116px;height:116px}.metrics div{display:block}.metrics b{display:block}}
.test-results{max-width:940px;margin:auto}.test-results summary,.device-detail summary,[data-section=native]>summary{cursor:pointer;min-height:44px;padding:10px 0;overflow-wrap:anywhere}.test-results button,.toolbar label{max-width:100%;overflow-wrap:anywhere}.test-results h3{margin-top:16px}.toolbar label select{width:100%;min-width:0}.toolbar label{flex:1;min-width:0}.native-device:empty{margin:0}
.mobile-destinations{display:none}@media(max-width:550px){.mobile-destinations{display:flex;align-items:center;justify-content:space-between;width:100%;gap:8px}.mobile-destinations a{display:inline-flex;align-items:center;min-height:44px;color:var(--primary-color)}.mobile-destinations a:last-child{justify-content:center;min-width:44px}}
`;

class CookPanel extends HTMLElement {
  constructor(){super();this.attachShadow({mode:'open'});this.data={devices:[],history:[]};this.view='';this.error='';this.busy=false;this.alive=false;}
  setConfig(config){this.config=config;this.render();}
  set hass(value){this._hass=value;const language=value.states['input_select.bbq_language']?.state,backend=value.states['sensor.inkbird_cook_control']?.state;const prefs=['input_select.inkbird_unit','input_select.bbq_accent','input_select.bbq_style','input_number.bbq_graph_max'].map(k=>value.states[k]?.state).join('|');if(language!==this.language||backend!==this.backendStatus||prefs!==this.prefs){this.language=language;this.backendStatus=backend;this.prefs=prefs;this.render();}if(this.isConnected)this.connect();}
  getCardSize(){return 8;}
  connectedCallback(){this.alive=true;this.connect();this.clock=setInterval(()=>this.render(),5000);}
  disconnectedCallback(){this.alive=false;this.unsubscribe?.();this.unsubscribe=null;this.connection=null;this.resize?.disconnect();clearInterval(this.clock);}
  t(en,it){return this.language==='Italiano'?it:en;}
  get pageTitle(){return this.config?.presets?this.t('Preset library','Libreria preset'):this.config?.device?this.t('Physical thermometers','Termometri fisici'):this.config?.test?this.t('Notification tests','Prove degli avvisi'):this.config?.history?this.t('Cooking history','Storico cotture'):this.t('Cooks and Home Assistant alerts','Cotture e avvisi Home Assistant');}
  get unit(){return this._hass?.states['input_select.inkbird_unit']?.state?.includes('F')?'F':'C';}
  temp(value){return temp(value,this.unit);}
  stallValue(field,value){const converted=field==='rate'?celsiusTemperatureDelta(Number(value),this.unit):field==='min_temp'?celsiusTemperature(Number(value),this.unit):Number(value);return Math.round(converted*10000)/10000;}
  effective(c){return {...c,fresh:c.fresh&&(!c.epoch||Date.now()/1000-c.epoch<=120)};}
  async connect(){
    if(!this._hass||this.connection===this._hass.connection)return;
    this.unsubscribe?.();this.connection=this._hass.connection;
    try{
      const unsubscribe=await this.connection.subscribeMessage(data=>{this.data=data;this.render();const row=data.history.find(r=>r.id===this.historyId);if(row&&this.history&&`${row.sample_count}:${row.ended}`!==this.historyStamp)this.refreshHistory();},{type:'inkbird_cook_control/subscribe'});
      if(!this.alive){unsubscribe();return;}this.unsubscribe=unsubscribe;
      this.error='';this.render();
    }catch(err){this.connection=null;this.error=this.t('Cook Control backend is unavailable. Check installation and administrator access.','Backend Cook Control non disponibile. Controlla installazione e accesso amministratore.');this.render();}
  }
  call(action,payload={}){return this._hass.callWS({type:'inkbird_cook_control/command',action,payload});}
  async act(action,payload){
    this.busy=true;this.error='';
    try{
      this.data=await this.call(action,payload);
    }
    catch(err){this.error=err.message||String(err);}
    finally{this.busy=false;this.render();}
  }
  selected(){
    let stored='';try{stored=localStorage.getItem(`inkbird-cook-view:${this._hass?.user?.id||'local'}`)||'';}catch{}
    return selectedDevice(this.data.devices,this.view||stored||this.data.initial_device);
  }
  select(id){this.view=id;try{localStorage.setItem(`inkbird-cook-view:${this._hass?.user?.id||'local'}`,id);}catch{}this.render(true);}
  channelName(device,layout,config){
    if(config.name!==layout.name)return config.name;
    return device.model!=='iht2pb'?`${this.t('Probe','Sonda')} ${layout.id}`:[this.t('Built-in tip','Punta integrata'),this.t('External 1','Esterna 1'),this.t('External 2','Esterna 2')][Number(layout.id)-1];
  }
  render(force=false){
    if(!this.config)return;
    const d=this.selected();
    if(!force && this.cookingPage && this.shadowRoot.activeElement?.closest('.cook-form'))return;
    if(!force&&!this.cookingPage&&this.shadowRoot.activeElement?.matches('input:not([type=checkbox]),select')){if(d&&!this.config.presets)this.refreshLive(d);return;}
    const rows=this.config.device&&d?physicalRows(this._hass,d,(en,it)=>this.t(en,it)):null;
    const physicalStamp=rows?JSON.stringify([d.id,this.unit,this.language,this.backendStatus,this.data.devices.map(x=>[x.id,x.alias]),rows,d.layout.map(l=>prealarmControl(this._hass,d,l))]):null;
    if(!force&&rows&&physicalStamp===this.physicalStamp&&this.shadowRoot.querySelector('.native-device')){this.refreshLive(d);this.shadowRoot.querySelectorAll('hui-entities-card').forEach(card=>{card.hass=this._hass;});return;}
    this.physicalStamp=physicalStamp;
    this.renderedDevice=d?.id;
    this.openCards=new Set([...this.shadowRoot.querySelectorAll('details[open]')].map(el=>`${el.closest('[data-channel]')?.dataset.channel}:${el.dataset.section}`));
    this.shadowRoot.innerHTML=`<style>${style}${this.cookingPage?cookingStyle:''}</style><header>${this.config.test?`<h2>${e(this.pageTitle)}</h2>`:`<h1>${e(this.pageTitle)}</h1>`}<ha-icon icon="${this.config.presets?'mdi:book-open-variant':this.config.device?'mdi:thermometer-probe':'mdi:grill'}"></ha-icon>${this.cookingPage?`<nav class="mobile-destinations" aria-label="${this.t('Dashboard','Plancia')}"><a href="probes">${this.t('Physical thermometers','Termometri fisici')}</a><a href="settings" title="${this.t('Settings','Impostazioni')}" aria-label="${this.t('Settings','Impostazioni')}"><ha-icon icon="mdi:cog-outline"></ha-icon></a></nav>`:''}</header>
      <div id="live-error">${this.error?`<div class="error" role="alert">${e(this.error)}</div>`:''}</div>
      ${this.backendStatus!=='active'?`<div class="error" role="alert">${this.t('Cook Control backend is not active. Alerts are not being processed.','Il backend Cook Control non e attivo. Gli avvisi non vengono elaborati.')}</div>`:''}
      ${this.cookingPage?this.renderCook():this.config.presets?renderPresets(this):this.config.test?this.renderTests():this.config.history?this.renderHistory():d?this.renderDevice(d):`<p>${this.t('Waiting for registered INT-14-BW and IHT-2PB thermometers.','In attesa dei termometri INT-14-BW e IHT-2PB registrati.')}</p>`}`;
    const transparent=this._hass?.states['input_select.bbq_style']?.state==='Transparent';
    if(transparent)this.shadowRoot.querySelectorAll('article').forEach(el=>el.style.background='transparent');
    this.accent=({Ember:'#b85a27',Blue:'#2f7ce0',Green:'#34b56a',Purple:'#8a5cf0',Red:'#e0483a',Teal:'#1fb6b0'})[this._hass?.states['input_select.bbq_accent']?.state]||'#b85a27';
    if(this.config.presets){bindPresets(this);return;}
    if(this.cookingPage){bindCooking(this);return;}
    this.bind(d);
    if(this.config.device&&d)this.mountNative(d,rows);
    if(this.config.history&&(this.groupHistory||this.history))this.draw(this.groupHistory?.plot||this.history);
    else if(d?.recent?.length)this.draw({summary:{layout:d.layout},samples:d.recent});
  }
  get cookingPage(){return this.config && !this.config.device && !this.config.history && !this.config.presets && !this.config.test;}
  openDraft(seed){openCookingDraft(this,seed);}
  renderCook(){return renderCooking(this);}
  renderChannel(d,layout){return dishRow(this,d,layout);}
  renderLive(d,layout){return dishLive(this,d,layout);}
  renderAlarmOptions(draft){return alarmFields(this,draft);}
  renderConnection(d){
    const epochs=(d.epochs||[]).map(k=>Number(this._hass?.states[k]?.state)).filter(v=>Number.isFinite(v)&&v>0);
    const age=epochs.length?Math.max(0,Math.floor(Date.now()/1000-Math.max(...epochs))):null;
    const transport=(d.inspection||[]).find(k=>k.endsWith('_active_transport'));
    const base=(d.inspection||[]).find(k=>k.endsWith('_base_battery'));
    const raw=d.battery_raw_entity;
    const battery=this._hass?.states[base||raw]?.state;
    const source=transport?this._hass?.states[transport]?.state:d.model==='iht2pb'?'ble':null;
    const link=({ble:'Bluetooth',lan:this.t('Local network','Rete locale')})[source?.toLowerCase()]||source;
    const batteryText=battery!==undefined&&battery!==''&&Number.isFinite(Number(battery))?e(battery)+(base?'%':''):'\u2014';
    return `<p class="muted">${e(link&&!['unavailable','unknown'].includes(link)?link:this.t('Connection unknown','Connessione non nota'))} &middot; ${age===null?this.t('No local packet','Nessun pacchetto locale'):age+' s '+this.t('ago','fa')}${base||raw?' &middot; '+(base?this.t('Base battery','Batteria base'):this.t('Battery level','Livello batteria'))+': '+batteryText:''}</p>`;
  }
  renderDevice(d){
    const t=(en,it)=>this.t(en,it);
    const hasControls=d.model==='int14_bw' && (d.layout.some(row=>row.control_entities?.length) ||
      (d.inspection||[]).some(id=>/^(button|number|select)\./.test(id)));
    const lead=l=>{
      const current=prealarmControl(this._hass,d,l);
      if(!current)return '';
      const choices=prealarmChoices(t,this.unit), known=choices.some(([v])=>v===current.raw);
      const placeholder=known?'':`<option value="" selected disabled>${current.raw===null?t('Unavailable','Non disponibile'):t('Nonstandard device value','Valore non standard della base')}</option>`;
      const ready=prealarmReady(this._hass,d);
      return `<label class="field">${t('Thermometer: warn me before the target','Termometro: avvisami prima dell’obiettivo')}<select data-prealarm="${e(l.id)}" ${!ready||this.leadPending?'disabled':''}>${placeholder}${choices.map(([v,label])=>`<option value="${v}" ${v===current.raw?'selected':''}>${e(label)}</option>`).join('')}</select></label>${current.raw!==null&&!ready?'<small>'+t('Waiting for the other probe values.','In attesa dei valori delle altre sonde.')+'</small>':''}`;
    };
    return `<div class="toolbar"><label>${t('Thermometer','Termometro')} <select id="device">${this.data.devices.map(x=>`<option value="${e(x.id)}" ${x.id===d.id?'selected':''}>${e(x.alias)}</option>`).join('')}</select></label><button class="icon" id="rename" title="${t('Rename thermometer','Rinomina termometro')}" aria-label="${t('Rename thermometer','Rinomina termometro')}"><ha-icon icon="mdi:pencil-outline"></ha-icon></button></div>
      <h2>${e(d.alias)}</h2><p>${hasControls?t('Thermometer settings. Set cooking alerts in Cooks (HA).','Impostazioni del termometro. Gli avvisi si regolano in Cotture (HA).'):t('Read-only. Set cooking alerts in Cooks (HA).','Sola lettura. Gli avvisi si regolano in Cotture (HA).')}</p>
      <div class="connection-live">${this.renderConnection(d)}</div><div class="native-device"></div>
      <div class="grid">${d.layout.map(layout=>`<section class="device-detail" data-channel="${e(layout.id)}"><h3>${e(this.channelName(d,layout,{name:layout.name}))}</h3><div data-native-channel="${e(layout.id)}"></div>${lead(layout)}</section>`).join('')}</div>`;
  }
  renderTests(){return testsView(this.data,(en,it)=>this.t(en,it),this.openCards,this.busy);}
  async mountNative(d,rows){
    const hosts=[['.native-device',rows.device]];
    for(const layout of d.layout)hosts.push([`[data-native-channel="${layout.id}"]`,rows.probes[layout.id]]);
    // Capture hosts before awaiting helpers: a quick device switch must not mount stale controls.
    const mounts=hosts.map(([selector,entities])=>[this.shadowRoot.querySelector(selector),entities]).filter(([host,entities])=>host&&entities.length);
    let helpers;
    try{helpers=await window.loadCardHelpers?.();}catch{/* Fall back to the registered native card. */}
    for(const [host,entities] of mounts){
      if(!host.isConnected)continue;
      try{
        const config={type:'entities',show_header_toggle:false,entities};
        const card=helpers?helpers.createCardElement(config):document.createElement('hui-entities-card');
        if(!helpers)card.setConfig(config);
        card.hass=this._hass;host.append(card);
      }catch{host.textContent=this.t('Native controls unavailable. Reload the dashboard.','Controlli nativi non disponibili. Ricarica la plancia.');}
    }
  }
  refreshLive(d){
    const connection=this.shadowRoot.querySelector('.connection-live');if(connection)connection.innerHTML=this.renderConnection(d);
    const error=this.shadowRoot.querySelector('#live-error');if(error)error.innerHTML=this.error?`<div class="error" role="alert">${e(this.error)}</div>`:'';
    if(!this.config.history&&d.recent?.length)this.draw({summary:{layout:d.layout},samples:d.recent});
  }
  renderHistory(){
    const t=(en,it)=>this.t(en,it);
    const filters=this.historyFilters||{}, inputs=this.historyFilterInputs||filters;
    const groups=(this.data.cook_groups||[]).filter(g=>g.ended!=null), groupIds=new Set(groups.flatMap(g=>g.members.map(m=>m.session)));
    const archive=this.data.history.filter(r=>r.ended!=null), rows=archive.filter(r=>!groupIds.has(r.id)&&archiveMatches(r,filters));
    const matchesGroup=groups.filter(g=>g.members.some(m=>archiveMatches({name:g.name, device_id:m.device_id,
      started:g.started,ended:g.ended,dishes:[m]},filters)));
    const finished=this.data.history.filter(r=>r.ended==null).flatMap(r=>(r.dishes||[]).flatMap((d,i)=>
      d.ended==null?[]:[{r,d,i}]));
    const dishes=finished.filter(({r,d})=>archiveMatches({name:r.name,device_id:r.device_id,
      started:d.started,ended:d.ended,dishes:[d]},filters)).sort((a,b)=>b.d.ended-a.d.ended);
    const devices=new Map([...archive,...finished.map(x=>x.r)].map(r=>[r.device_id,r.device_name]));
    const date=at=>new Date(at*1000).toLocaleString(this.language==='Italiano'?'it-IT':undefined,{dateStyle:'medium',timeStyle:'short'});
    const duration=r=>{
      const mins=Math.max(0,Math.floor((r.ended-r.started)/60));
      return `${Math.floor(mins/60)} h ${mins%60} min`;
    };
    const outcome=value=>value==='expired'?t('Expired','Scaduta'):value==='finished'?t('Finished','Terminata'):t('Outcome not recorded','Esito non registrato');
    const bandText=b=>b?.mode==='target'&&Number.isFinite(b.target)?this.temp(b.target)+(Number.isFinite(b.tolerance)?
      ' &plusmn; '+displayTemperatureDelta(b.tolerance,this.unit).toFixed(1)+' &deg;'+this.unit:''):
      !Number.isFinite(b?.high)?'':b.low==null?'&le; '+this.temp(b.high):this.temp(b.low)+' &ndash; '+this.temp(b.high);
    const dishLimits=d=>{
      const food=archiveFoodLabel(d.food_sensor,t);
      const bandLabel=d.band?.source==='ambient'?pointLabel('ambient',t):t('Chamber (dedicated probe)','Camera (sonda dedicata)');
      const limits=d.band?[bandLabel+': '+bandText(d.band)]:
        d.target>0?[(food||t('Food target','Obiettivo al cuore'))+': '+this.temp(d.target)]:food?[food]:[];
      const stats=archiveFoodStats(d.food_stats,this.unit,t);
      if(stats)limits.push(stats);
      if(d.chamber_band)limits.push(pointLabel('ambient',t)+': '+bandText(d.chamber_band));
      return limits.length?' &middot; '+limits.join(' &middot; '):'';
    };
    const groupRows=matchesGroup.map(g=>
      '<div class="archive-result"><button data-history-group-open="'+e(g.id)+'" aria-pressed="'+(this.groupHistory?.group.id===g.id)+'">'+e(g.name)+
      '</button><div>'+e(g.members.map(m=>m.name).join(', '))+'</div><div>'+e(date(g.started))+'<small>'+duration(g)+'</small></div></div>').join('');
    const list=`<h2>${t('Cooking archive','Archivio cotture')}</h2>
      <form data-history-filters class="archive-filters">
      <label class="field">${t('Food or title','Pietanza o titolo')}<input type="search" name="food" value="${e(inputs.food)}"></label>
      <label class="field">${t('Thermometer','Termometro')}<select name="device"><option value="">${t('All','Tutti')}</option>${[...devices].map(([id,name])=>`<option value="${e(id)}" ${id===inputs.device?'selected':''}>${e(name)}</option>`).join('')}</select></label>
      <label class="field">${t('Started from','Inizio dal')}<input type="date" name="from" value="${e(inputs.from)}"></label>
      <label class="field">${t('Through','Al')}<input type="date" name="to" value="${e(inputs.to)}"></label>
      <div class="row"><button type="submit"><ha-icon icon="mdi:filter-outline"></ha-icon> ${t('Filter','Filtra')}</button><button type="reset" title="${t('Clear filters','Azzera filtri')}" aria-label="${t('Clear filters','Azzera filtri')}"><ha-icon icon="mdi:filter-remove-outline"></ha-icon></button></div></form>
      <p role="status">${t('Results','Risultati')}: ${rows.length+dishes.length+matchesGroup.length}</p>
      ${dishes.length?`<h3>${t('Finished dishes in open cooks','Pietanze gi\u00e0 concluse in eventi ancora aperti')}</h3>${dishes.map(({r,d,i})=>{
        return `<div class="archive-result"><div><strong>${e(d.name)}</strong><small>${e(d.cook_name||r.name)} &middot; ${e(r.device_name)} &middot; ${t('Probe','Sonda')} ${e(d.channel)}</small></div>
          <div><time datetime="${new Date(d.started*1000).toISOString()}">${e(date(d.started))}</time> &ndash; <time datetime="${new Date(d.ended*1000).toISOString()}">${e(date(d.ended))}</time>
          <small>${duration(d)} &middot; ${outcome(d.outcome)}${dishLimits(d)}</small></div>
          <button data-history-finished="${e(r.id)}" data-index="${i}"><ha-icon icon="mdi:content-copy"></ha-icon> ${t('Reuse dish','Riutilizza pietanza')}</button></div>`;
      }).join('')}` : ''}
      <h3>${t('Archived cooks','Eventi archiviati')}</h3>${groupRows}${rows.map(r=>{
        const foods=[...new Set((r.dishes?.length?r.dishes:r.layout||[]).map(d=>d.name).filter(Boolean))].join(', ');
        return `<div class="archive-result"><button data-history="${e(r.id)}" aria-pressed="${this.historyId===r.id}">${e(r.name)}</button><div>${e(foods)}<small>${e(r.device_name)}</small></div><div><time datetime="${new Date(r.started*1000).toISOString()}">${e(date(r.started))}</time><small>${duration(r)} &middot; ${outcome(r.outcome)}</small></div></div>`;
      }).join('') || (!matchesGroup.length?`<p>${t('No matching archived cooks.','Nessuna cottura archiviata corrispondente.')}</p>`:'')}`;
    const style=`<style>.archive-filters,.archive-result{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));align-items:end;gap:8px;margin:12px 0}.archive-filters select{width:100%}.archive-result{align-items:center;border-bottom:1px solid var(--divider-color);padding:8px 0;overflow-wrap:anywhere}.archive-result small{display:block}.archive-result button{text-align:left;overflow-wrap:anywhere}.archive-detail{margin:20px 0;overflow-wrap:anywhere}.archive-detail .row{margin:10px 0}@media(max-width:550px){.archive-result{grid-template-columns:1fr}.archive-result button{justify-self:start}}</style>`;
    const h=this.history;
    if(this.groupHistory){
      const {group:g,plot,sources}=this.groupHistory;
      const cookEvents=[...sources.values()].flatMap(source=>source.events||[])
        .filter(event=>['preparation_early','preparation_target','band_high','band_low','chamber_offline'].includes(event.notice?.kind) ||
          ['probe_outside_food','probe_in_food'].includes(event.kind)).sort((a,b)=>a.at-b.at).slice(-60);
      return style+list+'<section class="archive-detail"><h2>'+e(g.name)+'</h2><p>'+e(date(g.started))+' &middot; '+duration(g)+
        '</p>'+Object.values(g.dishes||{}).map(d=>'<div class="event"><strong>'+e(d.name)+'</strong> &middot; '+e(date(d.ended))+'</div>').join('')+
        '<div class="legend">'+plot.tracks.map(track=>'<span style="--line:'+track.color+';border-bottom-style:'+
        (track.group==='chamber'?'dashed':'solid')+'">'+e(track.name+' · '+track.device_name)+' '+e(t('P','Sonda')+' '+track.channel)+'</span>').join('')+
        '</div><canvas aria-label="'+e(t('Cook temperatures','Temperature della cottura'))+'" role="img"></canvas><small>'+
        t('Solid: food. Dashed: chamber. Gaps: no fresh reading or probe out of food.','Continua: cuore. Tratteggio: camera. Vuoti: lettura non recente o sonda sfilata.')+
        '</small><h3>'+t('Phases','Fasi')+'</h3>'+g.phases.map(phase=>'<div class="event">'+
          e(date(phase.at)+' · '+phase.name+(phase.target?' · '+t('Food','Cuore')+': '+this.temp(phase.target):'')+
            Object.entries(phase.dishes||{}).map(([id,rule])=>' · '+(g.dishes?.[id]?.name||id)+': '+this.temp(rule.target)).join('')+
            (phase.band?' · '+t('Chamber','Camera')+': '+this.temp(phase.band.low)+' – '+this.temp(phase.band.high):''))+'</div>').join('')+
        (g.checkpoints||[]).map(c=>'<div class="event">'+e(date(c.at)+' · '+c.message+(c.missed?' · '+t('Not sent','Non inviato') : ''))+'</div>').join('')+
        (cookEvents.length?'<h3>'+t('Recording events','Eventi della cottura')+'</h3>'+cookEvents.map(x=>
          '<div class="event"><small>'+e(date(x.at))+'</small> &middot; '+this.eventText(x)+'</div>').join(''):'')+
        '<h3>'+t('Individual recordings and exports','Registrazioni ed esportazione per termometro')+'</h3><div class="row">'+
        [...sources].map(([id,a])=>'<button data-history="'+e(id)+'">'+e(a.summary.device_name)+'</button>').join('')+'</div></section>';
    }
    if(!h)return style+list+(this.historyLoading?`<p role="status">${t('Loading archive&hellip;','Caricamento archivio&hellip;')}</p>`:'');
    const s=archive.find(r=>r.id===h.summary.id)||h.summary;
    const drafts=historyDrafts(s,h.reuseSamples||h.samples), pages=Math.ceil(h.total_samples/1000);
    const tracks=historyTracks(h);
    const legend=['food','chamber'].map(group=>{
      const members=tracks.filter(track=>track.group===group);
      if(!members.length)return '';
      return `<div data-history-group="${group}"><strong>${group==='food'?t('Food','Pietanza'):t('Chamber','Camera')}</strong><div class="legend">${members.map(track=>{
        const probe=(s.layout||[]).find(l=>String(l.id)===track.channel);
        const name=probe?.name&&probe.name!==`Probe ${track.channel}`?' ('+e(probe.name)+')':'';
        return `<span style="--line:${track.color};border-bottom-style:${group==='chamber'?'dashed':'solid'}">${t('Probe','Sonda')} ${e(track.channel)}${name} &middot; ${pointLabel(track.id,t)}: ${this.temp(track.points.at(-1)?.y)}</span>`;
      }).join('')}</div></div>`;
    }).join('');
    const recorded=Object.entries(h.samples.at(-1)?.channels||{}).flatMap(([channel,c])=>{
      const policy=foodPolicies.includes(c.food_sensor)?archiveFoodLabel(c.food_sensor,t):'';
      const stats=archiveFoodStats(c.food_stats,this.unit,t);
      if(!policy&&!stats)return [];
      const value=policy?policy+': '+foodValue(c.temperature,this.unit):'';
      return [`<div data-history-policy><strong>${t('Probe','Sonda')} ${e(channel)}</strong> &middot; ${[value,stats].filter(Boolean).map(e).join(' &middot; ')}</div>`];
    }).join('');
    const p=h.pageIndex;
    return style+list+`<section class="archive-detail"><h2>${e(s.name)}</h2><p>${e(date(s.started))} &middot; ${duration(s)} &middot; ${outcome(s.outcome)}</p>
      ${(s.dishes||[]).map(d=>`<div>${e(d.name)} &middot; ${t('Probe','Sonda')} ${e(d.channel)} &middot; ${duration(d)} &middot; ${outcome(d.outcome)}${dishLimits(d)}</div>`).join('')}
      <div class="row"><button data-history-rename><ha-icon icon="mdi:pencil-outline"></ha-icon> ${t('Edit title','Modifica titolo')}</button>
      ${['csv','json'].map(f=>`<button data-export="${f}" ${this.historyExporting?'disabled':''}><ha-icon icon="mdi:download"></ha-icon> ${f.toUpperCase()}</button>`).join('')}</div>
      <div class="row">${drafts.length>1?`<label>${t('Dish','Pietanza')} <select data-history-dish>${drafts.map((d,i)=>`<option value="${i}" ${i===this.historyDish?'selected':''}>${e(d.name)} (${t('probe','sonda')} ${e(d.channel)})</option>`).join('')}</select></label>`:''}<button data-history-reuse><ha-icon icon="mdi:content-copy"></ha-icon> ${t('Reuse as a new cook','Riutilizza come nuova cottura')}</button></div>
      <h3>${t('Temperatures','Temperature')}</h3>
      <div class="row"><button data-history-page="" ${p==null?'disabled':''}>${t('Overview','Panoramica')}</button>
      ${pages?`<form data-history-jump class="row"><label>${t('Sample page','Pagina campioni')} <input name="page" type="number" min="1" max="${pages}" required value="${(p??0)+1}"> / ${pages}</label><button>${t('Open','Apri')}</button></form>`:''}</div>
      <small>${p==null&&h.total_samples>h.samples.length?t('Sampled overview','Panoramica campionata')+': ':''}${h.samples.length} / ${h.total_samples} ${t('samples','campioni')}</small>
      ${legend||recorded?`<h4>${t('Last sample shown','Ultimo campione visualizzato')}</h4>${legend}${recorded}`:''}
      <canvas aria-label="${t('Recorded temperatures','Temperature registrate')}" role="img"></canvas><small>${t('Solid: food. Dashed: chamber. Gaps: no fresh reading.','Linea continua: cuore. Tratteggio: camera. Vuoti: nessuna lettura recente.')}</small>
      <h3>${t('Latest events','Ultimi eventi')} (${h.events.length} / ${h.total_events})</h3>${[...h.events].reverse().map(v=>`<div class="event"><small>${e(date(v.at))}</small> &middot; ${this.eventText(v)}</div>`).join('')}</section>`;
  }
  eventText(event){
    const labels={settings:this.t('Probe settings saved','Impostazioni sonda salvate'),finished:this.t('Cook finished','Cottura terminata'),alert:this.t('Alarm generated','Allarme generato'),notification_result:this.t('Notification result','Esito avviso'),rest:this.t('Rest timer started','Timer riposo avviato'),snooze:this.t('Reminder postponed','Promemoria rinviato'),dismiss:this.t('Reminders cancelled','Promemoria annullati'),reminder_expired:this.t('Reminder expired','Promemoria scaduto')};
    Object.assign(labels,{probe_outside_food:this.t('Probe taken out of food','Sonda sfilata'),
      probe_in_food:this.t('Probe back in food','Sonda reinserita'),cook_phase:this.t('Manual phase change','Cambio fase manuale'),
      cook_group:this.t('Multi-probe assignment','Assegnazione multisonda')});
    const parts=[labels[event.kind]||event.kind];
    if(event.kind==='cook_phase' && event.name)parts.push(event.name);
    if(event.kind==='alert'&&event.notice){
      const n=event.notice,t=(en,it)=>this.t(en,it);
      const kind={target:t('Food target reached','Obiettivo al cuore raggiunto'),early:t('Food early warning','Preavviso al cuore'),
        chamber_high:t('Chamber above limit','Camera sopra limite'),chamber_low:t('Chamber below limit','Camera sotto limite'),
        band_high:t('Above monitored range','Sopra intervallo monitorato'),band_low:t('Below monitored range','Sotto intervallo monitorato'),
        checkpoint:t('Cook reminder','Promemoria di cottura'),chamber_offline:t('Chamber probe offline','Sonda camera non aggiornata'),
        preparation_early:t('Preparation early alert','Preavviso pietanza'),preparation_target:t('All assigned probes reached target','Obiettivo su tutte le sonde assegnate')}[n.kind];
      if(kind){
        parts.push(kind);
        if(n.kind==='checkpoint' && n.message)parts.push(n.message);
        if(['preparation_early','preparation_target'].includes(n.kind))parts.push(n.name);
        const food=['target','early'].includes(n.kind), policy=food && foodPolicies.includes(n.food_sensor);
        if(food && archiveFoodLabel(n.food_sensor,t))parts.push(archiveFoodLabel(n.food_sensor,t));
        if(Number.isFinite(n.temperature))parts.push(policy?foodValue(n.temperature,this.unit):this.temp(n.temperature));
        const coverage=food?archiveFoodStats(n.food_stats,this.unit,t):'';
        if(coverage)parts.push(coverage);
      }
    }
    if(event.channel){const layout=this.history?.summary?.layout?.find(c=>c.id===event.channel);parts.push(layout?.name||this.t('Probe','Sonda')+' '+event.channel);}
    if(event.settings){const s=event.settings;if(s.name)parts.push(s.name);const food=archiveFoodLabel(s.food_sensor,(en,it)=>this.t(en,it));if(food)parts.push(food);if(Number.isFinite(s.target))parts.push(this.t('HA target','Soglia HA')+': '+this.temp(s.target));if(typeof s.armed==='boolean')parts.push(s.armed?this.t('HA alarm on','Allarme HA attivo'):this.t('HA alarm off','Allarme HA spento'));}
    if(event.result)parts.push(event.result);
    return parts.map(e).join(' &middot; ');
  }
  bind(d){
    if(this.config.device && d)this.shadowRoot.querySelectorAll('select[data-prealarm]').forEach(el=>{
      const l=d.layout.find(row=>String(row.id)===el.dataset.prealarm), before=prealarmControl(this._hass,d,l);
      el.onchange=async()=>{
        if(this.leadPending||el.disabled||!el.value||this.selected()?.id!==d.id)return;
        const now=prealarmControl(this._hass,d,l);
        if(now?.entity!==before.entity||now.raw!==before.raw){this.error=this.t('Reading changed. Select again.','Lettura cambiata. Ripeti la scelta.');this.render(true);return;}
        this.leadPending=true;this.error='';
        const raw=Number(el.value);
        try{this.render(true);await writePrealarm(this._hass,d,l,raw);}
        catch(err){this.error=err.message||String(err);}
        finally{this.leadPending=false;this.render(true);}
      };
    });
    const select=this.shadowRoot.querySelector('#device');if(select)select.onchange=()=>this.select(select.value);
    const rename=this.shadowRoot.querySelector('#rename');if(rename)rename.onclick=()=>{const name=prompt(this.t('Thermometer name','Nome termometro'),d.alias);if(name?.trim())this.act('rename',{device_id:d.id,name});};
    this.shadowRoot.querySelectorAll('[data-test]').forEach(el=>el.onclick=()=>{
      if(this.busy)return;
      this.shadowRoot.querySelectorAll('[data-test]').forEach(button=>{button.disabled=true;});
      return this.act('test',{device_id:el.dataset.test});
    });
    this.bindHistory();
  }
  bindHistory(){
    const root=this.shadowRoot,form=root.querySelector('[data-history-filters]');
    if(!form)return;
    const apply=filters=>{
      this.historyFilters=filters;this.historyFilterInputs={...filters};
      this.groupHistory=null;
      if(!this.data.history.some(r=>r.id===this.historyId&&archiveMatches(r,filters))){
        this.history=this.historyId=this.historyLoading=null;
      }
      this.render(true);
    };
    form.oninput=()=>{this.historyFilterInputs=Object.fromEntries(new FormData(form));};
    form.onsubmit=event=>{event.preventDefault();apply(Object.fromEntries(new FormData(form)));};
    form.onreset=event=>{event.preventDefault();apply({});};
    root.querySelectorAll('[data-history-finished]').forEach(el=>el.onclick=()=>{
      const row=this.data.history.find(r=>r.id===el.dataset.historyFinished);
      const dish=row?.dishes?.[Number(el.dataset.index)];
      if(dish?.ended!=null)this.openDraft(historyDrafts({...row,dishes:[dish]},[])[0]);
    });
    root.querySelectorAll('[data-history]').forEach(el=>el.onclick=()=>{
      this.groupHistory=null;
      this.historyId=el.dataset.history;this.history=null;this.historyDish=0;
      this.refreshHistory(null);
    });
    root.querySelectorAll('[data-history-group-open]').forEach(el=>el.onclick=()=>this.refreshGroupHistory(el.dataset.historyGroupOpen));
    if(!this.history)return;
    const s=this.history.summary;
    const dish=root.querySelector('[data-history-dish]');
    if(dish)dish.onchange=()=>{this.historyDish=Number(dish.value);};
    root.querySelector('[data-history-reuse]').onclick=()=>{
      const drafts=historyDrafts(this.data.history.find(r=>r.id===s.id)||s,this.history.reuseSamples);
      this.openDraft(drafts[this.historyDish||0]||drafts[0]);
    };
    root.querySelector('[data-history-rename]').onclick=async()=>{
      const row=this.data.history.find(r=>r.id===s.id)||s;
      const name=prompt(this.t('Archive title','Titolo archivio'),row.name);
      if(name==null||name.trim()===row.name)return;
      try{
        const saved=await this.call('history_rename',{session_id:s.id,name});
        this.data={...this.data,history:this.data.history.map(r=>r.id===saved.id?saved:r)};
        if(this.history?.summary.id===saved.id)this.history.summary=saved;
        this.error='';
      }catch(err){this.error=err.message||String(err);}
      this.render(true);
    };
    root.querySelector('[data-history-page]').onclick=()=>this.refreshHistory(null);
    const jump=root.querySelector('[data-history-jump]');
    if(jump)jump.onsubmit=event=>{event.preventDefault();this.refreshHistory(Number(jump.elements.page.value)-1);};
    root.querySelectorAll('[data-export]').forEach(el=>el.onclick=()=>this.exportHistory(s.id,el.dataset.export));
  }
  async exportHistory(id,format){
    if(this.historyExporting)return;
    const filename=`cook-${id}.${format}`,mime=format==='csv'?'text/csv':'application/json';
    this.historyExporting=true;this.error='';
    try{
      let handle;
      if(typeof window.showSaveFilePicker==='function'){
        try{handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:format.toUpperCase(),accept:{[mime]:[`.${format}`]}}]});}
        catch(err){if(err.name!=='SecurityError')throw err;}
      }
      this.render(true);
      const file=handle?await handle.createWritable():null;
      const blob=await writeHistory(historyChunks((...args)=>this.call(...args),id,format),file,mime);
      if(blob){
        const url=URL.createObjectURL(blob);
        try{const a=document.createElement('a');a.href=url;a.download=filename;a.click();}
        finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
      }
    }catch(err){
      if(err.name!=='AbortError')this.error=err instanceof RangeError
        ?this.t('This archive exceeds 16 MiB. Open Home Assistant in a desktop browser with direct file saving over HTTPS.','Archivio oltre 16 MiB. Apri Home Assistant via HTTPS in un browser desktop con salvataggio diretto su file.')
        :err.message||String(err);
    }finally{this.historyExporting=false;this.render(true);}
  }
  async refreshHistory(pageIndex=null){
    const id=this.historyId;
    if(!id)return;
    const request={id,pageIndex};
    if(this.historyLoading?.id===id&&this.historyLoading.pageIndex===pageIndex)return;
    this.historyLoading=request;
    const previous=this.history?.summary.id===id?this.history:null;
    this.render(true);
    try{
      const payload=pageIndex==null?{mode:'overview'}:{mode:'samples',offset:pageIndex*1000};
      const h=await this.call('history',{session_id:id,...payload});
      if(this.historyLoading!==request)return;
      this.history={...h,pageIndex,reuseSamples:pageIndex==null?h.samples:previous?.reuseSamples||[],
        events:pageIndex==null?h.events:previous?.events||[]};
      this.historyStamp=`${h.summary.sample_count}:${h.summary.ended}`;this.error='';
    }catch(err){if(this.historyLoading===request)this.error=err.message||String(err);}
    finally{if(this.historyLoading===request){this.historyLoading=null;this.render(true);}}
  }
  async refreshGroupHistory(id){
    const group=(this.data.cook_groups||[]).find(g=>g.id===id && g.ended!=null);
    if(!group)return;
    this.history=this.historyId=this.groupHistory=null;
    const request={id};this.historyLoading=request;this.render(true);
    try {
      const ids=[...new Set(group.members.map(m=>m.session))];
      const sources=new Map(await Promise.all(ids.map(async sid=>[sid,await this.call('history',{session_id:sid,mode:'overview'})])));
      if(this.historyLoading!==request)return;
      this.groupHistory={group,sources,plot:groupedHistory(group,sources)};
      this.error='';
    }catch(err){if(this.historyLoading===request)this.error=err.message||String(err);}
    finally{if(this.historyLoading===request){this.historyLoading=null;this.render(true);}}
  }
  draw(history){
    this.resize?.disconnect();const canvas=this.shadowRoot.querySelector('canvas');if(!canvas)return;
    const tracks=history.tracks||historyTracks(history);
    const paint=()=>{
      const ctx=canvas.getContext('2d'),width=canvas.clientWidth,height=260,ratio=devicePixelRatio||1;
      canvas.width=width*ratio;canvas.height=height*ratio;ctx.scale(ratio,ratio);ctx.clearRect(0,0,width,height);
      const samples=history.samples;if(!samples.length)return;
      const values=tracks.flatMap(track=>track.points.map(p=>p.y).filter(Number.isFinite));
      if(!values.length){ctx.fillStyle=getComputedStyle(this).getPropertyValue('--secondary-text-color')||'#777';ctx.fillText(this.t('No recent readings recorded','Nessuna lettura recente registrata'),20,40);return;}
      const graphTop=Number(this._hass?.states['input_number.bbq_graph_max']?.state)||0;
      const min=Math.floor(values.reduce((a,b)=>Math.min(a,b),Infinity)/10)*10,max=Math.max(min+10,graphTop,Math.ceil(values.reduce((a,b)=>Math.max(a,b),-Infinity)/10)*10),left=42,right=12,top=16,bottom=30;
      const first=samples[0].at,last=Math.max(first+1,samples.at(-1).at),x=t=>left+(t-first)/(last-first)*(width-left-right),y=v=>top+(max-v)/(max-min)*(height-top-bottom);
      ctx.font='11px system-ui';ctx.fillStyle=getComputedStyle(this).getPropertyValue('--secondary-text-color')||'#777';
      for(let i=0;i<=4;i++){const v=min+(max-min)*i/4;ctx.fillText(`${displayTemperature(v,this.unit).toFixed(0)} ${this.unit}`,1,y(v)+4);ctx.strokeStyle='#8884';ctx.beginPath();ctx.moveTo(left,y(v));ctx.lineTo(width-right,y(v));ctx.stroke();}
      ctx.fillText(new Date(first*1000).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}),left,height-6);ctx.fillText(new Date(last*1000).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}),Math.max(left,width-60),height-6);
      for(const track of tracks){
        ctx.strokeStyle=track.color;ctx.lineWidth=2;ctx.setLineDash(track.group==='chamber'?[4,4]:[]);
        ctx.beginPath();let previous=null;
        for(const p of track.points){
          if(p.y===null){previous=null;continue;}
          if(previous===null||p.x-previous>90){ctx.moveTo(x(p.x),y(p.y));ctx.fillStyle=track.color;ctx.fillRect(x(p.x)-1,y(p.y)-1,2,2);}
          else ctx.lineTo(x(p.x),y(p.y));
          previous=p.x;
        }
        ctx.stroke();
      }
      for(const phase of (history.phases||[]).slice(1)){
        ctx.strokeStyle='#888';ctx.lineWidth=1;ctx.setLineDash([3,3]);ctx.beginPath();
        ctx.moveTo(x(phase.at),top);ctx.lineTo(x(phase.at),height-bottom);ctx.stroke();ctx.setLineDash([]);
      }
    };this.resize=new ResizeObserver(paint);this.resize.observe(canvas);paint();
  }
}
customElements.define('inkbird-cook-card',CookPanel);
if(!customElements.get('inkbird-cook-panel'))customElements.define('inkbird-cook-panel',class extends CookPanel{});
