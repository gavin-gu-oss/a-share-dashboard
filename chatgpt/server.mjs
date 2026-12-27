const reply=(v,type='application/json; charset=utf-8',status=200)=>new Response(typeof v==='string'||v instanceof Uint8Array?v:JSON.stringify(v),{status,headers:{'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
const codes=['000001','000688'];
function summary(v){
 const z=v.TECH,fc=v.FC;
 return {risk:v.risk,row:v.row,meta:v.meta,strategy:z.rules['000001'].strategy_version||'legacy',strategy_hashes:Object.fromEntries(codes.map(k=>[k,z.rules[k]?.long_sample?.sha256||null])),stance:z.stance.today.title,weights:codes.map(k=>z.rules[k].mode==='hold'?.5:.5*z.idx[k].rside.pos),pred:codes.map(k=>Object.fromEntries([5,20].map(h=>{let f=fc.idx[k][h];return [h,[f.q[0].at(-1),f.q[4].at(-1),f.p3.indexOf(Math.max(...f.p3)),f.theta]]})))}
}
const js=v=>JSON.stringify(v).replaceAll('<','\\u003c');
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const dateRe=/^20\d\d-\d\d-\d\d$/;
const sha256Re=/^[0-9a-f]{64}$/;
function recordOK(v){
 const r=v.row,d=r[0];if(!dateRe.test(d)||d<=first.row[0]||d>new Date(Date.now()+28800000).toISOString().slice(0,10)||![1,0].includes(r[3])||![v.SNAP,v.FC,v.TECH].every(x=>x.date===d)||!v.meta.at||!v.meta.src)return false;
 return codes.every((k,i)=>{
 const b=r[i+1],x=v.SNAP.k[k].at(-1),rule=v.TECH.rules?.[k],ls=rule?.long_sample;return rule?.strategy_version==='long-window-v1'&&ls?.last===d&&dateRe.test(ls.first)&&dateRe.test(ls.evaluation_start)&&ls.first<ls.evaluation_start&&ls.evaluation_start<=d&&Number.isInteger(ls.bars)&&ls.bars>=330&&sha256Re.test(ls.sha256)&&Number.isFinite(rule.sharpe_diff)&&rule.mode===(rule.sharpe_diff<=-0.1?'hold':'timing')&&b.length===5&&b.every(n=>Number.isFinite(n)&&n>0)&&b[1]>=Math.max(b[0],b[3])&&b[2]<=Math.min(b[0],b[3])&&x[0]===d&&x[4]===b[3]&&v.SNAP.idx[k].q.last===b[3]&&v.TECH.idx[k].asof===d&&v.TECH.idx[k].d.c===b[3]&&[5,20].every(h=>v.FC.idx[k][h].now===b[3]&&v.FC.idx[k][h].H===h&&v.FC.idx[k][h].q.length===5&&v.FC.idx[k][h].q.every((a,j,q)=>a.every((p,t)=>p>0&&(!j||p>=q[j-1][t])))&&v.FC.idx[k][h].p3.length===3&&v.FC.idx[k][h].p3.every(p=>p>=0&&p<=1)&&v.FC.idx[k][h].q.every(a=>a.length===h&&a.every(Number.isFinite))&&Math.abs(v.FC.idx[k][h].p3.reduce((x,y)=>x+y,0)-1)<.001)
 })
}
async function listing(env){
 const b=env.BUCKET;if(!b)return [];
 let cursor,keys=[];do{const q=await b.list({prefix:'desk/',cursor,limit:1000});keys.push(...q.objects.map(x=>x.key));cursor=q.truncated?q.cursor:undefined}while(cursor);return keys.sort()
}
async function build(env,asof='9999-12-31'){
 const rows=baseline.rows.slice(),days={[first.row[0]]:summary(first)},months=[];
 const keys=await listing(env);const maxDay=keys.filter(x=>x.startsWith('desk/day/')).at(-1)?.split('/').at(-1)||first.row[0];let cut=(Number(maxDay.slice(0,4))-1)+maxDay.slice(4);
 for(const key of keys.filter(k=>k.startsWith('desk/day/')||k.startsWith('desk/month/'))){
 const d=key.split('/').at(-1);if(d>asof||d<=cut)continue;
 const rec=await (await env.BUCKET.get(key)).json();
 if(key.startsWith('desk/day/')){days[d]=rec;rows.push(rec.row)}else months.push(rec)
 }
 if(first.row[0]<=cut)delete days[first.row[0]];return {rows:rows.filter(r=>r[0]>cut),days,months:months.reverse(),sources:baseline.sources}
}
function nav(d,dates,history,platform){
 return '<div class="deskbar"><select aria-label="查看交易日" id="pickday">'+dates.map(x=>'<option '+(x===d?'selected':'')+' value="'+x+'">'+x+(x==='2026-12-17'?' · 原版存档':'')+'</option>').join('')+'</select><small>'+(history?'原项目历史快照 · 不计入独立成绩':esc(platform)+' 独立复盘')+'</small><button type="button" onclick="location.href=location.pathname+location.hash">最新</button><button type="button" onclick="location.reload()">检查更新</button><button id="savepage" type="button">保存网页</button></div>'
}
export default {async fetch(req,env){
 const u=new URL(req.url),path=u.pathname;
 if(req.method==='POST'&&['/api/day','/api/month'].includes(path)){
 if(!env.BUCKET)return reply({error:'storage unavailable'},undefined,503);
 if(req.headers.get('Content-Type')?.split(';')[0]!=='application/json'||req.headers.get('X-Desk-Write')!=='archive-v1'||req.headers.has('Origin'))return reply({error:'invalid client'},undefined,403);
 try{
 if(path==='/api/day'&&u.searchParams.get('seed')==='1'){const k='desk/supplement/themes-5/'+first.row[0];await env.BUCKET.put(k,JSON.stringify(first),{onlyIf:{etagDoesNotMatch:'*'}});const saved=await (await env.BUCKET.get(k)).json();return reply({date:saved.row[0],stored:JSON.stringify(saved)===JSON.stringify(first)})}const txt=await req.text();if(txt.length>650000)throw Error('invalid payload');
 const v=JSON.parse(txt),day=path==='/api/day',d=day?v.row[0]:v.date;
 if(day?!recordOK(v):!(dateRe.test(d)&&typeof v.report==='string'&&typeof v.title==='string'))throw Error('invalid record');
 if(day){
 const z=v.FC.themes,t=v.meta.themeSnapshot;
 if(!z||!t||z.date!==d||t.date!==d||z.total!==44||t.coverage!==z.data.length||z.ranked!==z.data.filter(x=>!x.member).length||z.complete&&(z.data.length!==44||z.ranked!==41)||new Set(z.data.map(x=>x.src_code)).size!==z.data.length||z.data.some(a=>!Number.isFinite(a.close)||a.close!==z.history[a.src_code].at(-1)||a.returns.length!==4||!a.returns.every(Number.isFinite)))throw Error('invalid theme snapshot');
 }
 const key='desk/'+(day?'day/':'month/')+d;
 const put=async(k,x)=>env.BUCKET.put(k,JSON.stringify(x),{onlyIf:{etagDoesNotMatch:'*'}});
 if(day){
 const older=(await listing(env)).filter(k=>k.startsWith('desk/day/')).sort().at(-1);
 if(older&&older>key)throw Error('date conflict');
 v.risk=computeRisk(v);if(!Number.isFinite(v.risk.value))throw Error('invalid risk');
 const obj=await put('desk/full/'+d,v);if(!obj){const existing=await (await env.BUCKET.get('desk/full/'+d)).json();if(JSON.stringify(existing)!==JSON.stringify(v))return reply({error:'immutable'},undefined,409)}
 }
 const payload=day?summary(v):v;
 const ok=await put(key,payload);if(!ok){const existing=await (await env.BUCKET.get(key)).json();if(JSON.stringify(existing)!==JSON.stringify(payload))return reply({error:'immutable'},undefined,409)}
 return reply({saved:!!ok,date:d,existing:!ok})
 }catch{return reply({error:'check input'},undefined,422)}
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return reply('Invalid method','text/plain',405);
 if(path==='/api/calculator.zip')return reply(Uint8Array.from(atob(zip),c=>c.charCodeAt(0)),'application/zip');
 if(path==='/favicon.ico')return new Response(null,{status:204});
 const book=await build(env),dates=Object.keys(book.days).sort().reverse(),d=u.searchParams.get('date')||dates[0];
 if(path==='/api/records')return reply(book);
 if(path==='/api/version')return reply({asof:dates[0],dates,persistent:!!env.BUCKET,compiled:'2026.12.27-r7-long-window-v1',model:'v2-C',strategy:'long-window-v1'});
 if(!dates.includes(d))return reply('无此日快照','text/plain;charset=utf-8',404);
 const hist=false;
 let base;
 if(hist)base=page;
 else{
 let v=d===first.row[0]?((await (await env.BUCKET?.get('desk/supplement/themes-5/'+d))?.json())||first):await (await env.BUCKET.get('desk/full/'+d)).json();
 if(path==='/api/day')return reply(v);
 const visible=d===dates[0]?book:await build(env,d);
 base=page.replace('/*PAYLOAD*/',()=> 'const LIVE='+js(v)+',BOOK='+js(visible)+',SNAP=LIVE.SNAP,FC=LIVE.FC,TECH=LIVE.TECH;');
 }
 const html=base.replace('<!--DESKBAR-->',()=>nav(d,dates,hist,env.DESK_PLATFORM==='Gemini'?'Gemini':'ChatGPT'));
 return reply(html,'text/html; charset=utf-8')
}}