import {escape as e} from './inkbird-cook-session.mjs?v=1.3.0';

const language='input_select.bbq_language', speaker='input_select.bbq_tts_speaker',
  group='input_text.bbq_alexa_group_targets', mobile='input_text.bbq_notify_service',
  fallback='input_select.bbq_notify_target', tv='input_text.bbq_tv_entity', tvNotify='input_text.bbq_tv_notify_service';
const fields = {
  [language]:['Language','Lingua'],
  'input_select.inkbird_unit':['Display unit','Unit\u00e0 di visualizzazione'],
  'input_select.bbq_accent':['Accent colour','Colore'],
  'input_select.bbq_style':['Appearance','Aspetto'],
  'input_number.bbq_graph_max':['Graph upper limit','Limite superiore del grafico'],
  [mobile]:['Additional notification destination','Destinazione aggiuntiva delle notifiche'],
  [fallback]:['Fallback notification destination','Destinazione di riserva'],
  'input_boolean.bbq_tts_alerts':['Spoken announcements','Annunci vocali'],
  [speaker]:['Speaker or announcement group','Altoparlante o gruppo annunci'],
  'input_select.bbq_tts_engine':['Voice provider','Servizio vocale'],
  'input_text.bbq_alexa_group_name':['Echo group name','Nome gruppo Echo'],
  [group]:['Speakers in the Echo group','Altoparlanti del gruppo Echo'],
  'input_boolean.bbq_tv_alerts':['Silent TV messages','Messaggi silenziosi sulla TV'],
  [tv]:['TV for on-screen messages','Televisore per i messaggi a schermo'],
  [tvNotify]:['TV notification destination','Destinazione dei messaggi TV'],
  'input_number.bbq_snooze_minutes':['Snooze duration','Durata rinvio'],
  'input_number.bbq_rest_minutes':['Rest duration','Durata riposo'],
  'input_boolean.bbq_battery_alerts':['Low battery warning','Avviso batteria scarica'],
  'input_number.bbq_battery_threshold':['Low battery threshold','Soglia batteria scarica'],
  'input_boolean.bbq_stall_alerts':['Stall warnings','Avvisi di stallo'],
};
const optionsIT={Ember:'Brace',Blue:'Blu',Green:'Verde',Purple:'Viola',Red:'Rosso',Teal:'Verde petrolio',Default:'Predefinito',Transparent:'Trasparente'};
const clean=v=>['unknown','unavailable'].includes(v)?'':v||'';
const human=v=>v.replace(/^(?:media_player\.|tts\.|mobile_app_)/,'').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
const members=v=>[...new Set(clean(v).split(',').map(s=>s.trim()).filter(Boolean))];
const css=`:host{display:block;color:var(--primary-text-color);font:14px system-ui;max-width:980px;margin:auto;padding:16px;box-sizing:border-box}
*{box-sizing:border-box}h1{font-size:24px;margin:0}h2{font-size:18px;margin:0 0 12px}h3{font-size:15px;margin:18px 0 8px}
section,details{padding:18px 0;border-bottom:1px solid var(--divider-color,#9996)}summary{cursor:pointer;font-weight:600;line-height:2}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px 20px;align-items:end}
label{display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}.check{display:flex;align-items:center;min-height:44px;gap:8px}
select,input:not([type=checkbox]){width:100%;min-width:0}button,select,input{font:inherit;color:inherit}
input:not([type=checkbox]),select,button{background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#999);border-radius:5px;padding:8px;min-height:44px}
button,select{cursor:pointer}input[type=checkbox]{width:20px;height:20px}a{color:var(--primary-color);line-height:2}
.status{color:var(--error-color,#b22);overflow-wrap:anywhere}code{overflow-wrap:anywhere}.hint{color:var(--secondary-text-color);margin:8px 0}
@media(max-width:550px){.fields{grid-template-columns:minmax(0,1fr)}:host{padding:12px}}`;

export function settingsView(hass,openSections=new Set()) {
  const states=hass.states, it=states[language]?.state==='Italiano', t=(en,ita)=>it?ita:en;
  const state=k=>clean(states[k]?.state), attrs=k=>states[k]?.attributes||{};
  const name=k=>e(fields[k][it?1:0]);
  const friendly=v=>attrs(v).friendly_name||human(v);
  const notify=Object.keys(hass.services?.notify||{}).filter(v=>!['send_message','persistent_notification'].includes(v)).sort();
  const players=Object.keys(states).filter(k=>k.startsWith('media_player.')).sort();
  const checks=members(state(group));
  const echoChoices=[...new Set([...checks,...players.filter(k=>hass.entities?.[k]?.platform==='alexa_media')])];
  const label=v=>v==='persistent_notification'?t('Home Assistant only','Solo Home Assistant'):
    v==='none'?t('None','Nessuno'):v==='Alexa (native)'?t('Alexa (native)','Alexa (nativa)'):
    states[v]?friendly(v):it&&optionsIT[v]?optionsIT[v]:human(v);
  const disabled=k=>!states[k]||states[k].state==='unavailable'?' disabled':'';
  const select=(k,options,current=state(k),blank=null)=>`<label>${name(k)}<select data-pref="${k}"${disabled(k)}>${[...new Set([...(blank!==null?['']:[]),...options,current])].map(v=>
    `<option value="${e(v)}"${v===current?' selected':''}>${e(v?label(v):blank||t('Not selected','Non selezionato'))}</option>`).join('')}</select></label>`;
  const field=k=>{
    const a=attrs(k);
    if(k.startsWith('input_select.'))return select(k,a.options||[]);
    if(k.startsWith('input_boolean.'))return `<label class="check"><input type="checkbox" data-pref="${k}"${state(k)==='on'?' checked':''}${disabled(k)}>${name(k)}</label>`;
    const number=k.startsWith('input_number.');
    return `<label>${name(k)}${number&&a.unit_of_measurement?' ('+e(a.unit_of_measurement)+')':''}<input data-pref="${k}" type="${number?'number':'text'}" ${number?`min="${e(a.min)}" max="${e(a.max)}" step="${e(a.step||1)}" required`:`maxlength="${e(a.max||255)}"`} value="${e(state(k))}"${disabled(k)}></label>`;
  };
  const details=(key,title,body)=>`<details data-section="${key}"${openSections.has(key)?' open':''}><summary>${title}</summary>${body}</details>`;
  const fieldsGrid=items=>`<div class="fields">${items.join('')}</div>`;
  const effectiveMobile=state(mobile)||state(fallback)||'persistent_notification';
  return `<style>${css}</style><h1>${t('Settings','Impostazioni')}</h1>${!hass.user?.is_admin?
    `<p>${t('An administrator account is required.','Serve un account amministratore.')}</p>`:`
    <div role="alert" class="status"></div>
    <section><h2>${t('Alerts','Avvisi')}</h2><p class="hint">${t('Home Assistant always receives a notification.','Home Assistant riceve sempre una notifica.')}</p>
    ${fieldsGrid([select(mobile,['persistent_notification',...notify],state(mobile),t('Use fallback: ','Usa destinazione di riserva: ')+label(state(fallback)||'persistent_notification'))])}
    <h3>${t('Voice','Voce')}</h3>${fieldsGrid([field('input_boolean.bbq_tts_alerts'),field('input_select.bbq_tts_engine'),field(speaker)])}
    ${details('echo',t('Echo announcement group','Gruppo annunci Echo'),fieldsGrid([field('input_text.bbq_alexa_group_name')])+`<h3>${name(group)}</h3>
      ${echoChoices.map(v=>`<label class="check"><input type="checkbox" data-member="${e(v)}" ${checks.includes(v)?'checked':''}${disabled(group)}>${e(friendly(v))}</label>`).join('')||`<p>${t('No Echo speakers identified.','Nessun altoparlante Echo identificato.')}</p>`}
      ${echoChoices.length?`<button data-save-group${disabled(group)}>${t('Save speakers','Salva altoparlanti')}</button> <button data-cancel-group>${t('Cancel','Annulla')}</button>`:''}`)}
    <h3>${t('Television','Televisore')}</h3>${fieldsGrid([field('input_boolean.bbq_tv_alerts'),select(tv,players,state(tv),t('No TV selected','Nessun televisore')),select(tvNotify,notify,state(tvNotify),t('No destination selected','Nessuna destinazione'))])}
    <h3>${t('Alert defaults','Valori predefiniti degli avvisi')}</h3>${fieldsGrid(['input_number.bbq_snooze_minutes','input_number.bbq_rest_minutes','input_boolean.bbq_stall_alerts','input_boolean.bbq_battery_alerts','input_number.bbq_battery_threshold'].map(field))}</section>
    <section><h2>${t('Thermometers','Termometri')}</h2><a href="probes">${t('Physical thermometers','Termometri fisici')}</a></section>
    <section><h2>${t('Preferences','Preferenze')}</h2>${fieldsGrid([language,'input_select.inkbird_unit','input_select.bbq_accent','input_select.bbq_style','input_number.bbq_graph_max'].map(field))}</section>
    ${details('advanced',t('Advanced settings','Impostazioni avanzate'),fieldsGrid([field(fallback),field(mobile),field(tv),field(tvNotify),field(group)])+
      `<p><button data-refresh><ha-icon icon="mdi:refresh"></ha-icon> ${t('Refresh speaker list','Aggiorna elenco altoparlanti')}</button></p><p>${t('Current routing','Instradamento attuale')}: <code>${e(effectiveMobile)}</code> / <code>${e(state(speaker))}</code> / <code>${e(state(tvNotify))}</code></p>`)}`}`;
}

export class CookSettings extends HTMLElement {
  constructor(){
    super();this.attachShadow({mode:'open'});this.openSections=new Set();
    this.shadowRoot.addEventListener('focusout',()=>queueMicrotask(()=>{if(this._hass&&this.isConnected)this.update();}));
  }
  setConfig(){}
  getCardSize(){return 10;}
  set hass(value){
    const previous=this._hass;this._hass=value;
    if(!previous||previous.user!==value.user||previous.services!==value.services||previous.entities!==value.entities||
      previous.states!==value.states)this.update();
  }
  update(force=false){
    const root=this.shadowRoot,hass=this._hass;
    const html=settingsView(hass,this.openSections);
    if(!force&&html===this.lastHtml)return;
    // Keep an unsubmitted group or focused field intact across HA state updates.
    if(!force&&hass.user?.is_admin&&(this.groupDirty||root.activeElement?.matches('input,select')))return;
    this.lastHtml=html;root.innerHTML=html;
    for(const el of root.querySelectorAll('details'))el.ontoggle=()=>{if(!el.isConnected)return;if(el.open)this.openSections.add(el.dataset.section);else this.openSections.delete(el.dataset.section);};
    for(const el of root.querySelectorAll('[data-pref]'))el.onchange=()=>{
      if(!el.reportValidity())return;
      this.write(el.dataset.pref,el.type==='checkbox'?el.checked:el.value);
    };
    for(const el of root.querySelectorAll('[data-member]'))el.onchange=()=>{this.groupDirty=true;};
    const save=root.querySelector('[data-save-group]');
    if(save)save.onclick=()=>this.write(group,[...root.querySelectorAll('[data-member]:checked')].map(el=>el.dataset.member).join(','));
    const cancel=root.querySelector('[data-cancel-group]');
    if(cancel)cancel.onclick=()=>{this.groupDirty=false;this.update(true);};
    const refresh=root.querySelector('[data-refresh]');
    if(refresh)refresh.onclick=()=>this.perform('script','bbq_refresh_media_targets',{});
    const status=root.querySelector('[role=alert]');if(status)status.textContent=this.error||'';
  }
  async write(key,value){
    if(!Object.hasOwn(fields,key))return;
    const domain=key.split('.')[0];
    if(key===group&&value.length>(this._hass.states[group]?.attributes?.max||255)){
      this.error=this._hass.states[language]?.state==='Italiano'?'Troppi altoparlanti per questo gruppo.':'Too many speakers for this group.';
      this.shadowRoot.querySelector('[role=alert]').textContent=this.error;return;
    }
    const action={input_select:'select_option',input_text:'set_value',input_number:'set_value',input_boolean:value?'turn_on':'turn_off'}[domain];
    const data={entity_id:key};
    if(domain==='input_select')data.option=value;
    if(domain==='input_text'||domain==='input_number')data.value=domain==='input_number'?Number(value):value;
    await this.perform(domain,action,data,key===group);
  }
  async perform(domain,action,data,savingGroup=false){
    if(!this._hass.user?.is_admin)return;
    try{await this._hass.callService(domain,action,data);if(savingGroup)this.groupDirty=false;this.error='';}
    catch(err){this.error=err.message||String(err);}
    const status=this.shadowRoot.querySelector('[role=alert]');if(status)status.textContent=this.error;
    if(!this.groupDirty)this.update(true);
  }
}
customElements.define('inkbird-cook-settings',CookSettings);
