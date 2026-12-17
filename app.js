'use strict';
const C=StopsCore,$=id=>document.getElementById(id);
const BASE='https://tcgbusfs.blob.core.windows.net/';
const CITY={blobbus:'臺北',ntpcbus:'新北'};
const KEY='ap-bus-v1';
let catalog=null,feeds={},pairCache=new Map(),busy=false,managing=false,manual=false,dialogMode='',selected=null,toastTimer;
let state=readState(),origin=state.last;
function readState(){
 let s={groups:{},origins:[],dest:{},last:'fuxing'};
 try{const old=JSON.parse(localStorage.getItem(KEY)||'null');if(old&&typeof old==='object'){s.groups=old.groups||{};s.origins=Array.isArray(old.origins)?old.origins:[];s.dest=old.dest||{};s.last=old.last||'fuxing'}}catch{}
 s.groups={...s.groups,...C.fixed};
 s.origins=[...Object.keys(C.fixed),...s.origins.filter(id=>!C.fixed[id]&&s.groups[id])];
 s.origins=[...new Set(s.origins)];
 for(const id of s.origins){s.dest[id]=[...new Set([...(C.defaults[id]||[]),...(Array.isArray(s.dest[id])?s.dest[id]:[])])].filter(x=>x!==id&&s.groups[x]);}
 if(!s.origins.includes(s.last))s.last='fuxing';return s;
}
function persist(){state.last=origin;try{localStorage.setItem(KEY,JSON.stringify(state))}catch{toast('無法保存設定，請確認瀏覽器允許本機儲存')}}
function el(tag,cls,value){const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n}
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function pair(a,b){const k=a+'>'+b;if(!pairCache.has(k))pairCache.set(k,C.routes(catalog,state.groups[a],state.groups[b]));return pairCache.get(k)}
function stationName(id){return state.groups[id]?.name||id}
function populate(){
 const control=$('origin');control.replaceChildren();
 for(const id of state.origins){const o=el('option','',stationName(id));o.value=id;control.append(o)}
 const add=el('option','','＋ 新增起站');add.value='__add';control.append(add);control.value=origin;
}
function switchOrigin(id,byManual=true){
 if(!state.origins.includes(id))return;
 if(byManual){manual=true;$('locstatus').textContent='手動選擇'}
 origin=id;persist();populate();render();updateWeather();window.scrollTo({top:0,behavior:'instant'});
}
function updateWeather(){try{WeatherBoard.setOrigin(catalog,state.groups[origin])}catch(e){console.warn('氣象載入失敗',e)}}
async function autoLocate(){
 $('locstatus').textContent='沿用上次起站・點 ◎ 定位';
 try{
  if(!navigator.permissions?.query)return;
  const permission=await navigator.permissions.query({name:'geolocation'});
  if(permission.state==='granted'&&!manual)locate();
 }catch{}
}
function locate(force=false){
 if(!catalog)return;
 if(!navigator.geolocation){$('locstatus').textContent='無定位功能・使用上次起站';return}
 if(force)manual=false;
 $('locstatus').textContent='定位中…';
 navigator.geolocation.getCurrentPosition(p=>{
  if(manual)return;
  const i=C.nearest(catalog,state.origins,state.groups,p.coords.latitude,p.coords.longitude,p.coords.accuracy);
  if(i){switchOrigin(i,false);$('locstatus').textContent='已自動定位'}
  else $('locstatus').textContent='未靠近常用站・使用上次起站';
 },()=>{if(!manual)$('locstatus').textContent='定位不可用・可手動切換'},{enableHighAccuracy:false,timeout:7000,maximumAge:30000});
}
async function gzipJSON(url,timeout=18000){
 const ac=new AbortController(),t=setTimeout(()=>ac.abort(),timeout);
 try{
  const r=await fetch(url,{signal:ac.signal,cache:'no-store',credentials:new URL(url,location.href).origin===location.origin?'same-origin':'omit'});
  if(!r.ok)throw Error('HTTP '+r.status);
  const buf=await r.arrayBuffer(), bytes=new Uint8Array(buf);
  if(bytes[0]===31&&bytes[1]===139){
   if(!('DecompressionStream' in window))throw Error('瀏覽器不支援 gzip 解壓縮');
   return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  }
  return JSON.parse(new TextDecoder().decode(buf));
 }finally{clearTimeout(t)}
}
async function refresh(){
 if(!catalog||busy||document.hidden)return;
 busy=true;$('refresh').disabled=true;
 try{
  await Promise.all(Object.keys(CITY).map(async city=>{
   try{
    const data=await gzipJSON(BASE+city+'/GetEstimateTime.gz');
    if(!Array.isArray(data.BusInfo)||!data.BusInfo.length||!Number.isFinite(C.parseTime(data.EssentialInfo?.UpdateTime)))throw Error('資料格式錯誤');
    feeds[city]={time:data.EssentialInfo.UpdateTime,map:C.etaIndex(city,data),error:false};
   }catch(e){const previous=feeds[city];feeds[city]=previous?{...previous,error:true}:{time:null,map:new Map(),error:true};console.warn(CITY[city],e)}
   render();
  }));
 }finally{busy=false;$('refresh').disabled=false;render()}
}
function timeLabel(r){
 if(r.seconds===null)return ['暫無資料','inactive'];
 if(r.seconds<0)return [{'-1':'尚未發車','-2':'交管不停靠','-3':'末班已過','-4':'未營運'}[r.seconds]||'暫無資料','inactive'];
 if(r.seconds===0)return ['即將到站','now'];
 return [String(Math.ceil(r.seconds/60)),r.seconds<=180?'soon':''];
}
function quickChoice(rows,preferNear=false){
 let active=rows.filter(r=>r.seconds!==null&&r.seconds>=0&&!r.stale&&r.go!=='2');
 if(preferNear){const near=active.filter(r=>!r.far);if(near.length)return near[0]}
 return active[0]||null;
}
function render(){
 if(!catalog)return;
 const used=new Set(),destinations=state.dest[origin]||[];
 const data=destinations.map(id=>{const routes=pair(origin,id);routes.forEach(r=>used.add(r.city));return {id,routes,rows:C.rows(routes,feeds)}});
 const summary=$('summary');summary.replaceChildren();summary.classList.toggle('one',data.length===1);
 const daan=data.find(x=>x.id==='daan'),guting=data.find(x=>x.id==='guting');
 const dBest=daan&&quickChoice(daan.rows),gBest=guting&&quickChoice(guting.rows,true);
 let highlight='';
 // The user uses Daan within 2 minutes and considers Guting from 4 minutes onward.
 if(origin==='fuxing'&&dBest&&gBest){
  if(Math.ceil(dBest.seconds/60)<=2)highlight='daan';
  else if(Math.ceil(dBest.seconds/60)>=4 && !gBest.far)highlight='guting';
 }
 if(data.length>1)for(const item of data){const best=quickChoice(item.rows,item.id==='guting'),quick=el('div','quick'+(highlight===item.id?' highlight':''));
 quick.classList.add('direction-'+(['daan','guting'].includes(item.id)?item.id:'other'));
 if(highlight===item.id)quick.append(el('span','recommend','優先考慮'));
 const label=el('div','quickname','往 '+stationName(item.id));quick.append(label);
 const time=el('div','quicktime');
 if(best){const [val,kind]=timeLabel(best);time.append(document.createTextNode(val));if(kind!=='now')time.append(el('small','',' 分'));quick.append(time,el('div','quickdetail',best.name+(best.far?' · 遠站':item.id==='guting'?' · 近站':'')))}
 else{time.classList.add('non');time.textContent='暫無即時班次';quick.append(time,el('div','quickdetail',''))}
 summary.append(quick);
 }
 const container=$('boards');container.replaceChildren();
 if(managing&&!C.fixed[origin]){const bar=el('div','managebar');const b=el('button','remove','移除這個起站');b.onclick=()=>{if(confirm('移除 '+stationName(origin)+' 的起站設定？其他起站的目的站不受影響。')){state.origins=state.origins.filter(x=>x!==origin);delete state.dest[origin];switchOrigin('fuxing');toast('已移除起站')}};bar.append(b);container.append(bar)}
 if(!destinations.length)container.append(el('div','empty','尚未設定目的站。'));
 for(const item of data){
  const board=el('article','board direction-'+(['daan','guting'].includes(item.id)?item.id:'other'));const head=el('div','board-head');head.append(el('h2','','往 '+stationName(item.id)));
  if(managing&&!(C.defaults[origin]||[]).includes(item.id)){
   const b=el('button','remove','移除');b.onclick=()=>{state.dest[origin]=state.dest[origin].filter(x=>x!==item.id);persist();render();toast('已移除目的站')};head.append(b)
  }else head.append(el('span','count',item.routes.length+' 條直達路線'));
  board.append(head);
  if(!item.rows.length){board.append(el('div','empty','沒有符合的直達公車。'));container.append(board);continue}
  const longest=Math.max(...item.routes.map(r=>r.stops));
  for(const r of item.rows){
   const [val,kind]=timeLabel(r),row=el('div','bus'+(kind==='inactive'?' inactive-row':''));
   const l=el('div','left');l.append(el('div','route',r.name));
   if(r.far)l.append(el('span','tag far',r.far));
   if(longest-r.stops>=2)l.append(el('span','tag short','少停 '+(longest-r.stops)+' 站'));
   if(r.go==='2'&&r.seconds>=0&&r.seconds!==null)l.append(el('span','tag pre','尚未發車'));
   if(r.stale&&r.seconds!==null)l.append(el('span','tag stale','資料未確認為最新'));
   const t=el('div','eta '+kind,val);if(r.seconds>0)t.append(el('small','',' 分'));
   row.append(l,t);board.append(row)
  }
  if(item.rows.some(r=>r.far))board.append(el('div','subnote',origin==='guting'?'遠站為距捷運入口較遠的上車站牌。':'遠站為距捷運入口較遠的下車站牌。'));
  container.append(board);
 }
 const feedsUsed=[...used].map(city=>({city,feed:feeds[city]}));
 const stamps=feedsUsed.filter(x=>x.feed?.time).map(x=>CITY[x.city]+' '+x.feed.time.split(' ')[1]);
 $('freshness').textContent=stamps.length?'官方 '+stamps.join(' / '):busy?'查詢中':'尚未取得動態';
 const bad=feedsUsed.filter(x=>!x.feed||x.feed.error||!C.fresh(x.feed.time));
 $('warning').hidden=!bad.length;
 if(bad.length)$('warning').textContent=busy&&!stamps.length?'正在取得官方到站資料…':bad.map(x=>CITY[x.city]).join('、')+'動態資料暫時無法確認為最新；若有舊值已標示。';
 $('adddest').disabled=false;
}
function openDialog(mode){
 if(!catalog){toast('站牌資料尚未載入');return}
 dialogMode=mode;selected=null;$('query').value='';$('dialogtitle').textContent=mode==='origin'?'新增起站':'新增目的站';
 $('dialoghint').textContent=mode==='origin'?'選擇一個常用上車站。':'為 '+stationName(origin)+' 新增一個下車站。';
 $('returnwrap').hidden=mode==='origin';$('alsoReturn').checked=false;$('dialogmsg').textContent='';$('save').disabled=true;
 drawResults();$('stationdialog').showModal();$('query').focus();
}
function drawResults(){
 const q=$('query').value.trim(),output=$('searchresults');output.replaceChildren();
 let matches=q?C.search(catalog,q):Object.values(state.groups);
 // Reuse a previous group if the physical station set overlaps.
 const existing=Object.values(state.groups);
 matches=matches.map(m=>existing.find(g=>g.ids.some(id=>m.ids.includes(id)))||m);
 const seen=new Set();
 for(const m of matches){
  if(seen.has(m.id))continue;seen.add(m.id);
  if(dialogMode==='origin'?state.origins.includes(m.id):m.id===origin||(state.dest[origin]||[]).includes(m.id))continue;
  const b=el('button','result'+(selected?.id===m.id?' selected':''));b.type='button';
  const addr=m.address||catalog.stations[m.ids[0]]?.[1]||'';
  b.append(el('strong','',m.name),el('small','',addr+' · '+m.ids.length+' 個實際站位'));
  b.onclick=()=>{selected=m;drawResults();$('save').disabled=false;$('dialogmsg').textContent=dialogMode==='destination'&&!C.routes(catalog,state.groups[origin],m).length?'目前站序沒有直達公車。':'';if(dialogMode==='destination'&&!C.routes(catalog,state.groups[origin],m).length)$('save').disabled=true};
  output.append(b)
 }
 if(!output.children.length)output.append(el('div','empty',q?'沒有符合或可新增的站牌。':'輸入站名搜尋'));
}
function saveSelection(){
 if(!selected)return;const m=selected;
 if(dialogMode==='destination'&&!C.routes(catalog,state.groups[origin],m).length)return;
 state.groups[m.id]=m;pairCache.clear();
 if(dialogMode==='origin'){
  if(!state.origins.includes(m.id))state.origins.push(m.id);state.dest[m.id]=state.dest[m.id]||[];
  $('stationdialog').close();switchOrigin(m.id);toast('已新增起站');
 }else{
  state.dest[origin]=[...new Set([...(state.dest[origin]||[]),m.id])];
  let msg='已新增目的站';
  if($('alsoReturn').checked){
   if(C.routes(catalog,m,state.groups[origin]).length){if(!state.origins.includes(m.id))state.origins.push(m.id);state.dest[m.id]=[...new Set([...(state.dest[m.id]||[]),origin])];msg+='及回程'}
   else msg+='，此方向沒有直達回程';
  }
  $('stationdialog').close();persist();populate();render();toast(msg)
 }
}
$('origin').onchange=e=>{if(e.target.value==='__add'){populate();openDialog('origin')}else switchOrigin(e.target.value)};
$('refresh').onclick=()=>refresh();$('locate').onclick=()=>locate(true);
$('manage').onclick=()=>{managing=!managing;$('manage').setAttribute('aria-pressed',String(managing));$('manage').textContent=managing?'完成':'管理';render()};
$('adddest').onclick=()=>openDialog('destination');
$('query').oninput=()=>{selected=null;$('save').disabled=true;$('dialogmsg').textContent='';drawResults()};
$('stationform').onsubmit=e=>e.preventDefault();$('close').onclick=()=>$('stationdialog').close();$('save').onclick=saveSelection;
document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();refresh()}});
(async()=>{
 populate();
 try{
  catalog=await gzipJSON('catalog.json.gz',25000);
  if(!catalog.stations||!Array.isArray(catalog.paths))throw Error('站序格式錯誤');
  $('catalogdate').textContent='站序資料 '+catalog.dates.blobbus.split(' ')[0];render();refresh();updateWeather();autoLocate();
  setInterval(()=>{if(!document.hidden){render();refresh()}},25000);
 }catch(e){$('boards').replaceChildren(el('div','placeholder','無法載入站牌資料，請重新整理。'));$('locstatus').textContent='站牌資料載入失敗';console.error(e)}
})();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
