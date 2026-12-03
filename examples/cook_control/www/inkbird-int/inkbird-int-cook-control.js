import './inkbird-cook-panel.js?v=1.3.0-it.1';
import './inkbird-cook-settings.mjs?v=1.3.0';

class InkbirdIntCookControl extends HTMLElement {
  static getCreateSuggestions(){return {title:'Inkbird Cook Control',icon:'mdi:grill'};}
  static shouldRegenerate(config,oldHass,newHass){return oldHass.states['input_select.bbq_language']?.state!==newHass.states['input_select.bbq_language']?.state;}
  static async generate(config,hass){
    const it=hass.states['input_select.bbq_language']?.state==='Italiano';
    return {title:'Cook Control',views:[
      {title:it?'Cotture (HA)':'Cooks (HA)',path:'cook',type:'panel',cards:[{type:'custom:inkbird-cook-card'}]},
      {title:it?'Termometri fisici':'Physical thermometers',path:'probes',type:'panel',cards:[{type:'custom:inkbird-cook-card',device:true}]},
      {title:it?'Preset':'Presets',path:'presets',type:'panel',cards:[{type:'custom:inkbird-cook-card',presets:true}]},
      {title:it?'Storico':'History',path:'history',type:'panel',cards:[{type:'custom:inkbird-cook-card',history:true}]},
      {title:it?'Impostazioni':'Settings',path:'settings',icon:'mdi:cog-outline',type:'panel',cards:[{type:'vertical-stack',cards:[
        {type:'custom:inkbird-cook-settings'},{type:'custom:inkbird-cook-card',test:true},
      ]}]},
    ]};
  }
}
// A new strategy identity cannot reuse a cached single-cook constructor.
customElements.define('ll-strategy-dashboard-inkbird-cook-control',InkbirdIntCookControl);
if(!customElements.get('ll-strategy-dashboard-inkbird-int-cook-control')){
  customElements.define('ll-strategy-dashboard-inkbird-int-cook-control',class extends InkbirdIntCookControl{});
}
window.customStrategies=window.customStrategies||[];
window.customStrategies.push({type:'inkbird-cook-control',strategyType:'dashboard',name:'Cook Control',description:'Independent cooks, local history and Echo/TV alerts',documentationURL:'https://github.com/zampix1/ha-inkbird-int14/tree/main/examples/cook_control'});
