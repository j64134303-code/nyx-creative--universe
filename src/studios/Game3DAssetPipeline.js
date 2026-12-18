const clean=(v,max=180)=>String(v??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max);
const MAX_ASSET_BYTES=256*1024*1024;
const extOf=name=>(String(name||"").split(".").pop()||"").toLowerCase();

function inspectGLTFSkeletons(json) {
 const nodes=Array.isArray(json.nodes)?json.nodes:[],skins=Array.isArray(json.skins)?json.skins:[],animations=Array.isArray(json.animations)?json.animations:[];
 const result=[],errors=[];
 for(let skinIndex=0;skinIndex<skins.length;skinIndex++){
  const skin=skins[skinIndex]||{},joints=Array.isArray(skin.joints)?skin.joints:[];
  const jointSet=new Set(joints),bones=joints.map((nodeIndex,index)=>{
   const node=nodes[nodeIndex]||{},parentIndex=nodes.findIndex((candidate,candidateIndex)=>candidateIndex!==nodeIndex&&Array.isArray(candidate.children)&&candidate.children.includes(nodeIndex)&&jointSet.has(candidateIndex));
   return {id:"node-"+nodeIndex,name:String(node.name||"Bone "+nodeIndex).slice(0,96),parentId:parentIndex>=0?"node-"+parentIndex:null,nodeIndex,rest:{translation:Array.isArray(node.translation)?{x:node.translation[0],y:node.translation[1],z:node.translation[2]}:node.translation||{x:0,y:0,z:0},rotation:node.rotation?{x:node.rotation[0],y:node.rotation[1],z:node.rotation[2],w:node.rotation[3]}:undefined,scale:Array.isArray(node.scale)?{x:node.scale[0],y:node.scale[1],z:node.scale[2]}:node.scale||{x:1,y:1,z:1}}};
  });
  const jointIndices=joints.filter(index=>!Number.isInteger(index)||index<0||index>=nodes.length);
  if(jointIndices.length)errors.push({skinIndex,reason:"SKIN_JOINT_NODE_INDEX_INVALID",indices:jointIndices});
  const animatedNodeIndices=new Set();
  for(const animation of animations)for(const channel of animation?.channels||[]){const index=channel?.target?.node;if(Number.isInteger(index))animatedNodeIndices.add(index);}
  result.push({skinIndex,name:String(skin.name||"Skin "+skinIndex).slice(0,120),skeletonRoot:Number.isInteger(skin.skeleton)?skin.skeleton:null,boneCount:joints.length,bones,animatedBoneCount:joints.filter(index=>animatedNodeIndices.has(index)).length,inverseBindMatricesAccessor:Number.isInteger(skin.inverseBindMatrices)?skin.inverseBindMatrices:null,rendererBindingRequired:true});
 }
 return {skeletons:result,skeletonErrors:errors};
}

function parseGLTF(json) {
 if(!json||typeof json!=="object"||String(json.asset?.version||"").split(".")[0]!=="2")return {ok:false,reason:"GLTF_2_REQUIRED"};
 const counts={nodes:Array.isArray(json.nodes)?json.nodes.length:0,meshes:Array.isArray(json.meshes)?json.meshes.length:0,materials:Array.isArray(json.materials)?json.materials.length:0,textures:Array.isArray(json.textures)?json.textures.length:0,images:Array.isArray(json.images)?json.images.length:0,skins:Array.isArray(json.skins)?json.skins.length:0,animations:Array.isArray(json.animations)?json.animations.length:0,scenes:Array.isArray(json.scenes)?json.scenes.length:0};
 const errors=[];
 for(const [key,collection] of [["nodes",json.nodes],["meshes",json.meshes],["materials",json.materials],["skins",json.skins],["animations",json.animations]])if(Array.isArray(collection))collection.forEach((item,index)=>{if(!item||typeof item!=="object")errors.push(key+"["+index+"] is invalid");});
 const skeletonInfo=inspectGLTFSkeletons(json);errors.push(...skeletonInfo.skeletonErrors);return {ok:errors.length===0,format:"gltf2",counts,extensions:Array.isArray(json.extensionsUsed)?json.extensionsUsed:[],errors,needsRendererAdapter:true,...skeletonInfo,features:{skeletal:counts.skins>0,animated:counts.animations>0,pbr:counts.materials>0,textured:counts.textures>0||counts.images>0}};
}

export function inspectGame3DAsset({filename="",mimeType="",bytes=null,text=""}={}) {
 const name=clean(filename,240),extension=extOf(name),size=bytes?.byteLength??new TextEncoder().encode(String(text)).byteLength;
 if(!name||size<=0)return {ok:false,reason:"ASSET_EMPTY"};
 if(size>MAX_ASSET_BYTES)return {ok:false,reason:"ASSET_TOO_LARGE",maxBytes:MAX_ASSET_BYTES};
 if(extension==="gltf"){
  let json;try{json=JSON.parse(text||new TextDecoder().decode(bytes));}catch{return {ok:false,reason:"GLTF_JSON_INVALID"};}
  return {...parseGLTF(json),filename:name,mimeType:mimeType||"model/gltf+json",sizeBytes:size};
 }
 if(extension==="glb"){
  if(!bytes||bytes.byteLength<20)return {ok:false,reason:"GLB_HEADER_INVALID"};
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),magic=view.getUint32(0,true),version=view.getUint32(4,true),declared=view.getUint32(8,true),chunkLength=view.getUint32(12,true),chunkType=view.getUint32(16,true);
  if(magic!==0x46546c67||version!==2||declared!==bytes.byteLength||chunkType!==0x4e4f534a||chunkLength>bytes.byteLength-20)return {ok:false,reason:"GLB_CONTAINER_INVALID"};
  let json;try{json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+chunkLength)).replace(/\0+$/g,"").trim());}catch{return {ok:false,reason:"GLB_JSON_CHUNK_INVALID"};}
  return {...parseGLTF(json),filename:name,mimeType:mimeType||"model/gltf-binary",sizeBytes:size,container:"glb"};
 }
 if(extension==="obj"){
  const source=String(text|| (bytes?new TextDecoder().decode(bytes):""));
  const counts={vertices:0,textureCoordinates:0,normals:0,faces:0};
  for(const line of source.split(/\r?\n/)){const trimmed=line.trim();if(trimmed.startsWith("v "))counts.vertices++;else if(trimmed.startsWith("vt "))counts.textureCoordinates++;else if(trimmed.startsWith("vn "))counts.normals++;else if(trimmed.startsWith("f "))counts.faces++;}
  const ok=counts.vertices>0&&counts.faces>0;
  return {ok,reason:ok?null:"OBJ_GEOMETRY_MISSING",format:"obj",filename:name,mimeType:mimeType||"model/obj",sizeBytes:size,counts,needsRendererAdapter:true,features:{mesh:true,uv:counts.textureCoordinates>0,normals:counts.normals>0}};
 }
 if(extension==="fbx")return {ok:true,format:"fbx",filename:name,mimeType:mimeType||"application/octet-stream",sizeBytes:size,needsImporterAdapter:true,warning:"FBX requires a compatible importer adapter before it can be converted to runtime meshes."};
 return {ok:false,reason:"UNSUPPORTED_3D_ASSET_FORMAT",supported:[".gltf",".glb",".obj",".fbx"]};
}

export function createGame3DAssetManifest(assets=[]) {
 const ids=new Set(),items=[];
 for(const raw of Array.isArray(assets)?assets:[]){
  const id=clean(raw?.id||raw?.filename,120);if(!id||ids.has(id))continue;ids.add(id);
  const inspection=raw.inspection||(raw.format?{ok:raw.status==="inspected",format:raw.format,sizeBytes:raw.sizeBytes||0,counts:raw.counts||{},features:raw.features||{},skeletons:raw.skeletons||[],needsRendererAdapter:raw.rendererAdapterRequired===true}:inspectGame3DAsset(raw));
  items.push({id,filename:clean(raw.filename||id,240),format:inspection.format||null,status:inspection.ok?"inspected":"needs-review",sizeBytes:inspection.sizeBytes||0,counts:inspection.counts||{},features:inspection.features||{},skeletons:Array.isArray(inspection.skeletons)?inspection.skeletons:[],rendererAdapterRequired:Boolean(inspection.needsRendererAdapter||inspection.needsImporterAdapter),license:clean(raw.license||"unspecified",160),source:clean(raw.source||"creator-upload",160)});
 }
 return {version:1,assets:items,assetCount:items.length,unlicensedAssets:items.filter(item=>item.license==="unspecified").map(item=>item.id)};
}

export function validateGame3DAssetReferences(sceneGraph={},manifest={}) {
 const known=new Set((manifest.assets||[]).map(asset=>asset.id)),missing=[];
 for(const node of sceneGraph.nodes||[]){const assetId=node.components?.mesh?.assetId;if(assetId&&!known.has(assetId))missing.push({nodeId:node.id,assetId});}
 return {valid:missing.length===0,missing};
}
