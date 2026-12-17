import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
const dir=mkdtempSync(join(tmpdir(),"nyx-epub-test-")),bundle=join(dir,"epub.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/epub-builder.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {buildEpub,inspectEpub,markdownToXhtml}=await import(pathToFileURL(bundle).href);
test("EPUB 3 writer places the required uncompressed mimetype first and creates navigation and chapter files",()=>{
 const epub=buildEpub({title:"A Small Beginning",author:"NYX Creator",markdown:"# Chapter One\n\nA complete chapter with enough words to form a meaningful manuscript and demonstrate a valid publication package."});
 assert.equal(inspectEpub(epub.bytes).valid,true);
 assert.equal(inspectEpub(epub.bytes).firstEntry,"mimetype");
 assert.ok(epub.files.includes("OEBPS/content.opf"));
 assert.ok(epub.files.includes("OEBPS/nav.xhtml"));
 assert.ok(epub.files.includes("OEBPS/chapter-001.xhtml"));
 assert.equal(epub.checks.every(item=>item.passed),true);
});
test("EPUB writer preserves multiple manuscript chapters in navigation and reading order",()=>{
 const epub=buildEpub({title:"Multi Chapter",markdown:"# Opening\n\n"+("Opening content with enough words to be meaningful. ".repeat(3))+"\n\n# Second Chapter\n\n"+("Second chapter content with its own body and details. ".repeat(3))});
 assert.equal(epub.chapterCount,2);
 assert.ok(epub.files.includes("OEBPS/chapter-002.xhtml"));
 assert.equal(epub.checks.every(item=>item.passed),true);
});
test("EPUB chapter conversion preserves Markdown structure while escaping unsafe HTML",()=>{
 const xhtml=markdownToXhtml("# Title\n\nA **bold** paragraph.\n\n- One\n- Two\n\n<script>alert(1)</script>");
 assert.match(xhtml,/<h1>Title<\/h1>/);
 assert.match(xhtml,/<strong>bold<\/strong>/);
 assert.match(xhtml,/<ul>/);
 assert.match(xhtml,/&lt;script&gt;/);
 assert.doesNotMatch(xhtml,/<script>/);
});
test("EPUB writer rejects empty or placeholder-only manuscripts",()=>{
 assert.throws(()=>buildEpub({title:"Empty",markdown:""}),/substantive XHTML chapter/);
});
test("EPUB archive has a valid ZIP end record and stored mimetype",()=>{
 const epub=buildEpub({title:"Book",markdown:"# Chapter\n\n"+("A substantial sentence for EPUB export. ".repeat(5))});
 const path=join(dir,"book.epub");writeFileSync(path,epub.bytes);
 const result=execFileSync("unzip",["-t",path],{encoding:"utf8"});
 assert.match(result,/No errors detected/);
});
test.after(()=>rmSync(dir,{recursive:true,force:true}));
