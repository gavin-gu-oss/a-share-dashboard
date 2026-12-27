// Adapt Google Cloud Storage to the canonical ChatGPT Worker BUCKET interface.
// No local ephemeral persistence in production, and no overwrites of snapshots.
const keyRe=/^desk\/[a-zA-Z0-9/_-]*$/;
export function adaptBucket(bucket){
  function key(k){if(typeof k!=='string'||!keyRe.test(k)||k.includes('..'))throw Error('invalid archive key');return k}
  return {
    async get(k){
      try {
        const [data]=await bucket.file(key(k)).download();
        return {json:async()=>JSON.parse(data.toString('utf8'))};
      } catch(e){if(Number(e.code)===404)return null;throw e}
    },
    async put(k,data,opts){
      if(opts?.onlyIf?.etagDoesNotMatch!=='*')throw Error('immutable writes required')
      try {
        await bucket.file(key(k)).save(data,{resumable:false,contentType:'application/json',preconditionOpts:{ifGenerationMatch:0}});
        return {saved:true};
      } catch(e){if(Number(e.code)===412)return null;throw e}
    },
    async list({prefix,cursor,limit=1000}){
      const [files,next]=await bucket.getFiles({prefix:key(prefix),pageToken:cursor,maxResults:Math.min(1000,limit),autoPaginate:false});
      return {objects:files.map(f=>({key:f.name})),truncated:!!next?.pageToken,cursor:next?.pageToken};
    }
  }
}
