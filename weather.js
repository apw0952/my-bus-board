'use strict';
// A separate controller: no awaiting weather in the bus refresh path.
const WeatherBoard=(()=>{
 const W=WeatherCore,$=id=>document.getElementById(id);
 // These are the public download links published by data.gov.tw, not a private member key.
 const cwa=id=>'https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/'+id+'?Authorization=rdec-key-123-45678-011121314&format=JSON';
 const sources=[
   {id:'O-A0003-001',kind:'synoptic',ttl:600000},
   {id:'O-A0001-001',kind:'hourly',ttl:3600000},
   {id:'O-A0002-001',kind:'rain',ttl:600000}
 ];
 const cache=new Map(),fc=new Map();
 let point=null,name='',lastOrigin='',timer=null;
 const fmt=v=>v===null?'—':Math.round(v)+'°C';
 const hm=x=>new Date(x).toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const distance=x=>x<1000?Math.round(x)+' 公尺':(x/1000).toFixed(1)+' 公里';
 function row(label,value){const d=document.createElement('div');const a=document.createElement('strong');a.textContent=label;const b=document.createElement('span');b.textContent=value;d.append(a,b);return d}
 async function json(url){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),18000);
  try{const r=await fetch(url,{signal:c.signal,credentials:'omit',cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(timer)}
 }
 function get(map,key,ttl,loader){
  let entry=map.get(key);
  if(entry?.pending||entry&&Date.now()-entry.at<(entry.error?120000:ttl))return;
  entry={...entry,at:Date.now(),pending:true,error:false};map.set(key,entry);
  Promise.resolve().then(loader).then(data=>{entry.data=data;entry.receivedAt=Date.now();entry.error=false}).catch(()=>{entry.error=true}).finally(()=>{entry.pending=false;entry.at=Date.now();render()});
 }
 function render(){
  if(!point)return;
  const temps=sources.filter(s=>s.kind!=='rain').flatMap(s=>cache.get(s.id)?.data||[]);
  const rainfall=cache.get(sources[2].id)?.data||[];
  const {temperature:t,apparent:a,rain:r,alternate:alt}=W.select(point,temps,rainfall);
  const fentry=fc.get(lastOrigin), f=fentry?.data&&Date.now()-fentry.receivedAt<=45*60000?W.forecast(fentry.data):null;
  const pending=[...cache.values()].some(x=>x.pending)||fentry?.pending;
  let label=r?(r.rain>0?'近10分鐘有雨':alt?'附近雨況不一':'近10分鐘無雨量'):'雨況無觀測';
  if(r&&r.rain===0&&!alt&&t?.weather&&t.age<=35&&!/[雨雪雷]/.test(t.weather))label=t.weather+'・近10分無雨量';
  if(!r&&pending)label='雨況查詢中';
  $('wx-temp').textContent=t?fmt(t.temp):f?.temp!==null&&f?.temp!==undefined?fmt(f.temp)+'（估）':'—';
  $('wx-rain').textContent=label;
  $('wx-feels').textContent=a!==null?'體感 '+fmt(a):!t&&f?.apparent!==null&&f?.apparent!==undefined?'體感估 '+fmt(f.apparent):'';
  $('wx-icon').textContent=r?.rain>0||alt?'☂':r&&t?.weather?.includes('晴')?'☀':r?'☁':'◌';
  $('wx-forecast').textContent=f?.next?'預報 '+hm(f.next.end)+' 前 '+f.next.prob+'%':'';
  $('wx-forecast').hidden=!f?.next;
  const d=$('wx-details');d.replaceChildren();
  d.append(row('查詢位置',name+'（站牌群中心）'));
  if(t){
   d.append(row('氣溫觀測',t.name+' · '+distance(t.distance)+' · '+hm(t.stamp)+' · '+t.temp.toFixed(1)+'°C'));
   d.append(row('天氣現象',t.weather||'測站未提供'));
   d.append(row('體感估算',a===null?'濕度或風速缺值':a.toFixed(1)+'°C（測站氣溫、濕度、風速推算）'));
   d.append(row('氣溫來源','中央氣象署 '+(t.kind==='synoptic'?'10分鐘綜觀觀測':'逐時自動站')));
  } else d.append(row('氣溫觀測',pending?'查詢中':'附近無新鮮有效觀測'+(f?.temp!==null&&f?.temp!==undefined?'；首頁為模型估計':'') ));
  if(r){
   d.append(row('雨量觀測',r.name+' · '+distance(r.distance)+' · '+hm(r.stamp)+' · 前10分鐘 '+r.rain.toFixed(1)+' mm'));
   if(alt)d.append(row('附近另一測站',alt.name+' · '+distance(alt.distance)+' · '+hm(alt.stamp)+' · 前10分鐘 '+alt.rain.toFixed(1)+' mm'));
  }else d.append(row('雨量觀測',pending?'查詢中':'附近無新鮮有效觀測'));
  if(f?.next)d.append(row('降雨預報',hm(f.next.end-3600000)+'–'+hm(f.next.end)+' · '+f.next.prob+'%（Open-Meteo 模型；非現場觀測）'));
  const note=document.createElement('p');note.textContent='雨量為附近測站過去10分鐘的累積，不等於站牌此刻是否下雨。預報為小時尺度模型，非街道級預測。'+([...cache.values()].some(e=>e.error)||fentry?.error?' 部分氣象來源連線失敗。':'');d.append(note);
 }
 function refresh(){
  if(!point||document.hidden)return;
  for(const s of sources)get(cache,s.id,s.ttl,()=>json(cwa(s.id)).then(x=>W.parseCwa(x,s.kind)));
  const p=point, k=lastOrigin;
  get(fc,k,1200000,()=>json('https://api.open-meteo.com/v1/forecast?'+new URLSearchParams({latitude:p.lat.toFixed(5),longitude:p.lon.toFixed(5),current:'temperature_2m,apparent_temperature',hourly:'precipitation_probability',forecast_hours:'3',timezone:'Asia/Taipei'})).then(x=>{W.forecast(x);return x}));
  render();
 }
 function setOrigin(catalog,group){
  const p=W.originPoint(catalog,group);
  if(!p){point=null;$('wx-temp').textContent='—';$('wx-rain').textContent='無站牌座標';$('wx-feels').textContent='';$('wx-forecast').hidden=true;$('wx-details').replaceChildren();return}
  point=p;name=group.name;lastOrigin=p.lat.toFixed(5)+','+p.lon.toFixed(5);refresh();
  if(!timer)timer=setInterval(refresh,60000);
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 return {setOrigin,refresh};
})();
