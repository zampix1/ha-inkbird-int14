// Probe illustration adapted from the existing MIT-licensed Cook Control theme.
import {escape,formatTemperature,displayTemperature} from './inkbird-cook-session.mjs?v=1.5.0';

export function probeColor(channel){
  if(!channel.fresh||!channel.armed)return '#88988d';
  if(channel.status==='ready'||channel.status==='notified')return '#238458';
  return channel.target>0&&channel.temperature>=channel.target-5?'#b85a27':'#a77b21';
}

export function probeFigure(model,channel,color,deviceId=''){
  const key=`probe-${String(deviceId).replace(/[^\w-]/g,'_')}-${model}-${channel}`,iht=model==='iht2pb',builtIn=iht&&channel==='1';
  // Use each drawing's tip-to-handle extent, so all three models have the same visible length.
  if(builtIn)return `<svg class="probe-figure" viewBox="0 4 44 165" role="img" aria-label="IHT-2PB built-in tip"><rect x="8" y="6" width="28" height="76" rx="9" fill="#202327" stroke="#7a8288"/><rect x="13" y="22" width="18" height="24" rx="2" fill="#44bddd"/><circle cx="22" cy="62" r="4" fill="#44bddd"/><path d="M18 82h8v75l-4 10-4-10z" fill="#bcc3c8" stroke="#74808a"/><path d="M18 157h8l-4 10z" fill="${color}"/></svg>`;
  return `<svg class="probe-figure" viewBox="${iht?'0 0 32 156':'0 4 32 164'}" role="img" aria-label="${iht?'IHT-2PB external probe':model==='int14_bw'?'INT-14-BW wireless probe':'INKBIRD probe'}">
    <defs><linearGradient id="steel-${key}"><stop stop-color="#6c7075"/><stop offset=".28" stop-color="#eef1f3"/><stop offset=".5" stop-color="#c4c9ce"/><stop offset=".72" stop-color="#eef1f3"/><stop offset="1" stop-color="#5c6065"/></linearGradient><linearGradient id="handle-${key}"><stop stop-color="#0c0c0e"/><stop offset=".3" stop-color="#3a3a40"/><stop offset=".7" stop-color="#141418"/><stop offset="1" stop-color="#050506"/></linearGradient></defs>
    ${iht?`<path d="M16 22V8q0-6 9-6" fill="none" stroke="#777f86" stroke-width="3"/><rect x="10" y="22" width="12" height="24" rx="4" fill="#282c30"/>`:`<ellipse cx="16" cy="9" rx="11" ry="3" fill="url(#steel-${key})"/><path d="M5 9h22l-5 49H10z" fill="url(#handle-${key})" stroke="#101114"/><text x="16" y="36" text-anchor="middle" fill="#fff" font-size="18" font-weight="700" font-family="system-ui">${escape(channel)}</text>`}
    <rect x="12" y="${iht?46:58}" width="8" height="5" rx="1" fill="url(#steel-${key})"/><rect x="13" y="${iht?51:63}" width="6" height="91" fill="url(#steel-${key})"/><path d="M13 ${iht?142:154}h6l-3 12z" fill="${color}"/>
  </svg>`;
}

export function dial(channel,labels,unit='C'){
  const valid=Number.isFinite(channel.temperature),target=Number.isFinite(channel.target)&&channel.target>0;
  const progress=channel.fresh&&valid&&target?Math.max(0,Math.min(1,channel.target<=22?(channel.temperature>=channel.target?1:0):(channel.temperature-22)/(channel.target-22))):0;
  const circumference=2*Math.PI*52,arc=circumference*.75,color=probeColor(channel);
  return `<div class="dial" role="img" aria-label="${escape(formatTemperature(channel.temperature,unit))}; ${escape(target?formatTemperature(channel.target,unit):labels.noTarget)}"><svg viewBox="0 0 128 128" aria-hidden="true"><g transform="rotate(135 64 64)"><circle cx="64" cy="64" r="52" fill="none" stroke="var(--divider-color,#ddd)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${arc} ${circumference}"/><circle cx="64" cy="64" r="52" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(arc*progress).toFixed(1)} ${circumference}"/></g></svg><div class="dial-label"><strong>${valid?displayTemperature(channel.temperature,unit).toFixed(1):'\u2014'}<small>\u00b0${unit}</small></strong><span>${target?`${escape(labels.target)} ${displayTemperature(channel.target,unit).toFixed(1)}\u00b0`:escape(labels.noTarget)}</span></div></div>`;
}

export function sparkline(samples,channel,color,label){
  const rows=samples.map(s=>({x:s.at,y:s.channels[channel]?.temperature??null}));
  const valid=rows.filter(p=>Number.isFinite(p.y));
  if(!valid.length)return `<div class="spark-empty">${escape(label)}</div>`;
  const first=rows[0].x,last=Math.max(first+1,rows.at(-1).x),values=valid.map(p=>p.y);
  const low=values.reduce((a,b)=>Math.min(a,b),Infinity)-1,high=values.reduce((a,b)=>Math.max(a,b),-Infinity)+1;
  const x=v=>4+(v-first)/(last-first)*392,y=v=>52-(v-low)/(high-low)*44;
  let path='',previous=null;
  for(const point of rows){if(!Number.isFinite(point.y)){previous=null;continue;}path+=`${previous===null||point.x-previous>90?'M':'L'}${x(point.x).toFixed(1)},${y(point.y).toFixed(1)} `;previous=point.x;}
  return `<svg class="spark" viewBox="0 0 400 60" preserveAspectRatio="none" role="img" aria-label="${escape(label)}"><path d="M4 54H396" stroke="var(--divider-color,#ddd)"/><path d="${path}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

// The dial uses the selected operand's sensor limits, not the flat channel alias.
export function dishGauge(value, limits, guides, fresh) {
  const arc='M6 57 A51 51 0 0 1 108 57';
  let marks='',progress='';
  if(limits && limits.every(Number.isFinite) && limits[1]>limits[0]){
    const point=(v,r)=>{
      const a=Math.PI*(1-Math.max(0,Math.min(1,(v-limits[0])/(limits[1]-limits[0]))));
      return [(57+r*Math.cos(a)).toFixed(2),(57-r*Math.sin(a)).toFixed(2)];
    };
    for(const g of guides.filter(g=>Number.isFinite(g.value) && g.value>=limits[0] && g.value<=limits[1])){
      marks+='<path d="M'+point(g.value,45).join(' ')+'L'+point(g.value,56).join(' ')+'" stroke="currentColor" stroke-width="2"/>';
    }
    if(fresh && Number.isFinite(value)){
      const [x,y]=point(value,51);
      const percent=Math.max(0,Math.min(100,100*(value-limits[0])/(limits[1]-limits[0])));
      if(percent>0)progress='<path d="'+arc+'" pathLength="100" stroke-dasharray="'+percent.toFixed(2)+' 100" fill="none" stroke="var(--dish-ink)" stroke-width="6"/>';
      marks+='<circle cx="'+x+'" cy="'+y+'" r="4.4" fill="var(--dish-ink)" stroke="var(--card-background-color,#fff)" stroke-width="1.5"/>';
    }
  }
  return '<svg class="dish-gauge" viewBox="0 0 114 63" aria-hidden="true"><path d="'+arc+'" fill="none" stroke="var(--divider-color,#aaa)" stroke-width="6"/>'+progress+marks+'</svg>';
}

// Each lane uses its own temperature scale; the samples (and therefore the time axis) are shared.
export function cookTrendLane({kind,label,rows,guides,current,status,unit,language,t,mini=false,windowStart,windowEnd}) {
  const locale=language==='Italiano'?'it-IT':'en-GB', finite=Number.isFinite;
  const num=new Intl.NumberFormat(locale,{maximumFractionDigits:2});
  const degrees=v=>num.format(displayTemperature(v,unit))+' °'+unit;
  const values=[...rows.map(r=>r.value),...guides.map(g=>g.value)].filter(finite).map(v=>displayTemperature(v,unit));
  const clock=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const key=(style,text)=>'<span class="trend-key"><i class="'+style+'" aria-hidden="true"></i>'+escape(text)+'</span>';
  const legend=guides.map(g=>key('trend-'+g.id,g.label+' '+degrees(g.value))).join('');
  const first=rows[0]?.at ?? (mini?windowStart:undefined),tail=rows.at(-1)?.at;
  const last=mini && finite(windowEnd) && (tail==null || windowEnd-tail>90)?Math.max(first ?? windowEnd,windowEnd):tail;
  const attr=mini?'data-mini-':'data-';
  const x=at=>last===first?50:1+98*(at-first)/(last-first);
  const body=()=>{
    const min=values.length?Math.min(...values):0,max=values.length?Math.max(...values):0,pad=Math.max(unit==='F'?1.8:1,(max-min)*.05);
    const rough=(max-min+2*pad)/4, magnitude=10**Math.floor(Math.log10(rough));
    const step=[1,2,2.5,5,10].find(n=>n*magnitude>=rough)*magnitude;
    const lo=Math.floor((min-pad)/step)*step, hi=Math.ceil((max+pad)/step)*step;
    const y=v=>5+90*(hi-v)/(hi-lo), cy=v=>y(displayTemperature(v,unit)).toFixed(2);
    const ticks=values.length?Array.from({length:Math.round((hi-lo)/step)+1},(_,i)=>lo+i*step):[];
    const axis=ticks.filter((v,i)=>!mini || !i || i===ticks.length-1).map(v=>'<span style="top:'+y(v).toFixed(2)+'%">'+num.format(v)+'</span>').join('');
    const grid=ticks.map(v=>'<line x1="0" x2="100" y1="'+y(v)+'" y2="'+y(v)+'" class="trend-gridline"/>').join('');
    const low=guides.find(g=>g.id==='low'),high=guides.find(g=>g.id==='high');
    const band=low && high?'<rect '+attr+'band x="0" width="100" y="'+cy(high.value)+'" height="'+(Number(cy(low.value))-Number(cy(high.value)))+'"/>':'';
    const refs=guides.map(g=>'<line '+attr+'guide="'+g.id+'" x1="0" x2="100" y1="'+cy(g.value)+'" y2="'+cy(g.value)+'"/>').join('');
    let path='',prev=null;
    const dots=[];
    for(let i=0;i<rows.length;i++){
      const {at,value}=rows[i],next=rows[i+1];
      if(!finite(value)){prev=null;continue;}
      const xx=x(at).toFixed(2), yy=cy(value);
      path+=((prev===null || at-prev>90)?'M':'L')+xx+','+yy+' ';
      if(!next || !finite(next.value) || next.at-at>90)dots.push('<span class="trend-dot" style="left:'+xx+'%;top:'+yy+'%"></span>');
      prev=at;
    }
    return '<div class="trend-frame"><div class="trend-axis" aria-hidden="true">'+axis+'</div><div class="trend-plot">'+
      '<svg class="'+(mini?'dish-mini-plot':'spark')+'" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="'+escape(label+' (°'+unit+')')+'">'+
      band+grid+refs+'<path '+attr+'line="reading" d="'+path+'" fill="none"/></svg>'+dots.join('')+
      (!path?'<span class="trend-empty">'+escape(mini?t('No recorded readings','Nessuna lettura registrata'):t('No recent samples','Nessun campione recente'))+'</span>':'')+'</div></div>';
  };
  if(mini){
    const short=finite(first) && finite(last) && last-first<60;
    const when=short?new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}):clock;
    const times=finite(first) && finite(last)?'<div class="trend-times'+(first===last?' single':'')+'"><span>'+when.format(first*1000)+'</span>'+(first===last?'':'<span>'+when.format(last*1000)+'</span>')+'</div>':'';
    return '<figure class="dish-mini" data-mini-trend="'+kind+'"><figcaption>'+escape(label+' · °'+unit)+'</figcaption>'+body()+times+'</figure>';
  }
  const time=finite(first)?'<div class="trend-times"><span>'+clock.format(first*1000)+'</span>'+
    (last-first>=60?'<span>'+clock.format(last*1000)+'</span>':'')+'</div>':'';
  return '<figure data-trend="'+kind+'" class="cook-trend"><figcaption>'+key('trend-reading',label)+
    '<strong>'+escape(finite(current)?degrees(current):'— °'+unit)+'</strong><small>'+escape(status)+'</small></figcaption>'+
    body()+
    time+(legend?'<div class="trend-legend">'+legend+'</div>':'')+'</figure>';
}
