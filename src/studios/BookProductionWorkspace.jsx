import React, { useEffect, useMemo, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { listProjectAssets, saveProjectAsset } from "./ProjectAssets";
import { analyzeBookContinuity, buildBookEpub, buildBookMarkdown, buildBookText, normalizeBook, validateBook } from "./BookStudioEngine";

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeName(value) {
  return String(value || "nyx-book").normalize("NFKD").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "nyx-book";
}

function parseSavedBookMarkdown(markdown, metadata = {}) {
  const source = String(markdown || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const title = source.match(/^#\s+(.+)$/m)?.[1]?.trim() || metadata.title || "Untitled Book";
  const author = source.match(/^\*\*By\s+(.+?)\*\*$/m)?.[1]?.trim() || metadata.author || "";
  const chapterMatches = [...source.matchAll(/^##\s+(.+)$/gm)];
  if (!chapterMatches.length) return null;
  const chapters = chapterMatches.map((match, index) => {
    const start = match.index + match[0].length;
    const end = chapterMatches[index + 1]?.index ?? source.length;
    return { title: match[1].trim(), content: source.slice(start, end).trim() };
  }).filter(chapter => chapter.content);
  if (!chapters.length) return null;
  const firstChapterIndex = chapterMatches[0].index;
  const preface = source.slice(0, firstChapterIndex)
    .replace(/^#\s+.+(?:\n|$)/m, "")
    .replace(/^\*\*By\s+.+?\*\*(?:\n|$)/m, "")
    .trim();
  return normalizeBook({
    title,
    author,
    description: preface,
    language: metadata.language || "en",
    chapters
  });
}

export default function BookProductionWorkspace({ projectId, onProjectSaved, onOperationCompleted, onOperationFailed, execution }) {
  const handledExecution = useRef("");
  const [title, setTitle] = useState("Untitled Book");
  const [author, setAuthor] = useState("");
  const [description, setDescription] = useState("");
  const [storyBible, setStoryBible] = useState({ characters: "", setting: "", timeline: "", style: "" });
  const [language, setLanguage] = useState("en");
  const [chapters, setChapters] = useState([{ title: "Chapter 1", content: "" }]);
  const [activeChapter, setActiveChapter] = useState(0);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [restoredProjectId, setRestoredProjectId] = useState(null);
  const [isLoadingSavedManuscript, setIsLoadingSavedManuscript] = useState(false);
  const book = useMemo(() => normalizeBook({ title, author, description, language, chapters }), [title, author, description, language, chapters]);
  const validation = useMemo(() => validateBook(book), [book]);
  const continuity = useMemo(() => analyzeBookContinuity(book), [book]);
  const baseName = safeName(title);
  const updateChapter = (patch) => setChapters(items => items.map((item, index) => index === activeChapter ? { ...item, ...patch } : item));

  // A project selection must restore its actual manuscript, not only its ID and file list.
  useEffect(() => {
    let active = true;
    if (!projectId) {
      setTitle("Untitled Book"); setAuthor(""); setDescription("");
      setLanguage("en"); setChapters([{ title: "Chapter 1", content: "" }]);
      setActiveChapter(0); setStatus(""); setError("");
      setRestoredProjectId(null); setIsLoadingSavedManuscript(false);
      return () => { active = false; };
    }
    setIsLoadingSavedManuscript(true);
    setRestoredProjectId(null);
    setTitle("Untitled Book"); setAuthor(""); setDescription("");
    setLanguage("en"); setChapters([{ title: "Chapter 1", content: "" }]);
    setActiveChapter(0);
    setStatus("Loading this project's saved manuscript…");
    setError("");
    (async () => {
      try {
        const assets = await listProjectAssets({ projectId, studioId: "books" });
        if (!active) return;
        // Only restore explicitly saved manuscript deliverables. Broad title matching
        // ("story", "book", etc.) can accidentally open test notes or a Story Bible.
        const manuscriptAssets = assets
          .filter(asset => {
            const fileName = String(asset.file_name || "").toLowerCase();
            const deliverableType = String(asset.metadata?.deliverableType || "").toLowerCase();
            if (!asset.signedUrl) return false;
            if (/test|story-bible|continuity|outline|notes/.test(fileName)) return false;
            if (["story-bible", "book-test", "test-document"].includes(deliverableType)) return false;
            return deliverableType === "editable-book-manuscript" ||
              /-manuscript\.md$/i.test(fileName);
          })
          .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

        let manuscriptAsset = null;
        let restored = null;
        for (const candidate of manuscriptAssets) {
          const response = await fetch(candidate.signedUrl);
          if (!response.ok) continue;
          const markdown = await response.text();
          const parsed = parseSavedBookMarkdown(markdown, candidate.metadata || {});
          // Reject test fixtures and empty shells even if they carry a manuscript filename.
          const wordCount = markdown.trim().split(/\s+/).filter(Boolean).length;
          const looksLikeTest = /(?:^|[\s_-])test(?:$|[\s_-])/i.test(
            String(candidate.file_name || "") + " " + String(candidate.metadata?.title || parsed?.title || "")
          );
          if (!parsed || looksLikeTest || wordCount < 80) continue;
          manuscriptAsset = candidate;
          restored = parsed;
          break;
        }
        if (!manuscriptAsset || !restored) {
          setTitle("Untitled Book"); setAuthor(""); setDescription("");
          setLanguage("en"); setChapters([{ title: "Chapter 1", content: "" }]);
          setActiveChapter(0); setStatus("No saved novel manuscript was found. Test files and Story Bibles are not treated as the novel.");
          setRestoredProjectId(projectId); setIsLoadingSavedManuscript(false);
          return;
        }
        setTitle(restored.title); setAuthor(restored.author); setDescription(restored.description);
        setLanguage(restored.language); setChapters(restored.chapters); setActiveChapter(0);
        setStatus("Loaded " + manuscriptAsset.file_name + " from this project's saved files.");
        setRestoredProjectId(projectId); setIsLoadingSavedManuscript(false);
      } catch (err) {
        if (active) {
          setStatus("");
          setError(err.message || "Could not restore this project's saved manuscript.");
          setRestoredProjectId(projectId); setIsLoadingSavedManuscript(false);
        }
      }
    })();
    return () => { active = false; };
  }, [projectId]);
  const addChapter = () => {
    const next = chapters.length + 1;
    setChapters(items => [...items, { title: "Chapter " + next, content: "" }]);
    setActiveChapter(chapters.length);
  };
  const runExport = (format) => {
    setError(""); setStatus("");
    try {
      if (!validation.valid) throw new Error(validation.errors.join(" "));
      const blob = format === "epub" ? buildBookEpub(book) : format === "markdown" ? buildBookMarkdown(book) : buildBookText(book);
      const extension = format === "epub" ? "epub" : format === "markdown" ? "md" : "txt";
      downloadBlob(blob, baseName + "." + extension);
      setStatus("Your " + extension.toUpperCase() + " export was generated and downloaded.");
    } catch (err) { setError(err.message || "The book export failed."); }
  };
  const saveToNyx = async () => {
    setError(""); setStatus("");
    if (!projectId) { setError("Open or create a NYX project before saving this book."); return; }
    if (!validation.valid) { setError(validation.errors.join(" ")); return; }
    setBusy("save");
    try {
      const epub = buildBookEpub(book);
      const file = new File([epub], baseName + ".epub", { type: "application/epub+zip" });
      const asset = await saveProjectAsset({
        projectId, studioId: "books", file, assetType: "document",
        metadata: { deliverableType: "ebook-epub", title: book.title, author: book.author, language: book.language, chapterCount: book.chapters.length, exportVersion: 1 }
      });
      await confirmStudioAssetHandoff(onProjectSaved, asset);
      setStatus("Saved " + file.name + " to this NYX project's Files.");
    } catch (err) { setError(err.message || "NYX could not save the book."); }
    finally { setBusy(""); }
  };
  useEffect(() => {
    if (!execution?.id || execution.studioId !== "books" || handledExecution.current === execution.id) return;
    // Wait until the selected project's manuscript has been restored so a
    // continuation cannot race the loader or accidentally use another project's state.
    if (projectId && (isLoadingSavedManuscript || restoredProjectId !== projectId)) return;
    const operation = (execution.plan?.operations || []).find(item =>
      item.studioId === "books" && ["write_book", "write_chapter", "format_ebook", "revise_manuscript", "edit_manuscript"].includes(item.operation)
    );
    if (!operation) return;
    const params = operation.parameters || {};
    const requestedBookOperationNames = new Set(Array.isArray(params.requestedOperations)
      ? params.requestedOperations.map(item => item?.operation).filter(Boolean)
      : [operation.operation]);
    const requireOperationTag = (execution.allOperations || execution.plan?.operations || []).length > 1;
    const plannedBookText = (execution.output?.deliverables || []).filter(item => {
      const studioMatches = requireOperationTag ? item.studioId === "books" : (!item.studioId || item.studioId === "books");
      const operationMatches = !item.operation || item.operation === operation.operation ||
        (operation.operation === "write_book" && requestedBookOperationNames.has(item.operation));
      return typeof item?.content === "string" && String(item.content).trim().length > 0 &&
        !/audiobook|outline|cover.?brief/i.test(String(item.type || "") + " " + String(item.title || "")) &&
        (item.studioId === "books" || /book|chapter|manuscript|novel|short.?story/i.test(String(item.type || "") + " " + String(item.title || ""))) &&
        studioMatches && operationMatches &&
        !/screenplay|film.?script|voice.?over|audiobook/i.test(String(item.type || "") + " " + String(item.title || "")) &&
        !/mp4|playback verified|project:\/\//i.test(item.content.slice(0, 240));
    });
    const operationName = operation.operation;
    const requestedBookOperations = Array.isArray(params.requestedOperations)
      ? params.requestedOperations.map(item => item?.operation).filter(Boolean)
      : [operationName];
    const hasNewBookRequest = requestedBookOperations.includes("write_book");
    const hasChapterRequest = requestedBookOperations.includes("write_chapter");
    const hasRevisionRequest = requestedBookOperations.some(name => ["revise_manuscript", "edit_manuscript"].includes(name));
    const hasFormatRequest = requestedBookOperations.includes("format_ebook");
    const isAppendChapter = operationName === "write_chapter" ||
      (operationName === "write_book" && hasChapterRequest && !hasNewBookRequest && !hasRevisionRequest);
    const isFormatOnly = operationName === "format_ebook" ||
      (operationName === "write_book" && hasFormatRequest && !hasNewBookRequest && !hasChapterRequest && !hasRevisionRequest);
    const isRevision = ["revise_manuscript", "edit_manuscript"].includes(operationName) ||
      (operationName === "write_book" && hasRevisionRequest && !hasNewBookRequest);
    const existingChapters = (book.chapters || []).filter(chapter => String(chapter.content || "").trim());
    const parameterChapter = String(params.chapterText || params.manuscriptText || params.content || "").trim();
    const responseChapter = String(execution.output?.response || "").trim();
    const fallbackChapter = parameterChapter.length > 0 ? parameterChapter :
      responseChapter.length > 0 && !/prepared the production work order|deliverable.*pending|playback verified|project:\/\//i.test(responseChapter)
        ? responseChapter : "";
    const deliverables = plannedBookText.length ? plannedBookText :
      (!isFormatOnly && fallbackChapter ? [{ title: params.chapterTitle || params.title || "Chapter 1", type: "book-chapter", content: fallbackChapter }] : []);
    const fullManuscriptSource =
      plannedBookText.find(item =>
        /manuscript|full.?book|complete.?book|novel/i.test(String(item.type || "") + " " + String(item.title || "")) ||
        (/^#\s+.+/m.test(item.content) && /^##\s+.+/m.test(item.content))
      )?.content ||
      (/^#\s+.+/m.test(parameterChapter) && /^##\s+.+/m.test(parameterChapter) ? parameterChapter : "") ||
      (/^#\s+.+/m.test(responseChapter) && /^##\s+.+/m.test(responseChapter) ? responseChapter : "");
    const parsedFullManuscript = fullManuscriptSource
      ? parseSavedBookMarkdown(fullManuscriptSource, { title: params.title || title, author: params.author || author, language: params.language || language })
      : null;
    let nextBook = null;
    if (isFormatOnly) {
      nextBook = parsedFullManuscript || book;
      if (!nextBook.chapters.some(chapter => String(chapter.content || "").trim())) {
        handledExecution.current = execution.id;
        const reason = "There is no saved manuscript to format. Write or select a manuscript first.";
        setError(reason); onOperationFailed?.({ studioId:"books", operation:operationName, error:reason, message:"The ebook export was not created from an empty or unrelated document." });
        return;
      }
    } else if (isRevision) {
      if (!parsedFullManuscript) {
        handledExecution.current = execution.id;
        const reason = "The revision did not include a complete revised manuscript. NYX kept the saved manuscript unchanged.";
        setError(reason); onOperationFailed?.({ studioId:"books", operation:operationName, error:reason, message:"The existing manuscript was preserved; a partial revision was not saved as a replacement book." });
        return;
      }
      nextBook = parsedFullManuscript;
    } else if (isAppendChapter && existingChapters.length && !parsedFullManuscript) {
      if (!deliverables.length) {
        handledExecution.current = execution.id;
        const reason = "Books did not return a complete new chapter. The existing manuscript was preserved.";
        setError(reason); onOperationFailed?.({ studioId:"books", operation:operationName, error:reason, message:"No chapter was appended and the existing manuscript was not overwritten." });
        return;
      }
      nextBook = normalizeBook({
        title: params.bookTitle || (existingChapters.length ? book.title : params.title || deliverables[0].title || "Untitled Book"),
        author: params.author || book.author || "NYX Creator",
        description: params.description || book.description,
        language: params.language || book.language,
        chapters: [
          ...existingChapters,
          ...deliverables.map((item, index) => ({ title: item.title || "New Chapter " + (index + 1), content: item.content }))
        ]
      });
    } else {
      if (!parsedFullManuscript && !deliverables.length) {
        handledExecution.current = execution.id;
        const reason = "The chat request reached Books, but NYX did not return complete book or chapter text to save.";
        setError(reason); onOperationFailed?.({ studioId:"books", operation:operationName, error:reason, message:"Books could not create a saved manuscript. Independent studios will continue." });
        return;
      }
      nextBook = parsedFullManuscript || normalizeBook({
        title: params.title || deliverables[0].title || "Untitled Book",
        author: params.author || (isAppendChapter ? book.author : author) || "NYX Creator",
        description: params.description || (isAppendChapter ? book.description : description),
        language: params.language || (isAppendChapter ? book.language : language),
        chapters: deliverables.map((item, index) => ({ title: item.title || "Chapter " + (index + 1), content: item.content }))
      });
    }
    if (!nextBook || !nextBook.chapters.some(chapter => String(chapter.content || "").trim())) {
      handledExecution.current = execution.id;
      const reason = "The resulting manuscript has no complete chapter content; the previous saved manuscript was preserved.";
      setError(reason); onOperationFailed?.({ studioId:"books", operation:operationName, error:reason });
      return;
    }
    handledExecution.current = execution.id;
    setTitle(nextBook.title); setAuthor(nextBook.author); setDescription(nextBook.description);
    setLanguage(nextBook.language); setChapters(nextBook.chapters); setActiveChapter(0);
    setStatus("Book content generated from your chat instruction. Saving the manuscript and ebook…");
    if (!projectId) { const reason="No project is available to save the manuscript."; setError("Book content was generated, but "+reason); onOperationFailed?.({studioId:"books",operation:operation.operation,error:reason}); return; }
    (async () => {
      setBusy("save");
      try {
        const manuscript = new File([buildBookMarkdown(nextBook)], safeName(nextBook.title) + "-manuscript.md", { type: "text/markdown;charset=utf-8" });
        const manuscriptAsset = await saveProjectAsset({ projectId, studioId: "books", file: manuscript, assetType: "document", metadata: { deliverableType: "editable-book-manuscript", title: nextBook.title, author: nextBook.author, chapterCount: nextBook.chapters.length, createdFromChat: true, studioExecutionId: execution.id, studioOperation: operation.operation, productionRunId: execution.productionRunId || null } });
        await confirmStudioAssetHandoff(onProjectSaved, manuscriptAsset, execution.id);
        if (validateBook(nextBook).valid) {
          const epub = new File([buildBookEpub(nextBook)], safeName(nextBook.title) + ".epub", { type: "application/epub+zip" });
          const epubAsset = await saveProjectAsset({ projectId, studioId: "books", file: epub, assetType: "document", metadata: { deliverableType: "ebook-epub", title: nextBook.title, author: nextBook.author, language: nextBook.language, chapterCount: nextBook.chapters.length, createdFromChat: true, studioExecutionId: execution.id, studioOperation: operation.operation, productionRunId: execution.productionRunId || null } });
          await confirmStudioAssetHandoff(onProjectSaved, epubAsset, execution.id);
          setStatus("Book manuscript and EPUB generated from chat and saved to NYX Project Files.");
        } else setStatus("Book manuscript saved. Add any missing book details to export the EPUB.");
        onOperationCompleted?.({studioId:"books",operation:operation.operation,executionId:execution.id});
      } catch (err) { setError(err.message || "Book content generated but could not be saved."); onOperationFailed?.({studioId:"books",operation:operation.operation,error:err.message||"Book manuscript save failed."}); }
      finally { setBusy(""); }
    })();
  }, [execution, projectId, onProjectSaved, onOperationCompleted, onOperationFailed, isLoadingSavedManuscript, restoredProjectId, book]);

  const saveStoryBible = async () => {
    setError(""); setStatus("");
    if (!projectId) { setError("Open or create a NYX project before saving story continuity notes."); return; }
    const sections = [
      ["Characters and relationships", storyBible.characters],
      ["Setting and world rules", storyBible.setting],
      ["Timeline and continuity", storyBible.timeline],
      ["Voice, point of view and style", storyBible.style]
    ].filter(([, value]) => String(value || "").trim());
    if (!sections.length) { setError("Add at least one continuity note before saving the story bible."); return; }
    setBusy("bible");
    try {
      const content = "# " + book.title + " — Story Bible\n\n" + sections.map(([heading, value]) => "## " + heading + "\n\n" + value.trim()).join("\n\n") + "\n";
      const file = new File([content], baseName + "-story-bible.md", { type: "text/markdown;charset=utf-8" });
      const asset = await saveProjectAsset({ projectId, studioId: "books", file, assetType: "document", metadata: { deliverableType: "story-bible", title: book.title, sections: sections.map(([heading]) => heading) } });
      await confirmStudioAssetHandoff(onProjectSaved, asset);
      setStatus("Story bible saved separately in NYX Project Files; it is not inserted into the reader-facing book.");
    } catch (err) { setError(err.message || "NYX could not save the story bible."); }
    finally { setBusy(""); }
  };

  const saveManuscript = async () => {
    setError(""); setStatus("");
    if (!projectId) { setError("Open or create a NYX project before saving this manuscript."); return; }
    if (!validation.valid) { setError(validation.errors.join(" ")); return; }
    setBusy("manuscript");
    try {
      const blob = buildBookMarkdown(book);
      const file = new File([blob], baseName + "-manuscript.md", { type: "text/markdown;charset=utf-8" });
      const asset = await saveProjectAsset({
        projectId, studioId: "books", file, assetType: "document",
        metadata: { deliverableType: "editable-book-manuscript", title: book.title, author: book.author, chapterCount: book.chapters.length }
      });
      await confirmStudioAssetHandoff(onProjectSaved, asset);
      setStatus("Manuscript saved to NYX Project Files.");
    } catch (err) { setError(err.message || "NYX could not save the manuscript."); }
    finally { setBusy(""); }
  };

  return (
    <section className="nyx-book-workspace" aria-label="Book production workspace">
      <style>{`
        .nyx-book-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}
        .nyx-book-workspace h2{margin:0 0 5px;font-size:15px}.nyx-book-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
        .nyx-book-fields{display:grid;grid-template-columns:1fr 1fr;gap:8px}.nyx-book-fields .wide{grid-column:1/-1}
        .nyx-book-workspace input,.nyx-book-workspace textarea{box-sizing:border-box;width:100%;min-width:0;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
        .nyx-book-workspace textarea{min-height:190px;resize:vertical;line-height:1.6}.nyx-book-workspace label{display:block;margin-bottom:5px;color:#cbb9db;font-size:10px}
        .nyx-book-chapters{display:flex;gap:6px;overflow-x:auto;margin:12px 0}.nyx-book-chapters button,.nyx-book-actions button{flex:0 0 auto;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}
        .nyx-book-chapters button[aria-pressed=true]{border-color:#b78ae8;background:#39244d}.nyx-book-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}.nyx-book-actions button.primary{background:#7137a5;border-color:#9b63c8}
        .nyx-book-workspace button:disabled{opacity:.5}.nyx-book-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-book-error{margin-top:9px;color:#ffb4c5;font-size:11px}.nyx-book-count{margin-top:7px;color:#8f829c;font-size:10px}
        @media(max-width:390px){.nyx-book-fields{grid-template-columns:1fr}.nyx-book-fields .wide{grid-column:auto}}
      `}</style>
      <h2>Book production</h2>
      <p>Write and organize chapters, export a valid EPUB ebook, or save the manuscript and ebook into your NYX project.</p>
      <div className="nyx-book-fields">
        <div><label htmlFor="nyx-book-title">Book title</label><input id="nyx-book-title" value={title} onChange={event => setTitle(event.target.value)} /></div>
        <div><label htmlFor="nyx-book-author">Author</label><input id="nyx-book-author" value={author} onChange={event => setAuthor(event.target.value)} placeholder="Author name" /></div>
        <div className="wide"><label htmlFor="nyx-book-description">Description</label><textarea id="nyx-book-description" style={{minHeight:65}} value={description} onChange={event => setDescription(event.target.value)} placeholder="Book description / blurb" /></div>
        <div><label htmlFor="nyx-book-language">Language code</label><input id="nyx-book-language" value={language} onChange={event => setLanguage(event.target.value)} /></div>
      </div>
      <div className="nyx-book-chapters" aria-label="Book chapters">
        {chapters.map((chapter,index) => <button type="button" key={index} aria-pressed={activeChapter===index} onClick={() => setActiveChapter(index)}>{chapter.title || "Chapter "+(index+1)}</button>)}
        <button type="button" onClick={addChapter}>＋ Chapter</button>
      </div>
      <label htmlFor="nyx-book-chapter-title">Chapter heading</label>
      <input id="nyx-book-chapter-title" value={chapters[activeChapter]?.title || ""} onChange={event => updateChapter({title:event.target.value})} />
      <label htmlFor="nyx-book-chapter-body" style={{marginTop:9}}>Chapter text</label>
      <textarea id="nyx-book-chapter-body" value={chapters[activeChapter]?.content || ""} onChange={event => updateChapter({content:event.target.value})} placeholder="Write or paste this chapter here..." />
      <div className="nyx-book-count">{continuity.chapterCount} chapter(s) · {continuity.wordCount} words</div>
      <details style={{marginTop:12,padding:10,border:"1px solid #49365f",borderRadius:9}}>
        <summary style={{cursor:"pointer",color:"#d9c5ee",fontSize:12}}>Story bible & continuity notes</summary>
        <p style={{marginTop:8}}>Track character facts, relationships, world rules, timeline and narrative style. Saved separately from the reader-facing manuscript.</p>
        <label htmlFor="nyx-book-characters">Characters and relationships</label>
        <textarea id="nyx-book-characters" style={{minHeight:75}} value={storyBible.characters} onChange={event=>setStoryBible(value=>({...value,characters:event.target.value}))} placeholder="Names, motivations, relationships and facts that must not change…" />
        <label htmlFor="nyx-book-setting">Setting and world rules</label>
        <textarea id="nyx-book-setting" style={{minHeight:75}} value={storyBible.setting} onChange={event=>setStoryBible(value=>({...value,setting:event.target.value}))} placeholder="Locations, dates, culture and important rules…" />
        <label htmlFor="nyx-book-timeline">Timeline and continuity</label>
        <textarea id="nyx-book-timeline" style={{minHeight:75}} value={storyBible.timeline} onChange={event=>setStoryBible(value=>({...value,timeline:event.target.value}))} placeholder="Event sequence, elapsed time, ages and unresolved threads…" />
        <label htmlFor="nyx-book-style">Voice, point of view and style</label>
        <textarea id="nyx-book-style" style={{minHeight:75}} value={storyBible.style} onChange={event=>setStoryBible(value=>({...value,style:event.target.value}))} placeholder="Point of view, tense, tone, language and style rules…" />
        <button type="button" disabled={!!busy} onClick={saveStoryBible}>{busy==="bible"?"Saving story bible…":"Save story bible in NYX"}</button>
      </details>
      <details style={{marginTop:9,padding:10,border:"1px solid #49365f",borderRadius:9}}>
        <summary style={{cursor:"pointer",color:"#d9c5ee",fontSize:12}}>Manuscript check</summary>
        <p style={{marginTop:8}}>Mechanical checks flag details for review; they do not judge literary quality or replace proofreading.</p>
        {continuity.findings.length ? continuity.findings.map((finding,index)=><div key={finding.code+"-"+index} className="nyx-book-count" style={{marginTop:6,color:finding.type==="warning"?"#ffc18a":"#cbb9db"}}>{finding.message}</div>) : <div className="nyx-book-status">No duplicate chapter titles, repeated paragraphs or unusually short chapters were detected.</div>}
      </details>
      <div className="nyx-book-actions">
        <button type="button" className="primary" onClick={()=>runExport("epub")}>Download EPUB</button>
        <button type="button" onClick={()=>runExport("markdown")}>Download manuscript</button>
        <button type="button" onClick={()=>runExport("text")}>Download TXT</button>
        <button type="button" disabled={!!busy} onClick={saveManuscript}>{busy==="manuscript"?"Saving…":"Save manuscript in NYX"}</button>
        <button type="button" className="primary" disabled={!!busy} onClick={saveToNyx}>{busy==="save"?"Saving…":"Save EPUB in NYX"}</button>
      </div>
      {error && <div className="nyx-book-error" role="alert">{error}</div>}
      {status && <div className="nyx-book-status" role="status">{status}</div>}
      {!validation.valid && <div className="nyx-book-count">Before export: {validation.errors.join(" ")}</div>}
    </section>
  );
}
