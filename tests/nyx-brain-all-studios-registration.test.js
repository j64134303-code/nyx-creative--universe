import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
const dir=mkdtempSync(join(tmpdir(),"nyx-all-studios-")),bundle=join(dir,"registry.mjs");
execFileSync("npx",["esbuild","tests/fixtures/nyx-brain-all-adapters-entry.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {registered,capabilities}=await import(pathToFileURL(bundle).href);
test("all twelve NYX studios have one connected specialist adapter in the new Brain",()=>{
 assert.deepEqual([...registered].sort(),["animation","audio","audiobooks","books","characters","comedy","film","games","marketing","music","research","voice"].sort());
});
test("all registered studio capabilities are backed by an adapter and no duplicate IDs exist",()=>{
 const ids=capabilities.map(item=>item.id);
 assert.equal(new Set(ids).size,ids.length);
 const byId=new Map(capabilities.map(item=>[item.id,item]));
 for(const required of ["film.develop","film.retrieve","film.timeline","music.compose","music.songwriting","music.mix_master","books.manuscript","books.export_formats","voice.narrative","games.build_playable","marketing.campaign","marketing.visual_assets","characters.design","characters.render_reference","audio.discover_recordings","audio.design_mix","animation.create","animation.motion_2d","animation.scene_3d","comedy.write_perform","audiobooks.produce","research.investigate"]){assert.ok(ids.includes(required),"Missing "+required);assert.equal(byId.get(required)?.availability,"implemented","Not connected: "+required);}
});
test.after(()=>rmSync(dir,{recursive:true,force:true}));
