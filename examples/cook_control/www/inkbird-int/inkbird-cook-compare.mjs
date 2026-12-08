import {escape as e, displayTemperature} from './inkbird-cook-session.mjs?v=1.5.0';

const colors=['#d27549','#128e99','#9972c4','#b59327','#39885b','#c26588','#527ebc','#727e89'];
const finite=Number.isFinite;
const color=i=>colors[i%colors.length];

export const compareStyle = `
 .cook-home{container-type:inline-size}
 header:has(~.cook-home){padding-block:3px 7px}
 section.cook-home{margin:8px 0;gap:8px}
 .cook-heading .primary{min-height:34px;padding:4px 10px}
 .cook-cohorts{display:flex;flex-wrap:wrap;gap:4px 16px}
 .cook-home .cook-cohorts .cohort{padding:0 0 4px;max-width:100%}.cook-cohorts .dish-ops{gap:4px 7px}
 .cook-cohorts .cohort button{min-height:30px;font-size:12px;padding:3px 7px}
 .cook-home .cook-list{grid-template-columns:repeat(var(--dish-cols,2),minmax(0,1fr));align-items:stretch;gap:8px}
 .cook-list>.cook-dish{display:flex;flex-direction:column;align-items:stretch}
 .cook-list>.cook-dish>.dish-grid{flex:1;align-content:space-between}
 .cook-list>.cook-dish .dish-ops{align-self:end}
 @container(max-width:1110px){.cook-home .cook-list{grid-template-columns:repeat(min(3,var(--dish-cols)),minmax(0,1fr))}}
 @container(max-width:930px){.cook-home .cook-list{grid-template-columns:repeat(min(2,var(--dish-cols)),minmax(0,1fr))}}
 @container(max-width:650px){.cook-home .cook-list{grid-template-columns:minmax(0,1fr)}}
 .cook-compare{min-width:0;border-top:1px solid var(--divider-color);padding-top:6px}
 .compare-head,.compare-tools,.compare-keys{display:flex;align-items:center;gap:4px 10px;flex-wrap:wrap}
 .compare-head{justify-content:space-between}.compare-head h3{margin:0}.compare-tools{gap:0}
 .compare-tools button,.compare-keys button{min-height:32px;padding:3px 8px;font-size:13px}
 .compare-tools [aria-pressed=true]{border-color:var(--primary-color);font-weight:650}
 .compare-keys button{background:transparent;border:1px solid transparent;text-align:start}
 .compare-keys [aria-pressed=true]{border-color:var(--series)}
 .compare-keys i{display:inline-block;width:14px;border-top:3px solid var(--series);vertical-align:middle;margin-right:5px}
 .compare-chart{display:grid;grid-template-columns:max-content minmax(0,1fr);margin:7px 8px 0 0;gap:2px 6px}
 .compare-y{display:flex;flex-direction:column;justify-content:space-between;text-align:end}
 .compare-y,.compare-x,.compare-hint{color:var(--secondary-text-color);font-size:12px}
 .compare-chart svg{display:block;width:100%;height:88px;overflow:visible}
 .compare-chart path,.compare-chart line{vector-effect:non-scaling-stroke}
 .compare-x{display:flex;grid-column:2;justify-content:space-between}.compare-hint{margin:3px 0}
 @media(min-width:1050px) and (max-height:820px){
   section.cook-home{gap:4px;margin:4px 0}.cook-heading .primary{min-height:30px}
   .cook-compare{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 8px;align-items:center;padding-top:4px}
   .compare-head{display:contents}.compare-head h3{grid-area:1/1;font-size:15px}.compare-tools{grid-area:1/3}
   .compare-keys{grid-area:1/2;gap:0 4px}.compare-keys button{min-height:28px;padding:2px 4px}
   .compare-chart,.compare-hint,.cook-compare>.muted{grid-column:1/-1}
   .compare-chart{margin-top:1px}.compare-chart svg{height:68px}
 }
 @media(pointer:coarse){.compare-keys button,.compare-tools button,.cook-heading .primary,.cook-cohorts .cohort button{min-height:42px}}
` + colors.map((c,i)=>'.cook-list>.cook-dish:nth-child(8n+'+(i+1)+'){--cook-series:'+c+'}').join('');

// All traces share one wall-clock axis, even across thermometers with different sampling times.
export function comparison(series, requestedMode, focus, unit, language, t, end) {
  if(!series.length)return '';
  const kinds=['food','oven'].filter(k=>series.some(s=>s[k]));
  if(!kinds.length)return '';
  const mode=kinds.includes(requestedMode)?requestedMode:kinds[0];
  const limited=series.map((s,i)=>({...s,color:color(i),rows:s[mode]?.rows})).filter(s=>s.rows);
  const chosen=limited.find(s=>s.key===focus), guides=chosen?chosen[mode].guides.filter(g=>finite(g.value)):[];
  const fmt=new Intl.NumberFormat(language==='Italiano'?'it-IT':'en-GB',{maximumFractionDigits:1});
  const clock=new Intl.DateTimeFormat(language==='Italiano'?'it-IT':'en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const fmtT=v=>fmt.format(v)+' °'+unit, conv=v=>displayTemperature(v,unit);
  const name=k=>k==='food'?t('Food core','Cuore'):t('Oven/BBQ','Forno/BBQ');
  const modes=kinds.map(k=>'<button type="button" data-compare-mode="'+k+'" aria-pressed="'+(k===mode)+'">'+e(name(k))+'</button>').join('');
  const keys=limited.map(s=>'<button type="button" data-compare-probe="'+e(s.key)+'" style="--series:'+s.color+'" aria-pressed="'+(s===chosen)+'"><i aria-hidden="true"></i>'+e(s.label)+'</button>').join('');
  const header='<div class="compare-head"><h3>'+e(t('Active probes · last hour','Sonde in cottura · ultima ora'))+'</h3><div class="compare-tools" role="group" aria-label="'+e(t('Reading','Lettura'))+'">'+modes+'</div></div><div class="compare-keys">'+keys+'</div>';
  const values=limited.flatMap(s=>s.rows.filter(r=>finite(r.value)).map(r=>conv(r.value)));
  if(!values.length)return header+'<p class="muted">'+e(t('No samples in the last hour','Nessun campione nell’ultima ora'))+'</p>';
  for(const g of guides)values.push(conv(g.value));
  let low=Infinity,high=-Infinity;for(const value of values){low=Math.min(low,value);high=Math.max(high,value);}
  const raw=Math.max(1,(high-low)/3),mag=10**Math.floor(Math.log10(raw));
  const step=[1,2,2.5,5,10].find(n=>n*mag>=raw)*mag;
  low=Math.floor(low/step)*step; high=Math.max(low+step,Math.ceil(high/step)*step);
  const x=at=>(1+98*(at-end+3600)/3600).toFixed(3);
  const y=v=>(3+94*(high-conv(v))/(high-low)).toFixed(3);
  let plot=[3,50,97].map(y=>'<line x1="0" x2="100" y1="'+y+'" y2="'+y+'" stroke="var(--divider-color,#aaa)"/>').join('');
  const bottom=guides.find(g=>g.id==='low'),top=guides.find(g=>g.id==='high');
  if(bottom&&top)plot+='<rect x="0" width="100" y="'+y(top.value)+'" height="'+Math.max(0,y(bottom.value)-y(top.value))+'" fill="'+chosen.color+'" opacity=".14"/>';
  for(const g of guides)plot+='<line x1="0" x2="100" y1="'+y(g.value)+'" y2="'+y(g.value)+'" stroke="currentColor" stroke-dasharray="'+(g.id==='early'?'2 4':'7 4')+'"/>';
  for(const s of [...limited.filter(s=>s!==chosen),...(chosen?[chosen]:[])]){
    let path='',prev=null,ends='';
    for(let i=0;i<s.rows.length;i++){
      const {at,value}=s.rows[i],next=s.rows[i+1];
      if(!finite(value)){prev=null;continue;}
      const xx=x(at),yy=y(value);
      path+=(prev===null||at-prev>90?'M':'L')+xx+','+yy+' ';prev=at;
      if(!next||!finite(next.value)||next.at-at>90)ends+='M'+xx+','+yy+'l0,.001 ';
    }
    plot+='<g opacity="'+(chosen&&s!==chosen?'.3':'1')+'" fill="none" stroke="'+s.color+'" stroke-linecap="round"><path data-compare-line="'+e(s.key)+'" d="'+path+'" stroke-width="2.2"/><path d="'+ends+'" stroke-width="4"/></g>';
  }
  const levels=guides.length?'<p class="compare-hint">'+guides.map(g=>e(g.label+' '+fmtT(conv(g.value)))).join(' · ')+'</p>':'';
  return header+'<div class="compare-chart"><div class="compare-y">'+[high,(low+high)/2,low].map(v=>'<span>'+e(fmtT(v))+'</span>').join('')+'</div><svg role="img" aria-label="'+e(name(mode)+' · °'+unit)+'" viewBox="0 0 100 100" preserveAspectRatio="none">'+plot+'</svg><div class="compare-x">'+[end-3600,end-1800,end].map(at=>'<span>'+e(clock.format(at*1000))+'</span>').join('')+'</div></div>'+levels;
}
