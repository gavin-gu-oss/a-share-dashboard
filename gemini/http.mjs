import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
function tokenOK(actual,expected){
  if(typeof actual!=='string'||typeof expected!=='string')return false;
  const a=Buffer.from(actual),b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b);
}
const secHeaders={'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
// Edge authentication must be enforced by Cloud Run IAM/IAP or an authenticated
// gateway. writeToken controls archive writes and private seed export (/api/calculator.zip);
// optional opts.readToken adds an extra application-layer read gate.
export function makeServer(worker,bucket,writeToken,opts={}){
  if(!bucket||typeof writeToken!=='string'||writeToken.length<32)throw Error('private persistent storage and >=32-character write secret required');
  const readToken=opts.readToken;
  if(readToken!==undefined&&(typeof readToken!=='string'||readToken.length<32))throw Error('readToken must be >=32 characters when configured');
  return createServer(async (req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      const headers=new Headers();
      for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(', '):v);
      const method=req.method||'GET';
      if(!['GET','HEAD','POST'].includes(method)){
        res.writeHead(405,secHeaders);return res.end('Invalid method')
      }
      if(readToken&&!tokenOK(req.headers['x-desk-read'],readToken)){
        res.writeHead(403,secHeaders);return res.end('Forbidden')
      }
      if(url.pathname==='/api/calculator.zip'||url.pathname.endsWith('/calculator.zip')){
        if(!tokenOK(req.headers['x-desk-write'],writeToken)||req.headers.origin){
          res.writeHead(403,secHeaders);return res.end('Forbidden')
        }
      }
      headers.delete('x-desk-read');
      if(method==='POST'){
        if(!['/api/day','/api/month'].includes(url.pathname)||!tokenOK(req.headers['x-desk-write'],writeToken)||req.headers.origin){
          res.writeHead(403,secHeaders);return res.end('Forbidden')
        }
        headers.set('X-Desk-Write','archive-v1')
      }else{
        headers.delete('x-desk-write');
      }
      let body;
      if(method==='POST'){
        let size=0,parts=[];
        for await(const part of req){
          size+=part.length;if(size>650000){res.writeHead(413,secHeaders);return res.end('Too large')}
          parts.push(part)
        }
        body=Buffer.concat(parts)
      }
      const response=await worker.fetch(new Request(url,{method,headers,body}),{BUCKET:bucket,DESK_PLATFORM:'Gemini'});
      res.writeHead(response.status,Object.fromEntries(response.headers.entries()));
      if(method==='HEAD')return res.end();
      res.end(Buffer.from(await response.arrayBuffer()))
    }catch(e){
      if(!res.headersSent)res.writeHead(500,secHeaders);
      res.end('Internal error');
    }
  })
}
