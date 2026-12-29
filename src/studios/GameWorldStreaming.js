const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):min));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

export function normalizeGameWorldStreamingConfig(input={}) {
  const chunkSize=clamp(input.chunkSize,16,512);
  const loadRadius=Math.floor(clamp(input.loadRadius,1,12));
  const unloadRadius=Math.max(loadRadius+1,Math.floor(clamp(input.unloadRadius,loadRadius+1,16)));
  return Object.freeze({
    chunkSize,loadRadius,unloadRadius,
    maxActiveChunks:Math.floor(clamp(input.maxActiveChunks,9,625)),
    maxLoadsPerUpdate:Math.floor(clamp(input.maxLoadsPerUpdate,1,128)),
    lodRings:Object.freeze([
      {maxDistance:1,step:1},
      {maxDistance:2,step:2},
      {maxDistance:4,step:4},
      {maxDistance:unloadRadius,step:8}
    ])
  });
}

export function gameWorldChunkCoordinates(x,z,chunkSize=64) {
  const size=clamp(chunkSize,1,100000);
  return Object.freeze({x:Math.floor((Number(x)||0)/size),z:Math.floor((Number(z)||0)/size)});
}

export function createGameWorldStreamer(options={}) {
  const config=normalizeGameWorldStreamingConfig(options);
  const chunks=new Map();
  let revision=0;
  const keyOf=(x,z)=>x+":"+z;
  const lodFor=distanceInChunks=>config.lodRings.find(ring=>distanceInChunks<=ring.maxDistance)?.step||8;
  function update(position={}) {
    const center=gameWorldChunkCoordinates(position.x,position.z,config.chunkSize);
    const desired=[];
    for(let dz=-config.loadRadius;dz<=config.loadRadius;dz++)for(let dx=-config.loadRadius;dx<=config.loadRadius;dx++){
      const d=Math.max(Math.abs(dx),Math.abs(dz));
      if(d>config.loadRadius)continue;
      desired.push({x:center.x+dx,z:center.z+dz,distance:d,lodStep:lodFor(d),key:keyOf(center.x+dx,center.z+dz)});
    }
    desired.sort((a,b)=>a.distance-b.distance||a.z-b.z||a.x-b.x);
    const limited=desired.slice(0,config.maxActiveChunks);
    const wanted=new Set(limited.map(chunk=>chunk.key));
    const entered=[],retained=[],unloaded=[];
    for(const chunk of limited){
      const existing=chunks.get(chunk.key);
      if(existing){existing.lastSeenRevision=revision+1;existing.distance=chunk.distance;existing.lodStep=chunk.lodStep;retained.push(existing);}
      else if(entered.length<config.maxLoadsPerUpdate){
        const record={...chunk,status:"queued",attempts:0,lastError:null,lastSeenRevision:revision+1};
        chunks.set(chunk.key,record);entered.push(record);
      }
    }
    for(const [key,chunk] of chunks){
      if(wanted.has(key))continue;
      const d=Math.max(Math.abs(chunk.x-center.x),Math.abs(chunk.z-center.z));
      if(d>config.unloadRadius){chunks.delete(key);unloaded.push({...chunk,status:"unloaded"});}
    }
    if(chunks.size>config.maxActiveChunks){
      const farthest=[...chunks.values()].sort((a,b)=>b.distance-a.distance||b.lastSeenRevision-a.lastSeenRevision);
      for(const chunk of farthest.slice(0,chunks.size-config.maxActiveChunks)){
        chunks.delete(chunk.key);unloaded.push({...chunk,status:"unloaded"});
      }
    }
    revision++;
    const activeChunks=[...chunks.values()].sort((a,b)=>a.distance-b.distance||a.z-b.z||a.x-b.x).map(chunk=>Object.freeze({...chunk}));
    return Object.freeze({
      revision,center:Object.freeze(center),
      entered:Object.freeze(entered.map(chunk=>Object.freeze({...chunk}))),
      retained:Object.freeze(retained.map(chunk=>Object.freeze({...chunk}))),
      unloaded:Object.freeze(unloaded),
      activeChunks:Object.freeze(activeChunks),
      pendingLoads:Math.max(0,limited.length-entered.length-retained.length)
    });
  }
  function markLoaded(x,z,metadata={}) {
    const chunk=chunks.get(keyOf(x,z));if(!chunk)return false;
    chunk.status="loaded";chunk.attempts++;chunk.lastError=null;
    chunk.metadata=metadata&&typeof metadata==="object"?{...metadata}:{};return true;
  }
  function markFailed(x,z,error="CHUNK_LOAD_FAILED") {
    const chunk=chunks.get(keyOf(x,z));if(!chunk)return false;
    chunk.status="failed";chunk.attempts++;chunk.lastError=String(error).slice(0,180);return true;
  }
  function retryFailed() {
    const retried=[];
    for(const chunk of chunks.values())if(chunk.status==="failed"){chunk.status="queued";chunk.lastError=null;retried.push({x:chunk.x,z:chunk.z,key:chunk.key});}
    return retried;
  }
  function snapshot() {
    return Object.freeze({revision,config,chunks:Object.freeze([...chunks.values()].map(chunk=>Object.freeze({...chunk})))});
  }
  return Object.freeze({update,markLoaded,markFailed,retryFailed,snapshot,get size(){return chunks.size;}});
}

/** Small self-contained browser runtime used by generated 3D builds. */
export function buildGameWorldStreamingScript() {
  return `window.__NYX_WORLD_STREAMER=(()=>{const active=new Map(),size=32,loadRadius=3,unloadRadius=5,maxChunks=49;let revision=0;const key=(x,z)=>x+':'+z;function update(px,pz){const cx=Math.floor(px/size),cz=Math.floor(pz/size),wanted=[];for(let dz=-loadRadius;dz<=loadRadius;dz++)for(let dx=-loadRadius;dx<=loadRadius;dx++){const d=Math.max(Math.abs(dx),Math.abs(dz));wanted.push({x:cx+dx,z:cz+dz,distance:d,lodStep:d<=1?1:d<=2?2:4,key:key(cx+dx,cz+dz)});}wanted.sort((a,b)=>a.distance-b.distance);const selected=wanted.slice(0,maxChunks),ids=new Set(selected.map(c=>c.key)),entered=[];for(const c of selected){if(active.has(c.key)){const old=active.get(c.key);old.distance=c.distance;old.lodStep=c.lodStep;}else{const chunk={...c,status:'loaded'};active.set(c.key,chunk);entered.push(chunk);}}const unloaded=[];for(const [id,c] of active){if(ids.has(id))continue;if(Math.max(Math.abs(c.x-cx),Math.abs(c.z-cz))>unloadRadius){active.delete(id);unloaded.push(c);}}if(active.size>maxChunks){const farthest=[...active.values()].sort((a,b)=>b.distance-a.distance);for(const chunk of farthest.slice(0,active.size-maxChunks)){active.delete(chunk.key);unloaded.push(chunk);}}revision++;return {revision,center:{x:cx,z:cz},entered,unloaded,activeChunks:[...active.values()].sort((a,b)=>a.distance-b.distance)};}return Object.freeze({update,get size(){return active.size;}});})();`;
}
