import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptBucket} from './storage.mjs';
import {makeServer} from './http.mjs';
const err=code=>Object.assign(Error(String(code)),{code});
function storage(){
  const data=new Map();
  return {
    file(name){return {name,async download(){if(!data.has(name))throw err(404);return [Buffer.from(data.get(name))]},
      async save(value,opt){assert.equal(opt.preconditionOpts.ifGenerationMatch,0);if(data.has(name))throw err(412);data.set(name,value)}}},
    async getFiles({prefix,pageToken,maxResults}){const entries=[...data.keys()].filter(k=>k.startsWith(prefix)).sort();const start=Number(pageToken||0);return [entries.slice(start,start+maxResults).map(name=>({name})),start+maxResults<entries.length?{pageToken:String(start+maxResults)}:null]}
  }
}
test('GCS adapter create-only semantics and pagination', async()=>{
  const b=adaptBucket(storage()),opt={onlyIf:{etagDoesNotMatch:'*'}};
  assert.equal(await b.get('desk/day/1'),null);
  assert.ok(await b.put('desk/day/1','{"a":1}',opt));
  assert.equal(await b.put('desk/day/1','{"a":2}',opt),null);
  assert.deepEqual(await (await b.get('desk/day/1')).json(),{a:1});
  await b.put('desk/day/2','{}',opt);
  const p=await b.list({prefix:'desk/',limit:1});assert.equal(p.truncated,true);
  assert.deepEqual((await b.list({prefix:'desk/',cursor:p.cursor,limit:1})).objects,[{key:'desk/day/2'}]);
  await assert.rejects(()=>b.put('desk/day/2','{}',{}));
  await assert.rejects(()=>b.get('desk/../secret'));
  await assert.rejects(()=>b.get('other/day/1'));
  await assert.rejects(()=>b.get('desk/day/1?x=2'));
});
test('HTTP adapter reuses canonical handler, blocks anonymous seed read and weak writes',async t=>{
  const token='dedicated-test-token-12345678901234567890';
  const worker={async fetch(req,env){return Response.json({platform:env.DESK_PLATFORM,token:req.headers.get('X-Desk-Write'),readToken:req.headers.get('X-Desk-Read'),method:req.method,path:new URL(req.url).pathname,body:req.method==='POST'?await req.text():null})}};
  const server=makeServer(worker,adaptBucket(storage()),token);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  assert.equal((await (await fetch(url)).json()).platform,'Gemini');
  assert.equal((await fetch(url+'/api/calculator.zip')).status,403);
  assert.equal((await fetch(url+'/api/calculator.zip',{headers:{'X-Desk-Write':'archive-v1'}})).status,403);
  assert.equal((await fetch(url+'/api/calculator.zip',{headers:{'X-Desk-Write':token,'Origin':'https://other.example'}})).status,403);
  const seedResp=await fetch(url+'/api/calculator.zip',{headers:{'X-Desk-Write':token}});
  assert.equal(seedResp.status,200);
  const seedBody=await seedResp.json();
  assert.equal(seedBody.path,'/api/calculator.zip');
  assert.equal(seedBody.token,null);
  const post=headers=>fetch(url+'/api/day',{method:'POST',body:'{}',headers:{'content-type':'application/json',...headers}});
  assert.equal((await post({'X-Desk-Write':'archive-v1'})).status,403);
  assert.equal((await post({'X-Desk-Write':token,'Origin':'https://other.example'})).status,403);
  const v=await (await post({'X-Desk-Write':token})).json();assert.equal(v.token,'archive-v1');assert.equal(v.body,'{}')
});
test('HTTP adapter optional readToken enforces application-layer read auth',async t=>{
  const token='dedicated-test-token-12345678901234567890';
  const readToken='dedicated-read-token-12345678901234567890';
  const worker={async fetch(req){return Response.json({ok:true,readHeader:req.headers.get('X-Desk-Read')})}};
  assert.throws(()=>makeServer(worker,adaptBucket(storage()),token,{readToken:'short'}));
  const server=makeServer(worker,adaptBucket(storage()),token,{readToken});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(url)).status,403);
  const ok=await fetch(url,{headers:{'X-Desk-Read':readToken}});
  assert.equal(ok.status,200);
  assert.deepEqual(await ok.json(),{ok:true,readHeader:null});
});
