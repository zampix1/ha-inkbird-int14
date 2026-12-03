import {escape as e, displayTemperature, celsiusTemperature, displayTemperatureDelta, celsiusTemperatureDelta} from './inkbird-cook-session.mjs?v=1.4.0';

const profiles = {
  food: ['Food', 'Pietanza'],
  cold_smoke: ['Cold smoking', 'Affumicatura a freddo'],
  hot_smoke: ['Hot smoking', 'Affumicatura a caldo'],
  chamber: ['Cooking chamber', 'Camera di cottura'],
};
const emptyBand = () => ({source:'ambient', low:null, high:null, delay:2, margin:1});
const profileName = (panel, key) => panel.t(...(profiles[key] || profiles.food));
const italianFoods = new Map([
  ['food-brisket', 'Brisket'], ['food-chicken', 'Pollo'], ['food-steak', 'Bistecca a cottura media'],
  ['food-ribs', 'Costine di maiale'], ['food-salmon', 'Salmone'],
]);
export function presetName(panel, row) {
  if (!row.builtin) return row.name;
  if (row.band) return profileName(panel, row.profile);
  return panel.t(row.name, italianFoods.get(row.id) ?? row.name);
}
export function presetGroups(panel, rows) {
  const personal = [], food = [], process = [];
  for (const row of rows) {
    if (row.deleted) continue;
    if (!row.builtin) personal.push(row);
    else if (row.band) process.push(row);
    else food.push(row);
  }
  return [
    [panel.t('My presets','I miei preset'), personal],
    [panel.t('Food presets','Preset delle pietanze'), food],
    [panel.t('Smoking and cooking chamber','Affumicatura e camera di cottura'), process],
  ];
}
const button = (action, label, icon, compact=false, primary=false) =>
  `<button type="${primary&&['save','save-as'].includes(action)?'submit':'button'}" data-library="${action}" class="${compact?'icon':primary?'primary':''}" title="${e(label)}" aria-label="${e(label)}"><ha-icon icon="mdi:${icon}"></ha-icon>${compact?'':' '+e(label)}</button>`;

export function presetDraft(row, deviceId) {
  return {preset_id:row.id, name:row.name, target:row.target, profile:row.profile,
    ...(deviceId ? {device_id:deviceId} : {}), ...(row.band ? {band:{...row.band}} : {})};
}

const normalize = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function description(panel, row) {
  if (!row.band) return panel.temp(row.target);
  const {low, high} = row.band;
  if (high == null) return panel.t('Set temperature limits', 'Limiti da impostare');
  return low == null ? `${panel.t('Maximum', 'Massimo')} ${panel.temp(high)}` : `${panel.temp(low)} &ndash; ${panel.temp(high)}`;
}

function renderRow(panel, row) {
  const t = panel.t.bind(panel);
  const name = presetName(panel, row);
  const text = normalize([name, row.name, profileName(panel,row.profile)].join(' '));
  return `<li data-library-id="${e(row.id)}" data-match="${e(text)}">
    <div><strong>${e(name)}</strong><small>${description(panel,row)}</small></div>
    <div class="row">${row.deleted ? button('restore', t('Restore','Ripristina'), 'delete-restore') : [
      button('use', t('Use','Usa'), 'book-open-page-variant-outline'),
      button('edit', row.builtin?t('Customize a copy','Personalizza una copia'):t('Edit','Modifica'), 'pencil-outline', true),
      button('duplicate', t('Duplicate','Duplica'), 'content-copy', true),
      row.builtin?'':button('delete',t('Move to trash','Sposta nel cestino'),'trash-can-outline',true),
    ].join('')}</div></li>`;
}

function renderEditor(panel, draft) {
  const t = panel.t.bind(panel);
  const unit = panel.unit;
  const band = draft.band;
  const numeric = (key, label, value, convert=displayTemperature, required=true) => {
    const formatted = Number.isFinite(value) ? Number(convert(value,unit).toFixed(4)) : '';
    return `<label class="field">${e(label)}<input type="number" step="any" data-library-field="${key}" value="${formatted}" ${required?'required':''}></label>`;
  };
  return `<form id="library-editor" class="settings">
    <h2>${draft.id ? (draft.builtin?t('Customize a copy','Personalizza una copia'):t('Edit preset','Modifica preset')) : t('New preset','Nuovo preset')}</h2>
    <label class="field">${t('Preset name','Nome preset')}<input data-library-field="name" maxlength="100" required value="${e(draft.name)}"></label>
    <label class="field">${t('Profile','Profilo')}<select data-library-field="profile">${Object.keys(profiles).map(p=>`<option value="${p}" ${p===draft.profile?'selected':''}>${profileName(panel,p)}</option>`).join('')}</select></label>
    ${!band ? numeric('target',t('Food target','Obiettivo al cuore')+' \u00b0'+unit,draft.target) : `
      <label class="field">${t('Reading','Lettura')}<select data-library-field="source"><option value="ambient" ${band.source==='ambient'?'selected':''}>${t('Ambient sensor','Sensore ambiente')}</option><option value="temperature" ${band.source==='temperature'?'selected':''}>${t('Dedicated probe','Sonda dedicata')}</option></select></label>
      <div class="row">${numeric('low',t('Minimum (optional)','Minimo (facoltativo)')+' \u00b0'+unit,band.low,displayTemperature,false)}
      ${numeric('high',t('Maximum','Massimo')+' \u00b0'+unit,band.high)}</div>
      <div class="row">${numeric('delay',t('Alert delay (min)','Ritardo avviso (min)'),band.delay,v=>v)}
      ${numeric('margin',t('Reset hysteresis','Isteresi di rientro')+' \u00b0'+unit,band.margin,displayTemperatureDelta)}</div>`}
    <div class="row">${draft.builtin?'':button('save',draft.id?t('Save changes','Salva modifiche'):t('Save','Salva'),'content-save-outline',false,true)}
    ${draft.id?button('save-as',t('Save as new','Salva come nuovo'),'content-save-plus-outline',false,draft.builtin):''}
    ${button('cancel',t('Cancel','Annulla'),'close')}</div></form>`;
}

export function renderPresets(panel) {
  const t = panel.t.bind(panel);
  const rows = panel.data.presets || [];
  const deleted = !!panel.libraryTrash;
  const groups = deleted ? [[t('Trash','Cestino'), rows.filter(p=>p.deleted)]] : presetGroups(panel, rows);
  return `<style>
    .library .toolbar input{flex:1;min-width:120px}.library ul{list-style:none;padding:0;margin:6px 0 20px}
    .library li{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 0;border-bottom:1px solid var(--divider-color)}
    .library li[hidden]{display:none}.library strong,.library small{display:block;overflow-wrap:anywhere}
    .library .row{gap:6px}.library form{max-width:640px;margin:18px 0}.library .notice{color:var(--primary-text-color)}
    </style><section class="library">${panel.libraryMessage?`<p role="status" class="notice">${e(panel.libraryMessage)}</p>`:''}
    ${panel.libraryEditor?renderEditor(panel,panel.libraryEditor):`<div class="toolbar">
    <input type="search" id="library-search" aria-label="${t('Search presets','Cerca preset')}" placeholder="${t('Search presets','Cerca preset')}" value="${e(panel.libraryQuery||'')}">
    ${button('new',t('New preset','Nuovo preset'),'plus',false,true)}
    ${button('trash', deleted?t('Back to presets','Torna ai preset'):t('Trash','Cestino'), deleted?'arrow-left':'trash-can-outline')}</div>
    ${groups.map(([label,items])=>`<section data-library-group><h2>${label}</h2><ul>${items.map(row=>renderRow(panel,row)).join('')}</ul>
    <p class="muted" data-library-empty>${t('No presets','Nessun preset')}</p></section>`).join('')}`}</section>`;
}

function filterRows(root, query) {
  const key = normalize(query);
  for (const group of root.querySelectorAll('[data-library-group]')) {
    let matches = 0;
    for (const row of group.querySelectorAll('[data-match]')) {
      row.hidden = !row.dataset.match.includes(key);
      if (!row.hidden) matches++;
    }
    group.querySelector('[data-library-empty]').hidden = matches > 0;
  }
}

function editField(panel, field, value) {
  const draft = panel.libraryEditor;
  if (field==='name') draft.name=value;
  else if (field==='profile') {
    draft.profile=value;
    if (value==='food') delete draft.band;
    else draft.band ??= emptyBand();
    panel.render(true);
  } else if (field==='source') draft.band.source=value;
  else {
    const convert = field==='margin' ? celsiusTemperatureDelta : field==='delay' ? v=>v : celsiusTemperature;
    const number = value==='' ? null : Number(convert(Number(value),panel.unit).toFixed(6));
    if (field==='target') draft.target=number;
    else draft.band[field]=number;
  }
}

async function libraryAction(panel, action, row) {
  if (panel.busy) return;
  if ((action==='save'||action==='save-as') && !panel.shadowRoot.querySelector('#library-editor').reportValidity()) return;
  const t = panel.t.bind(panel);
  panel.error=''; panel.libraryMessage='';
  try {
    if (action==='use') {
      if (!row || row.deleted) throw new Error(t('Preset unavailable','Preset non disponibile'));
      panel.openDraft(presetDraft({...row,name:presetName(panel,row)},panel.selected()?.id));
      return;
    }
    if (action==='new') panel.libraryEditor={name:'',profile:'food',target:null};
    else if (action==='edit') panel.libraryEditor={...row,name:presetName(panel,row),...(row.band?{band:{...row.band}}:{})};
    else if (action==='cancel') panel.libraryEditor=null;
    else if (action==='trash') { panel.libraryTrash=!panel.libraryTrash; panel.libraryQuery=''; }
    else {
      let command, payload, message;
      if (action==='save' || action==='save-as') {
        const draft=panel.libraryEditor;
        command='preset_save';
        payload={name:draft.name,profile:draft.profile,target:draft.band?0:draft.target,
          ...(draft.band?{band:{...draft.band}}:{}), ...(action==='save'&&draft.id?{id:draft.id}:{})};
        message=t('Preset saved','Preset salvato');
      } else {
        command={duplicate:'preset_duplicate',delete:'preset_delete',restore:'preset_restore'}[action];
        if (!command || !row) return;
        payload={id:row.id};
        if (action==='duplicate') payload.name=presetName(panel,row).slice(0,92)+t(' (copy)',' (copia)');
        message=action==='delete'?t('Preset moved to trash','Preset spostato nel cestino'):
          action==='restore'?t('Preset restored','Preset ripristinato'):t('Preset duplicated','Preset duplicato');
      }
      panel.busy=true;
      panel.render(true);
      panel.data=await panel.call(command,payload);
      panel.libraryEditor=null; panel.libraryQuery=''; panel.libraryTrash=false; panel.libraryMessage=message;
    }
  } catch (err) { panel.error=err.message || String(err); }
  finally { panel.busy=false; panel.render(true); }
}

export function bindPresets(panel) {
  const root=panel.shadowRoot;
  const search=root.querySelector('#library-search');
  if (search) {
    filterRows(root,panel.libraryQuery||'');
    search.oninput=()=>{panel.libraryQuery=search.value;filterRows(root,search.value);};
  }
  const form=root.querySelector('#library-editor');
  if (form) form.onsubmit=event=>{event.preventDefault();libraryAction(panel,panel.libraryEditor.builtin?'save-as':'save');};
  for (const field of root.querySelectorAll('[data-library-field]')) {
    field.disabled=panel.busy;
    field[field.tagName==='SELECT'?'onchange':'oninput']=()=>editField(panel,field.dataset.libraryField,field.value);
  }
  for (const el of root.querySelectorAll('[data-library]')) {
    el.disabled=panel.busy;
    if (el.type==='submit') continue;
    el.onclick=()=>libraryAction(panel, el.dataset.library,
      panel.data.presets?.find(p=>p.id===el.closest('[data-library-id]')?.dataset.libraryId));
  }
}
