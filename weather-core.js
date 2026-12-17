/* Public CWA observations and separately labelled Open-Meteo forecast. */
const WeatherCore=(()=>{
 const num=(v,min,max)=>v===null||v===undefined||String(v).trim()===''?null:(Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max?Number(v):null);
 const time=v=>typeof v==='string'?Date.parse(v):NaN;
 const age=(stamp,now)=> (now-time(stamp))/60000;
 const dist=(a,b)=>{const p=Math.PI/180;return 6371000*2*Math.asin(Math.min(1,Math.sqrt(Math.sin((b.lat-a.lat)*p/2)**2+Math.cos(a.lat*p)*Math.cos(b.lat*p)*Math.sin((b.lon-a.lon)*p/2)**2)))};
 function originPoint(catalog,group){
  const points=(group?.ids||[]).map(id=>catalog?.stations?.[id]).filter(x=>x&&num(x[2],-90,90)!==null&&num(x[3],-180,180)!==null);
  if(!points.length)return null;
  return {lat:points.reduce((s,x)=>s+Number(x[2]),0)/points.length,lon:points.reduce((s,x)=>s+Number(x[3]),0)/points.length};
 }
 function parseCwa(json,kind){
  const arr=json?.cwaopendata?.dataset?.Station;
  if(!Array.isArray(arr)||!arr.length)throw Error('CWA station schema');
  return arr.flatMap(s=>{
   const x=s.GeoInfo?.Coordinates?.find(c=>c.CoordinateName==='WGS84');
   const lat=num(x?.StationLatitude,-90,90),lon=num(x?.StationLongitude,-180,180),stamp=s.ObsTime?.DateTime;
   if(lat===null||lon===null||!Number.isFinite(time(stamp))||!s.StationId||!s.StationName)return [];
   const e=s.WeatherElement||{};
   return [{id:s.StationId,name:s.StationName,lat,lon,stamp,kind,temp:num(e.AirTemperature,-50,65),rh:num(e.RelativeHumidity,0,100),wind:num(e.WindSpeed,0,100),
     weather:typeof e.Weather==='string'&&/[^\d\s-]/.test(e.Weather)&&!['X','--','無資料'].includes(e.Weather)?e.Weather:null,
     rain:num(s.RainfallElement?.Past10Min?.Precipitation,0,300)}];
  });
 }
 function apparent(s){
  if(!s||s.temp===null||s.rh===null||s.wind===null)return null;
  const e=6.105*Math.exp(17.27*s.temp/(237.7+s.temp))*s.rh/100;
  return 1.04*s.temp+0.2*e-0.65*s.wind-2.7;
 }
 function select(point,temperature,rain,now=Date.now()){
  const scored=(arr,maxDist,valid)=>arr.map(s=>({...s,distance:dist(point,s),age:age(s.stamp,now)})).filter(s=>s.distance<=maxDist&&s.age>=-2&&valid(s));
  const temps=scored(temperature,5000,s=>s.temp!==null&&s.age<=(s.kind==='synoptic'?35:85));
  temps.sort((a,b)=>(a.distance+Math.max(0,a.age)*25+(a.rh===null||a.wind===null?180:0))-(b.distance+Math.max(0,b.age)*25+(b.rh===null||b.wind===null?180:0))||Number(b.kind==='synoptic')-Number(a.kind==='synoptic'));
  const rains=scored(rain,3000,s=>s.rain!==null&&s.age<=30);
  rains.sort((a,b)=>(a.distance+Math.max(0,a.age)*25)-(b.distance+Math.max(0,b.age)*25));
  const t=temps[0]||null,r=rains[0]||null;
  const alternate=r?rains.find(s=>s.id!==r.id&&s.distance<=2000&&Math.abs(s.age-r.age)<=10&&(s.rain>0)!==(r.rain>0))||null:null;
  return {temperature:t,apparent:apparent(t),rain:r,alternate};
 }
 function forecast(json,now=Date.now()){
  const h=json?.hourly, c=json?.current;
  if(!h||!Array.isArray(h.time)||!Array.isArray(h.precipitation_probability))throw Error('forecast schema');
  const zone=json.utc_offset_seconds;
  if(zone!==28800)throw Error('forecast timezone');
  const next=h.time.map((s,i)=>({end:time(s+'+08:00'),prob:num(h.precipitation_probability[i],0,100)})).find(v=>v.end>now&&v.end-now<=3600000&&v.prob!==null);
  const curStamp=c?.time?time(c.time+'+08:00'):NaN;
  const fresh=Number.isFinite(curStamp)&&now-curStamp>=-120000&&now-curStamp<=3600000;
  return {next:next||null,temp:fresh?num(c.temperature_2m,-50,65):null,apparent:fresh?num(c.apparent_temperature,-70,80):null,stamp:fresh?curStamp:null,lat:num(json.latitude,-90,90),lon:num(json.longitude,-180,180)};
 }
 return {originPoint,parseCwa,select,forecast,dist,apparent};
})();
if(typeof module!=='undefined')module.exports=WeatherCore;
