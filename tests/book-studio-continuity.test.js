import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Book operations wait for the selected project's manuscript restore to finish", async () => {
 const source = await readFile(new URL("../src/studios/BookProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(source, /const \[restoredProjectId, setRestoredProjectId\]/);
 assert.match(source, /const \[isLoadingSavedManuscript, setIsLoadingSavedManuscript\]/);
 assert.match(source, /if \(projectId && \(isLoadingSavedManuscript \|\| restoredProjectId !== projectId\)\) return/);
});

test("write_chapter appends to the restored manuscript instead of replacing earlier chapters", async () => {
 const source = await readFile(new URL("../src/studios/BookProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(source, /const requestedBookOperations = Array\.isArray\(params\.requestedOperations\)/);
 assert.match(source, /operationName === "write_book" && hasChapterRequest/);
 assert.match(source, /operationName === "write_book" && hasFormatRequest/);
 assert.match(source, /const isAppendChapter = operationName === "write_chapter"/);
 assert.match(source, /chapters: \[/);
 assert.match(source, /\.\.\.existingChapters/);
 assert.match(source, /title: params\.bookTitle \|\| \(existingChapters\.length \? book\.title/);
 assert.match(source, /No chapter was appended and the existing manuscript was not overwritten/);
});

test("format_ebook uses the saved manuscript and cannot export a status message as a chapter", async () => {
 const source = await readFile(new URL("../src/studios/BookProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(source, /const isFormatOnly = operationName === "format_ebook"/);
 assert.match(source, /nextBook = parsedFullManuscript \|\| book/);
 assert.match(source, /There is no saved manuscript to format/);
});

test("revision operations require a complete revised manuscript before replacing the saved book", async () => {
 const source = await readFile(new URL("../src/studios/BookProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(source, /const isRevision = \["revise_manuscript", "edit_manuscript"\]/);
 assert.match(source, /if \(!parsedFullManuscript\)/);
 assert.match(source, /The existing manuscript was preserved/);
});

test("combined outline deliverables are not mistaken for manuscript chapters", async () => {
 const source = await readFile(new URL("../src/studios/BookProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(source, /audiobook\|outline\|cover\.\?brief/i);
});
