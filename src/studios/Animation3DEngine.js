const VERTEX = `
attribute vec3 position;
uniform mat4 mvp;
void main(){ gl_Position = mvp * vec4(position, 1.0); }
`;
const FRAGMENT = `
precision mediump float;
uniform vec4 tint;
void main(){ gl_FragColor = tint; }
`;
function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || "WebGL shader compilation failed.";
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}
function matMul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function perspective(fov,aspect,near,far){const f=1/Math.tan(fov/2),nf=1/(near-far);return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0]);}
function translate(x,y,z){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);}
function rotateY(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function rotateX(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function rotateZ(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1]);}
function scale(x,y,z){return new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]);}
function cubeVertices(){return new Float32Array([
-1,-1,1,1,-1,1,1,1,1,-1,-1,1,1,1,1,-1,1,1,
1,-1,-1,-1,-1,-1,-1,1,-1,1,-1,-1,-1,1,-1,1,1,-1,
-1,1,1,1,1,1,1,1,-1,-1,1,1,1,1,-1,-1,1,-1,
-1,-1,-1,1,-1,-1,1,-1,1,-1,-1,-1,1,-1,1,-1,-1,1,
1,-1,1,1,-1,-1,1,1,-1,1,-1,1,1,1,-1,1,1,1,
-1,-1,-1,-1,-1,1,-1,1,1,-1,-1,-1,-1,1,1,-1,1,-1]);}
function sphereVertices(rows=16,cols=24){const v=[];for(let y=0;y<rows;y++){const a=y*Math.PI/rows,b=(y+1)*Math.PI/rows;for(let x=0;x<cols;x++){const c=x*2*Math.PI/cols,d=(x+1)*2*Math.PI/cols;const p=(t,q)=>[Math.sin(t)*Math.cos(q),Math.cos(t),Math.sin(t)*Math.sin(q)];const A=p(a,c),B=p(b,c),C=p(b,d),D=p(a,d);v.push(...A,...B,...C,...A,...C,...D);}}return new Float32Array(v);}
export function create3DAnimationRenderer(canvas,{colour="#b68ae8"}={}){
 if(!canvas)throw new Error("A canvas is required for 3D rendering.");
 const gl=canvas.getContext("webgl",{alpha:false,antialias:true,preserveDrawingBuffer:true});
 if(!gl)throw new Error("WebGL is unavailable on this device; NYX cannot render this 3D scene here.");
 const program=gl.createProgram(),vs=compile(gl,gl.VERTEX_SHADER,VERTEX),fs=compile(gl,gl.FRAGMENT_SHADER,FRAGMENT);
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"3D shader linking failed.");
 gl.useProgram(program);const position=gl.getAttribLocation(program,"position"),mvpLocation=gl.getUniformLocation(program,"mvp"),tint=gl.getUniformLocation(program,"tint");
 const buffers=[cubeVertices(),sphereVertices()].map(data=>{const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);return {buffer,count:data.length/3};});
 gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(.035,.025,.06,1);
 const projection=perspective(Math.PI/4,canvas.width/canvas.height,.1,100);
 const parse=hex=>{const h=/^#[0-9a-f]{6}$/i.test(hex)?hex:"#b68ae8";return [1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);};
 const base=parse(colour);
 function draw(time=0){
  gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const camera=translate(0,0,-8),bodyBob=Math.sin(time*2)*.08,walk=Math.sin(time*3)*.48;
  const rig=[
   {mesh:1,model:matMul(translate(-1.15,1.28+bodyBob,0),scale(.34,.34,.34)),shade:1.05},
   {mesh:0,model:matMul(translate(-1.15,.25+bodyBob,0),scale(.48,.78,.28)),shade:.86},
   {mesh:0,model:matMul(matMul(translate(-1.72,.52+bodyBob,0),rotateZ(-.35+walk*.35)),scale(.17,.66,.18)),shade:.72},
   {mesh:0,model:matMul(matMul(translate(-.58,.52+bodyBob,0),rotateZ(.35-walk*.35)),scale(.17,.66,.18)),shade:.94},
   {mesh:0,model:matMul(matMul(translate(-1.43,-.82+bodyBob,0),rotateZ(walk*.45)),scale(.2,.66,.22)),shade:.78},
   {mesh:0,model:matMul(matMul(translate(-.88,-.82+bodyBob,0),rotateZ(-walk*.45)),scale(.2,.66,.22)),shade:.9},
   {mesh:1,model:matMul(translate(1.55,.1+Math.sin(time*1.3)*.42,-.25),scale(.72,.72,.72)),shade:1.18}
  ];
  rig.forEach(part=>{
   const item=buffers[part.mesh];gl.bindBuffer(gl.ARRAY_BUFFER,item.buffer);gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);
   const model=matMul(camera,part.model);gl.uniformMatrix4fv(mvpLocation,false,matMul(projection,model));
   gl.uniform4f(tint,Math.min(1,base[0]*part.shade),Math.min(1,base[1]*part.shade),Math.min(1,base[2]*part.shade),1);
   gl.drawArrays(gl.TRIANGLES,0,item.count);
  });
 }
 return {draw,dispose(){buffers.forEach(x=>gl.deleteBuffer(x.buffer));gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);}};
}
