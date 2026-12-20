const encoder = new TextEncoder();

export function normalizeBook({ title, author, language = "en", description = "", chapters = [] } = {}) {
  const cleanChapters = (Array.isArray(chapters) ? chapters : [])
    .map((chapter, index) => ({
      title: String(chapter?.title || "Chapter " + (index + 1)).trim(),
      content: String(chapter?.content || "").trim()
    }))
    .filter(chapter => chapter.title || chapter.content);
  return {
    title: String(title || "Untitled Book").trim() || "Untitled Book",
    author: String(author || "Unknown Author").trim() || "Unknown Author",
    language: String(language || "en").trim() || "en",
    description: String(description || "").trim(),
    chapters: cleanChapters
  };
}

export function validateBook(book) {
  const normalized = normalizeBook(book);
  const errors = [];
  if (!normalized.title) errors.push("Add a book title.");
  if (!normalized.author || normalized.author === "Unknown Author") errors.push("Add an author name.");
  if (!normalized.chapters.length) errors.push("Add at least one chapter.");
  if (!normalized.chapters.some(chapter => chapter.content)) errors.push("Add text to at least one chapter.");
  return { valid: errors.length === 0, errors, book: normalized };
}

/** Mechanical editorial checks; findings are prompts for human review, not claims about story quality. */
export function analyzeBookContinuity(input) {
  const book = normalizeBook(input);
  const findings = [];
  const titles = new Map();
  const paragraphs = new Map();
  for (let index = 0; index < book.chapters.length; index += 1) {
    const chapter = book.chapters[index];
    const titleKey = chapter.title.toLocaleLowerCase();
    if (titles.has(titleKey)) findings.push({ type: "warning", code: "duplicate_chapter_title", message: 'Chapter title "' + chapter.title + '" is repeated.', chapters: [titles.get(titleKey) + 1, index + 1] });
    else titles.set(titleKey, index);
    const words = chapter.content.split(/\\s+/).filter(Boolean).length;
    if (words > 0 && words < 40) findings.push({ type: "review", code: "short_chapter", message: chapter.title + " is very short (" + words + " words); check whether it is intentional.", chapters: [index + 1] });
    for (const paragraph of chapter.content.split(/\\n\\s*\\n/).map(value => value.trim()).filter(Boolean)) {
      const key = paragraph.toLocaleLowerCase().replace(/\\s+/g, " ");
      if (paragraphs.has(key)) findings.push({ type: "warning", code: "repeated_paragraph", message: "A paragraph is repeated in " + paragraphs.get(key) + " and " + chapter.title + ".", chapters: [paragraphs.get(key), chapter.title] });
      else paragraphs.set(key, chapter.title);
    }
  }
  return { chapterCount: book.chapters.length, wordCount: book.chapters.reduce((sum, chapter) => sum + chapter.content.split(/\\s+/).filter(Boolean).length, 0), findings };
}

export function bookToMarkdown(input) {
  const book = normalizeBook(input);
  const parts = ["# " + book.title, "", "**By " + book.author + "**", ""];
  if (book.description) parts.push(book.description, "");
  for (const chapter of book.chapters) parts.push("## " + chapter.title, "", chapter.content, "");
  return parts.join("\n").trim() + "\n";
}

function escapeXml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function textToXhtml(value) {
  return String(value || "").split(/\n{2,}/).map(paragraph =>
    "<p>" + escapeXml(paragraph).replace(/\n/g, "<br/>") + "</p>"
  ).join("\n");
}

export function bookToEpubEntries(input) {
  const result = validateBook(input);
  if (!result.valid) throw new Error(result.errors.join(" "));
  const book = result.book;
  const uid = "urn:uuid:" + (globalThis.crypto?.randomUUID?.() || "nyx-" + Date.now());
  const chapters = book.chapters.map((chapter, index) => ({
    id: "chapter-" + (index + 1),
    href: "text/chapter-" + (index + 1) + ".xhtml",
    title: chapter.title,
    content: chapter.content
  }));
  const manifest = chapters.map(chapter =>
    '<item id="' + chapter.id + '" href="' + chapter.href + '" media-type="application/xhtml+xml"/>'
  ).join("\n");
  const spine = chapters.map(chapter => '<itemref idref="' + chapter.id + '"/>').join("\n");
  const nav = chapters.map((chapter, index) =>
    '<li><a href="' + chapter.href + '">' + escapeXml(chapter.title) + '</a></li>'
  ).join("\n");
  const entries = [
    { name: "mimetype", data: "application/epub+zip", mime: "text/plain" },
    { name: "META-INF/container.xml", data: '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { name: "OEBPS/content.opf", data: '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="' + escapeXml(book.language) + '"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">' + escapeXml(uid) + '</dc:identifier><dc:title>' + escapeXml(book.title) + '</dc:title><dc:creator>' + escapeXml(book.author) + '</dc:creator><dc:language>' + escapeXml(book.language) + '</dc:language><dc:description>' + escapeXml(book.description) + '</dc:description><meta property="dcterms:modified">' + new Date().toISOString().replace(/\.\d{3}Z$/, "Z") + '</meta></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>' + manifest + '</manifest><spine>' + spine + '</spine></package>' },
    { name: "OEBPS/nav.xhtml", data: '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><h1>Contents</h1><ol>' + nav + '</ol></nav></body></html>' },
    ...chapters.map(chapter => ({ name: "OEBPS/" + chapter.href, data: '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="' + escapeXml(book.language) + '"><head><title>' + escapeXml(chapter.title) + '</title></head><body><h1>' + escapeXml(chapter.title) + '</h1>' + textToXhtml(chapter.content) + '</body></html>' }))
  ];
  return entries;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function write16(view, offset, value) { view.setUint16(offset, value, true); }
function write32(view, offset, value) { view.setUint32(offset, value >>> 0, true); }

export function createStoredZip(entries) {
  const localParts = [], centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    write32(lv, 0, 0x04034b50); write16(lv, 4, 20); write16(lv, 6, 0x0800);
    write16(lv, 8, 0); write16(lv, 10, 0); write16(lv, 12, 0);
    write32(lv, 14, crc); write32(lv, 18, data.length); write32(lv, 22, data.length);
    write16(lv, 26, name.length); write16(lv, 28, 0); local.set(name, 30);
    localParts.push(local, data);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    write32(cv, 0, 0x02014b50); write16(cv, 4, 20); write16(cv, 6, 20);
    write16(cv, 8, 0x0800); write16(cv, 10, 0); write16(cv, 12, 0); write16(cv, 14, 0);
    write32(cv, 16, crc); write32(cv, 20, data.length); write32(cv, 24, data.length);
    write16(cv, 28, name.length); write16(cv, 30, 0); write16(cv, 32, 0);
    write16(cv, 34, 0); write16(cv, 36, 0); write32(cv, 38, 0); write32(cv, 42, offset);
    central.set(name, 46); centralParts.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  write32(ev, 0, 0x06054b50); write16(ev, 4, 0); write16(ev, 6, 0);
  write16(ev, 8, entries.length); write16(ev, 10, entries.length);
  write32(ev, 12, centralSize); write32(ev, 16, offset); write16(ev, 20, 0);
  return new Blob([...localParts, ...centralParts, end], { type: "application/epub+zip" });
}

export function buildBookEpub(input) {
  const entries = bookToEpubEntries(input);
  // EPUB requires the mimetype file first and stored without compression.
  return createStoredZip(entries);
}

export function buildBookMarkdown(input) {
  return new Blob([bookToMarkdown(input)], { type: "text/markdown;charset=utf-8" });
}

export function buildBookText(input) {
  const book = normalizeBook(input);
  return new Blob([bookToMarkdown(book).replace(/^# /, "").replace(/^## /gm, "\n")], { type: "text/plain;charset=utf-8" });
}
