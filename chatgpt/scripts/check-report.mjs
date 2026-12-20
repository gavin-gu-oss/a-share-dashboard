import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import worker from '../worker/index.js';
const read=path=>fs.readFileSync(path,'utf8');
const api=async path=>worker.fetch(new Request('https://example.org'+path),{});
const day=await (await api('/api/day')).json();
const book=await (await api('/api/records')).json();
const ctx=vm.createContext({window:{},document:{addEventListener(){}},SNAP:day.SNAP,FC:day.FC,TECH:day.TECH,BOOK:book,LIVE:day});
for(const file of ['engine','live','report'])vm.runInContext(read('ui/'+file+'.js'),ctx);
const a=ctx.closes6(),last=a.at(-1);
assert.equal(last[0],day.row[0]);assert.equal(a.length,242);
assert.equal(ctx.since6('2024-03-31',1),'2024-02-29');
assert.equal(ctx.since6('2024-02-29',12),'2023-02-28');
assert.equal(ctx.simulate6(a,book.days).dates.length,0);
assert.equal(ctx.poolGrade6(a,book.days,5)[1],0);
assert.equal(day.risk.value.toFixed(2),'52.19');
assert.equal(day.meta.themeSnapshot.coverage,44);
for(const [i,k] of ['000001','000688'].entries()){
 assert.equal(day.TECH.idx[k].m60.bars.at(-1)[4],last[i+1]);
 for(const h of [5,20]){
 const f=day.FC.idx[k][h];
 assert.equal(f.now,last[i+1]);
 assert.ok(f.q.every((v,j)=>v.length===h&&v.every((n,t)=>!j||n>=f.q[j-1][t])));
 assert.ok(Math.abs(f.p3.reduce((a,b)=>a+b)-1)<.0001);
 }
}
const dates=Array.from({length:21},(_,i)=>['t'+i,100+i,100-i]);
const preds={pred:[{5:[98,105,0,.01],20:[95,110,1,.01]},{5:[95,103,2,.01]}]};
assert.equal(ctx.settle6(dates,0,0,5,preds).match,true);
assert.equal(ctx.settle6(dates,0,1,5,preds).hit,true);
assert.equal(ctx.settle6(dates,0,0,20,preds).hit,false);
assert.equal(ctx.settle6(dates,1,0,20,preds),null);
assert.equal(ctx.direction6(-.02,.02),1);
const record={row:['t0',null,null,1],weights:[.5,.5],meta:{themeSnapshot:day.meta.themeSnapshot}};
const sim=ctx.simulate6(dates.slice(0,2),{t0:record});
assert.equal(sim.net,.999);assert.equal(sim.bm,.999);
const sim2=ctx.simulate6([['t0',100,100],['t1',120,120],['t2',132,132]],{t0:record});
assert.ok(Math.abs(sim2.net-1.0989)<1e-9);assert.equal(sim2.bm,sim2.net);
const due=structuredClone(record);
for(const row of due.meta.themeSnapshot.rows)if(row[2]>0&&row[2]<=5)row[1]*=1.1;
const sample={t0:record,t5:due};
assert.deepEqual([...ctx.poolGrade6(dates,sample,5)],['5 日',1,'+10.00%','+1.22%','+8.78']);
due.meta.themeSnapshot.coverage=43;
assert.equal(ctx.poolGrade6(dates,sample,5)[1],0);
const html=await (await api('/')).text();
for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
console.log('Verified published base, both indices, horizons, calendar boundaries, signal timing, costs, cohort selection and exclusions.');
// Embedded layouts must respond to the visible frame, independent of desktop CSS width.
assert.equal((html.match(/name="viewport"/g)||[]).length,1);
assert.ok(html.includes('@container desk (max-width:660px)'));
assert.ok(html.includes('@container desk (min-width:1024px)'));
const deskBounds=vm.runInNewContext(read('ui/viewport.js').split('(()=>{')[0]+'\ndeskBounds');
function box(options,width,left=0){
 const measured=deskBounds(options);
 assert.equal(measured.width,width);assert.equal(measured.left,left);
}
box({layout:1280,visible:1280,scale:1},1280);
box({layout:1280,clip:{left:445,width:390}},390,445);
box({layout:980,phone:true,screenWidth:393,visible:980},393);
box({layout:980,visible:360,scale:1},360);
box({layout:393,visible:196.5,scale:2},393);
box({layout:390,visible:260,scale:1.5,phone:true,screenWidth:390},390);
box({layout:320,phone:true,screenWidth:393},320);
console.log('Responsive layout regression tests passed');
