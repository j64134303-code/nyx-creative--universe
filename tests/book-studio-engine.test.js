import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  analyzeBookContinuity, normalizeBook, validateBook, bookToMarkdown, bookToEpubEntries,
  buildBookEpub, buildBookText
} from "../src/studios/BookStudioEngine.js";

const sample = {
  title: "The <Hidden> City & Sea",
  author: "A. Writer",
  description: "A story & a promise.",
  language: "en",
  chapters: [
    { title: "The Beginning", content: "First paragraph.\n\nSecond paragraph." },
    { title: "The Return", content: "A final chapter." }
  ]
};

test("continuity review detects duplicate chapter titles and repeated paragraphs", () => {
  const report = analyzeBookContinuity({
    title: "Continuity", author: "Writer",
    chapters: [
      { title: "Arrival", content: "A repeated paragraph.\\n\\nA new paragraph with enough words to make the chapter longer than forty words. This sentence adds more detail for the test. Another sentence keeps the chapter comfortably above the short chapter threshold." },
      { title: "arrival", content: "A repeated paragraph.\\n\\nThis is another chapter with sufficient text and more detail. It continues the scene with additional words so it is not flagged as unusually short." }
    ]
  });
  assert.ok(report.findings.some(item => item.code === "duplicate_chapter_title"));
  assert.ok(report.findings.some(item => item.code === "repeated_paragraph"));
  assert.equal(report.chapterCount, 2);
  assert.ok(report.wordCount > 40);
});

test("book validation requires author and meaningful chapter content", () => {
  assert.equal(validateBook(sample).valid, true);
  assert.deepEqual(validateBook({ title: "Empty", chapters: [] }).errors, [
    "Add an author name.", "Add at least one chapter.", "Add text to at least one chapter."
  ]);
});

test("manuscript export preserves chapters and normalizes whitespace", async () => {
  const markdown = bookToMarkdown(sample);
  assert.match(markdown, /^# The <Hidden> City & Sea/);
  assert.match(markdown, /## The Beginning/);
  assert.match(markdown, /Second paragraph\./);
  assert.equal(normalizeBook(sample).chapters.length, 2);
  assert.match(await awaitBlobText(buildBookText(sample)), /The Return/);
});

function awaitBlobText(blob) {
  return blob.text();
}

test("EPUB package contains required mimetype, container, metadata, navigation and chapter XHTML", () => {
  const entries = bookToEpubEntries(sample);
  assert.equal(entries[0].name, "mimetype");
  assert.equal(entries[0].data, "application/epub+zip");
  assert.ok(entries.some(entry => entry.name === "META-INF/container.xml"));
  const opf = entries.find(entry => entry.name === "OEBPS/content.opf").data;
  assert.match(opf, /<dc:title>The &lt;Hidden&gt; City &amp; Sea<\/dc:title>/);
  assert.match(opf, /<dc:creator>A\. Writer<\/dc:creator>/);
  assert.match(entries.find(entry => entry.name === "OEBPS/nav.xhtml").data, /The Beginning/);
  assert.match(entries.find(entry => entry.name === "OEBPS/text/chapter-1.xhtml").data, /First paragraph\./);
});

test("EPUB output is a ZIP archive with the EPUB MIME type", async () => {
  const epub = buildBookEpub(sample);
  assert.equal(epub.type, "application/epub+zip");
  const bytes = new Uint8Array(await epub.arrayBuffer());
  assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
  const archiveText = new TextDecoder().decode(bytes);
  assert.ok(archiveText.includes("application/epub+zip"));
  assert.ok(archiveText.includes("OEBPS/content.opf"));
});

test("invalid books cannot be exported as EPUB", () => {
  assert.throws(() => buildBookEpub({ title: "No chapters", author: "A", chapters: [] }), /Add at least one chapter/);
});


test("book save actions wait for NYX project asset refresh before showing success", async () => {
  const workspace = await readFile(new URL("../src/studios/BookProductionWorkspace.jsx", import.meta.url), "utf8");
  const epubRefresh = workspace.indexOf("await confirmStudioAssetHandoff(onProjectSaved, asset);");
  const epubSuccess = workspace.indexOf('setStatus("Saved ');
  assert.ok(epubRefresh >= 0 && epubSuccess > epubRefresh, "EPUB success must follow awaited project refresh");
  const manuscriptRefresh = workspace.indexOf("await confirmStudioAssetHandoff(onProjectSaved, asset);", epubRefresh + 1);
  const manuscriptSuccess = workspace.indexOf('setStatus("Manuscript saved');
  assert.ok(manuscriptRefresh > epubRefresh && manuscriptSuccess > manuscriptRefresh, "manuscript success must follow awaited project refresh");
});
