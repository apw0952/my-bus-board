/* Official catalog and ETA matching. No estimates are synthesized. */
const StopsCore=(()=>{
 const fixed={
  fuxing:{id:'fuxing',name:'復興南路口',ids:['2327','6021'],fixed:true},
  daan:{id:'daan',name:'大安高工',ids:['2183','6996'],fixed:true},
  guting:{id:'guting',name:'古亭捷運站',ids:['2311','6026','3943','1165603341'],fixed:true}
 };
 const defaults={fuxing:['daan','guting'],daan:['fuxing'],guting:['fuxing']};
 const far=new Set(['3943','2311']);
 const key=(city,rid,sid)=>city+'|'+rid+'|'+sid;
 const normal=s=>String(s??'').replace(/[臺台]/g,'台').replace(/[（）]/g,c=>c==='（'?'(':')').replace(/\s/g,'').toLowerCase();
 function dist(a,b,c,d){const p=Math.PI/180;return 6371000*2*Math.asin(Math.min(1,Math.sqrt(Math.sin((c-a)*p/2)**2+Math.cos(a*p)*Math.cos(c*p)*Math.sin((d-b)*p/2)**2)))}
 function fresh(time,now=Date.now()){const n=parseTime(time);return Number.isFinite(n)&&now-n>=-30000&&now-n<=120000}
 function parseTime(s){return Date.parse(String(s||'').replace(/\//g,'-').replace(' ','T')+(/(?:Z|[+-]\d\d:\d\d)$/.test(String(s||''))?'':'+08:00'))}
 function routes(catalog,origin,destination){
  if(!origin||!destination)return [];
  const a=new Set(origin.ids),b=new Set(destination.ids),found=new Map();
  for(const [city,rid,name,direction,seq] of catalog.paths){
   for(let i=0;i<seq.length;i++){
    const [start,sid,,permission]=seq[i];
    if(!a.has(start)) continue;
    // A route must reach the selected destination AFTER the boarding stop.
    for(let j=i+1;j<seq.length;j++){
     const [end,,toSeq,perm]=seq[j];
     if(!b.has(end)||perm==='1'||toSeq<=seq[i][2])continue;
     // User regularly boards route 18 here for Guting, despite the catalog's alighting-only flag.
     const confirmed18=city==='blobbus'&&rid==='10726'&&direction==='1'&&start==='6021'&&sid==='17029'&&end==='6026';
     if(permission==='-1'&&!confirmed18)continue;
     const k=key(city,rid,sid);
     const candidate={city,rid,name,direction,start,end,sid,stops:j-i,far:origin.id==='guting'&&far.has(start)?'上車遠站':destination.id==='guting'&&far.has(end)?'下車遠站':''};
     if(!found.has(k)||found.get(k).stops>candidate.stops)found.set(k,candidate);
     break;
    }
   }
  }
  const result=[...found.values()];
  // A boarding distance badge is useful only when an eligible route uses
  // a nearer boarding stop. In particular, all Guting→Fuxing routes use
  // the same eastbound stop 2311, the user's usual boarding location.
  if(origin.id==='guting'&&!result.some(r=>!far.has(r.start))){
   for(const r of result)if(r.far==='上車遠站')r.far='';
  }
  return result;
 }
 function etaIndex(city,j){
  const map=new Map();
  for(const x of j.BusInfo||[]){
   const k=key(city,String(x.RouteID),String(x.StopID)),v=Number(x.EstimateTime);
   if(x.EstimateTime===null||x.EstimateTime===''||!Number.isFinite(v))continue;
   const arr=map.get(k)||[];
   if(!arr.some(y=>y.seconds===v && y.go===String(x.GoBack)))arr.push({seconds:v,go:String(x.GoBack)});
   map.set(k,arr);
  }
  return map;
 }
 function rows(routeList,feeds){
   const rows=[];
   for(const r of routeList){
    const feed=feeds[r.city], e=feed?.map.get(key(r.city,r.rid,r.sid))||[];
    const valid=e.filter(x=>x.seconds>=0 && (x.go===r.direction||x.go==='2')).sort((a,b)=>a.seconds-b.seconds);
    const base={...r,stale:!feed||!fresh(feed.time)||!!feed.error};
    if(valid.length)for(const t of valid)rows.push({...base,...t});
    else {const v=e.find(x=>x.seconds<0);rows.push({...base,seconds:v?.seconds??null,go:v?.go??''})}
   }
   const rank=x=>x.seconds!==null&&x.seconds>=0?x.seconds:Infinity;
   return rows.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'zh-Hant',{numeric:true})||a.start.localeCompare(b.start));
 }
 function nearest(catalog,origins,groups,lat,lon,accuracy=0){
   if(!Number.isFinite(accuracy)||accuracy>300)return null;
   const candidates=origins.map(id=>({id,d:Math.min(...(groups[id]?.ids||[]).map(sid=>{const s=catalog.stations[sid];return s?dist(lat,lon,s[2],s[3]):Infinity}))})).sort((a,b)=>a.d-b.d);
   return candidates[0]?.d<=500 && (!candidates[1]||candidates[1].d-candidates[0].d>Math.max(50,accuracy))?candidates[0].id:null;
 }
 function search(catalog,q){
  const needle=normal(q);if(!needle)return [];
  const byName=new Map();
  for(const [id,s] of Object.entries(catalog.stations)){
   if(!normal(s[0]).includes(needle))continue;
   const k=normal(s[0]);const list=byName.get(k)||[];list.push({id,s});byName.set(k,list);
  }
  const results=[];
  for(const list of byName.values()){
   const clusters=[];
   for(const x of list){
    const c=clusters.find(c=>c.every(y=>dist(x.s[2],x.s[3],y.s[2],y.s[3])<=550));
    if(c)c.push(x);else clusters.push([x]);
   }
   for(const c of clusters){const ids=c.map(x=>x.id).sort();const f=Object.values(fixed).find(s=>s.ids.some(id=>ids.includes(id)));
    if(f){if(!results.some(x=>x.id===f.id))results.push({...f,address:c[0].s[1]});continue;}
    results.push({id:'s-'+ids[0],name:c[0].s[0],ids,address:c[0].s[1]});
   }
  }
  return results.sort((a,b)=>Number(normal(b.name)===needle)-Number(normal(a.name)===needle)||a.name.length-b.name.length||a.name.localeCompare(b.name,'zh-Hant')).slice(0,45);
 }
 return {fixed,defaults,dist,fresh,parseTime,routes,etaIndex,rows,nearest,search,key};
})();
if(typeof module!=='undefined')module.exports=StopsCore;
