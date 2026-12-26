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


const GLTF_COMPONENTS=Object.freeze({5120:{bytes:1,get:"getInt8",signed:true},5121:{bytes:1,get:"getUint8"},5122:{bytes:2,get:"getInt16",signed:true},5123:{bytes:2,get:"getUint16"},5125:{bytes:4,get:"getUint32"},5126:{bytes:4,get:"getFloat32"}});
const GLTF_TYPE_WIDTH=Object.freeze({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16});
function readGLTFAccessor(json,buffers,index){
 const accessor=json?.accessors?.[index],view=Number.isInteger(accessor?.bufferView)?json.bufferViews?.[accessor.bufferView]:null,component=GLTF_COMPONENTS[accessor?.componentType],width=GLTF_TYPE_WIDTH[accessor?.type],buffer=Number.isInteger(view?.buffer)?buffers?.[view.buffer]:null;
 if(!accessor||!view||!component||!width||!buffer)throw new Error("GLTF_ACCESSOR_REFERENCE_INVALID");
 const bytes=buffer instanceof ArrayBuffer?new Uint8Array(buffer):ArrayBuffer.isView(buffer)?new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength):null;
 if(!bytes)throw new Error("GLTF_BUFFER_INVALID");
 const count=Math.max(0,Math.floor(Number(accessor.count)||0)),stride=Number(view.byteStride)||component.bytes*width,start=(Number(view.byteOffset)||0)+(Number(accessor.byteOffset)||0);
 if(count>2000000||stride<component.bytes*width||stride%component.bytes!==0||start<0||start+(count?((count-1)*stride+component.bytes*width):0)>bytes.byteLength)throw new Error("GLTF_ACCESSOR_BOUNDS_INVALID");
 const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),values=new Array(count);
 for(let row=0;row<count;row++){const parts=[];for(let col=0;col<width;col++){const offset=start+row*stride+col*component.bytes;let value=component.bytes===1?data[component.get](offset):data[component.get](offset,true);if(accessor.normalized&&component.signed)value=Math.max(-1,value/(componentTypeMax(accessor.componentType)));else if(accessor.normalized&&!component.signed)value=value/componentTypeMax(accessor.componentType);parts.push(value);}values[row]=width===1?parts[0]:parts;}
 return values;
}
function componentTypeMax(type){return ({5120:127,5121:255,5122:32767,5123:65535,5125:4294967295})[type]||1;}
function triangulateGLTFIndices(indices,mode){
 const out=[];if(mode===4){for(let i=0;i+2<indices.length;i+=3)out.push(indices[i],indices[i+1],indices[i+2]);}
 else if(mode===5){for(let i=0;i+2<indices.length;i++)if(i%2===0)out.push(indices[i],indices[i+1],indices[i+2]);else out.push(indices[i+1],indices[i],indices[i+2]);}
 else if(mode===6){for(let i=1;i+1<indices.length;i++)out.push(indices[0],indices[i],indices[i+1]);}
 else throw new Error("GLTF_PRIMITIVE_MODE_UNSUPPORTED");
 return out;
}
/**
 * Decode glTF 2.0 triangle primitives into renderer-neutral indexed mesh data.
 * Buffers are supplied by the caller after URI/GLB buffer resolution; no remote
 * resource is fetched and no executable content is evaluated.
 */
export function decodeGame3DGLTFMeshes(json={},buffers=[]){
 if(String(json?.asset?.version||"").split(".")[0]!=="2")return {ok:false,meshes:[],errors:["GLTF_2_REQUIRED"]};
 const meshes=[],errors=[];
 (Array.isArray(json.meshes)?json.meshes:[]).forEach((mesh,meshIndex)=>{
  (Array.isArray(mesh?.primitives)?mesh.primitives:[]).forEach((primitive,primitiveIndex)=>{
   try{
    const positionIndex=primitive.attributes?.POSITION;
    if(!Number.isInteger(positionIndex))throw new Error("GLTF_POSITION_ATTRIBUTE_REQUIRED");
    const positions=readGLTFAccessor(json,buffers,positionIndex);
    if(!positions.length||!Array.isArray(positions[0])||positions[0].length!==3)throw new Error("GLTF_POSITION_ACCESSOR_INVALID");
    const normals=Number.isInteger(primitive.attributes?.NORMAL)?readGLTFAccessor(json,buffers,primitive.attributes.NORMAL):[];
    if(normals.length&&normals.length!==positions.length)throw new Error("GLTF_NORMAL_COUNT_MISMATCH");
    const rawIndices=Number.isInteger(primitive.indices)?readGLTFAccessor(json,buffers,primitive.indices):positions.map((_,index)=>index);
    const indices=triangulateGLTFIndices(rawIndices,Number.isInteger(primitive.mode)?primitive.mode:4);
    if(!indices.length||indices.some(index=>!Number.isInteger(index)||index<0||index>=positions.length))throw new Error("GLTF_TRIANGLE_INDEX_INVALID");
    const material=json.materials?.[primitive.material]||{},pbr=material.pbrMetallicRoughness||{};
    meshes.push({id:"mesh-"+meshIndex+"-primitive-"+primitiveIndex,name:clean(mesh.name||"Mesh "+meshIndex,160),positions,normals,indices,material:{name:clean(material.name||"Material",120),baseColorFactor:Array.isArray(pbr.baseColorFactor)?pbr.baseColorFactor.slice(0,4):[1,1,1,1],metallicFactor:Number.isFinite(pbr.metallicFactor)?pbr.metallicFactor:1,roughnessFactor:Number.isFinite(pbr.roughnessFactor)?pbr.roughnessFactor:1,baseColorTextureIndex:Number.isInteger(pbr.baseColorTexture?.index)?pbr.baseColorTexture.index:null,normalTextureIndex:Number.isInteger(material.normalTexture?.index)?material.normalTexture.index:null,emissiveFactor:Array.isArray(material.emissiveFactor)?material.emissiveFactor.slice(0,3):[0,0,0]},source:{meshIndex,primitiveIndex,mode:Number.isInteger(primitive.mode)?primitive.mode:4,attributes:Object.keys(primitive.attributes||{})}});
   }catch(error){errors.push({meshIndex,primitiveIndex,reason:String(error?.message||"GLTF_PRIMITIVE_DECODE_FAILED")});}
  });
 });
 return {ok:meshes.length>0&&errors.length===0,meshes,errors,meshCount:meshes.length};
}
