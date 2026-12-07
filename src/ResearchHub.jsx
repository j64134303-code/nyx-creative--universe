
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Plus,
  Search,
  Send,
  Trash2,
  Bookmark,
  FolderOpen,
  Sparkles,
  ExternalLink,
  X,
  LoaderCircle
} from "lucide-react";
import { supabase } from "./lib/supabase";

const STORAGE_KEY = "nyx-research-conversations-v2";

function loadConversations() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getStudioName(studio) {
  if (!studio) return "Research & Discovery";
  if (typeof studio === "string") return studio;
  return studio.name || studio.title || "Research & Discovery";
}

function decodeEntities(value = "") {
  return String(value)
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => {
      try {
        return String.fromCodePoint(Number(n));
      } catch {
        return "";
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      try {
        return String.fromCodePoint(parseInt(n, 16));
      } catch {
        return "";
      }
    });
}

function normalizeText(value = "") {
  return decodeEntities(value)
    .replace(/\\([*_~`|#])/g, "$1")
    .replace(/【\s*\d+†L\d+(?:[-–]L?\d+)?】/g, "")
    .replace(/〖\s*\d+†L\d+(?:[-–]L?\d+)?〗/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

function getDomainName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Research source";
  }
}

function normalizeUrl(url) {
  try {
    const parsed = new URL(url.trim());
    if (!["https:", "http:"].includes(parsed.protocol)) return null;
    parsed.hash = "";
    return parsed.href;
  } catch {
    return null;
  }
}

function extractLinks(content = "") {
  const links = [];
  const markdownPattern =
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi;
  const urlPattern = /https?:\/\/[^\s<>"')\]]+/gi;

  let match;

  while ((match = markdownPattern.exec(content)) !== null) {
    const url = normalizeUrl(
      match[2].replace(/[.,;!?]+$/, "")
    );

    if (url) {
      links.push({
        title: decodeEntities(match[1].trim()),
        url
      });
    }
  }

  while ((match = urlPattern.exec(content)) !== null) {
    const url = normalizeUrl(
      match[0].replace(/[.,;!?]+$/, "")
    );

    if (url && !links.some(item => item.url === url)) {
      links.push({
        title: getDomainName(url),
        url
      });
    }
  }

  return links;
}

function combineSources(content, structuredSources = []) {
  const combined = extractLinks(content);

  if (!Array.isArray(structuredSources)) {
    return combined;
  }

  structuredSources.forEach(source => {
    const rawUrl =
      typeof source === "string"
        ? source
        : source?.url;

    const url = rawUrl ? normalizeUrl(rawUrl) : null;

    if (!url) return;

    const existing = combined.some(item => {
      try {
        return new URL(item.url).href === url;
      } catch {
        return false;
      }
    });

    if (existing) {
      const match = combined.find(item => {
        try { return new URL(item.url).href === url; } catch { return false; }
      });
      if (match) {
        if (source?.title && (!match.title || match.title === getDomainName(url))) {
          match.title = decodeEntities(source.title);
        }
        // Preserve structured type, preview, direct download and licence data
        // when the same URL also appears as a plain citation in the answer.
        if (typeof source === "object" && source) {
          Object.assign(match, source, { title: match.title || decodeEntities(source.title || ""), url });
        }
      }
      return;
    }

    combined.push({
      title:
        decodeEntities(
          source?.title ||
          source?.source_title ||
          getDomainName(url)
        ),
      url
    });
  });

  return combined;
}

function isSourceHeading(line) {
  return /^\s{0,3}(?:#{1,6}\s*)?(?:\*{1,2}|_{1,2})?\s*(?:sources?|references|citations)\s*:?\s*(?:\*{1,2}|_{1,2})?\s*$/i.test(
    line
  );
}

function removeSourceSection(content = "") {
  const lines = normalizeText(content).split("\n");
  const index = lines.findIndex(isSourceHeading);

  return (index === -1 ? lines : lines.slice(0, index))
    .join("\n")
    .trim();
}

function cleanResearchText(content = "") {
  let text = normalizeText(content);

  text = removeSourceSection(text);

  const lines = text.split("\n");
  const output = [];
  let tableHeaders = null;

  for (const originalLine of lines) {
    let line = originalLine.trim();

    if (!line) {
      output.push("");
      tableHeaders = null;
      continue;
    }

    // Keep readable text instead of broken Markdown links.
    line = line.replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi,
      "$1"
    );

    // Convert Markdown tables into readable text.
    if (line.includes("|")) {
      const cells = line
        .split("|")
        .map(cell => cell.trim())
        .filter(Boolean);

      const separator =
        cells.length > 0 &&
        cells.every(cell => /^:?-{2,}:?$/.test(cell));

      if (separator) continue;

      const isHeader =
        cells.some(cell =>
          /^(trend|number|#|source|topic|finding|category|date)$/i.test(cell)
        ) ||
        (cells.length >= 3 && !tableHeaders);

      if (isHeader) {
        tableHeaders = cells;
        continue;
      }

      if (tableHeaders) {
        output.push("");

        cells.forEach((cell, index) => {
          const label = tableHeaders[index] || `Detail ${index + 1}`;
          output.push(`${label}: ${cell}`);
        });

        output.push("");
      } else {
        output.push(cells.join(" — "));
      }

      continue;
    }

    tableHeaders = null;

    // Remove remaining raw URLs from the message body.
    line = line.replace(
      /https?:\/\/[^\s<>"')\]]+/gi,
      ""
    );

    line = line
      .replace(/^#{1,6}\s*/, "")
      .replace(/^>\s?/, "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/__(.*?)__/g, "$1")
      .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1")
      .replace(/~~(.*?)~~/g, "$1")
      .replace(/[ \t]+$/g, "");

    output.push(line);
  }

  return output
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function prepareAnswer(rawAnswer, structuredSources) {
  const decoded = normalizeText(rawAnswer);

  return {
    content: cleanResearchText(decoded),
    sources: combineSources(decoded, structuredSources)
  };
}

const RESEARCH_MODES = [
  { id: "all", label: "All" },
  { id: "images", label: "Images" },
  { id: "videos", label: "Videos" },
  { id: "news", label: "News" },
  { id: "documents", label: "Documents" },
  { id: "audio", label: "Audio" }
];

function filterResearchSources(sources = [], mode = "all") {
  if (!Array.isArray(sources) || mode === "all") return Array.isArray(sources) ? sources : [];
  const typeByMode = {
    images: ["image"],
    videos: ["video"],
    news: ["article"],
    documents: ["document", "dataset"],
    audio: ["audio"]
  };
  const allowed = typeByMode[mode] || [];
  return sources.filter(source => allowed.includes(source.resourceType));
}

function renderMessageContent(content = "") {
  return cleanResearchText(content);
}

export default function ResearchHub({ studio, projectId = null, onBack, onAttach }) {
  const studioName = getStudioName(studio);

  const [conversations, setConversations] = useState(loadConversations);
  const [activeId, setActiveId] = useState(null);
  const [message, setMessage] = useState("");
  const [showSaved, setShowSaved] = useState(false);
  const [notice, setNotice] = useState("");
  const [isResearching, setIsResearching] = useState(false);
  const [searchMode, setSearchMode] = useState("all");

  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  const activeConversation =
    conversations.find(item => item.id === activeId) || null;

  const savedConversations = conversations.filter(item => item.saved);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
    } catch {
      setNotice("Your device could not save this conversation.");
    }
  }, [conversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end"
    });
  }, [activeConversation?.messages?.length, isResearching]);

  function startNewChat() {
    setActiveId(null);
    setMessage("");
    setShowSaved(false);
    setNotice("");
  }

  async function sendMessage() {
    const question = message.trim();

    if (!question || isResearching) return;

    const existing = activeConversation;
    const now = new Date().toISOString();

    const conversation = existing || {
      id: makeId(),
      title:
        question.length > 48
          ? `${question.slice(0, 48)}...`
          : question,
      studio: studioName,
      saved: false,
      createdAt: now,
      updatedAt: now,
      messages: []
    };

    const userMessage = {
      id: makeId(),
      role: "user",
      content: question,
      createdAt: now
    };

    const updatedConversation = {
      ...conversation,
      updatedAt: now,
      messages: [
        ...(conversation.messages || []),
        userMessage
      ]
    };

    setConversations(previous => [
      updatedConversation,
      ...previous.filter(item => item.id !== updatedConversation.id)
    ]);

    setActiveId(updatedConversation.id);
    setMessage("");
    setShowSaved(false);
    setNotice("");
    setIsResearching(true);

    try {
      const {
        data: sessionData,
        error: sessionError
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const accessToken = sessionData?.session?.access_token;

      if (!accessToken) {
        throw new Error(
          "Please sign in again before using NYX Research."
        );
      }

      const history = (conversation.messages || [])
        .filter(item =>
          item &&
          ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string"
        )
        .slice(-12)
        .map(item => ({
          role: item.role,
          content: item.content
        }));

      const { data, error } = await supabase.functions.invoke(
        "nyx-core",
        {
          body: {
            action: "studio_research",
            projectId: projectId || undefined,
            message: question,
            searchType: searchMode,
            studioId: typeof studio === "object" && studio?.id ? studio.id : "research",
            studioName,
            studioContext: [
              "RESEARCH HUB REQUEST: Treat this as an explicit request for evidence-led, source-backed research for the selected studio.",
              "Research focus must match the selected studio and the creator's actual question. For music and social audio, distinguish real released tracks, platform-native sounds, creator-uploaded audio, remixes and trend formats; include platform/source links, dates and region/availability caveats where evidence exists.",
              "For every studio, prioritize current primary sources, official platform trend/resource pages, original releases, credible trade publications and direct creator/source pages. Include publication or observation dates and clearly label estimates.",
              "Never invent a trending sound, song, artist, trend ranking, view count, statistic, licensing status or source. If live evidence is unavailable, say so and offer evergreen research separately.",
              `Selected studio: ${studioName}`
            ].join("\\n"),
            history
          },
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        }
      );

      if (error) {
        let details =
          error.message || "The NYX CORE request failed.";

        if (
          error.context &&
          typeof error.context.json === "function"
        ) {
          try {
            const responseBody = await error.context.json();

            if (responseBody?.error) {
              details = responseBody.error;
            }
          } catch {
            // Keep the original error.
          }
        }

        throw new Error(details);
      }

      if (data?.error) throw new Error(data.error);

      const result = data?.data && typeof data.data === "object"
        ? data.data
        : data;

      const rawAnswer =
        typeof result?.response === "string"
          ? result.response.trim()
          : "";

      if (!rawAnswer) {
        throw new Error(
          "NYX CORE returned an empty answer. Please try again."
        );
      }

      const prepared = prepareAnswer(
        rawAnswer,
        result?.sources
      );

      const assistantMessage = {
        id: makeId(),
        role: "assistant",
        content: prepared.content || cleanResearchText(rawAnswer),
        sources: prepared.sources,
        provider: result.provider || "Groq",
        core: result.core || "NYX CORE",
        researchRequested: Boolean(result.research?.requested ?? result.researchRequested),
        searchType: searchMode,
        createdAt: new Date().toISOString()
      };

      setConversations(previous =>
        previous.map(item =>
          item.id === updatedConversation.id
            ? {
                ...item,
                updatedAt: new Date().toISOString(),
                messages: [
                  ...(item.messages || []),
                  assistantMessage
                ]
              }
            : item
        )
      );
    } catch (error) {
      const errorMessage = {
        id: makeId(),
        role: "assistant",
        content: `I couldn't complete that research request. ${
          error?.message || "Please try again."
        }`,
        isError: true,
        createdAt: new Date().toISOString()
      };

      setConversations(previous =>
        previous.map(item =>
          item.id === updatedConversation.id
            ? {
                ...item,
                updatedAt: new Date().toISOString(),
                messages: [
                  ...(item.messages || []),
                  errorMessage
                ]
              }
            : item
        )
      );
    } finally {
      setIsResearching(false);
      textareaRef.current?.focus();
    }
  }

  function toggleSaved() {
    if (!activeConversation) return;

    setConversations(previous =>
      previous.map(item =>
        item.id === activeId
          ? { ...item, saved: !item.saved }
          : item
      )
    );

    setNotice(
      activeConversation.saved
        ? "Removed from saved research."
        : "Research conversation saved."
    );
  }

  function openConversation(id) {
    setActiveId(id);
    setShowSaved(false);
    setNotice("");
  }

  function deleteConversation(id) {
    setConversations(previous =>
      previous.filter(item => item.id !== id)
    );

    if (activeId === id) setActiveId(null);

    setNotice("Conversation deleted.");
  }

  async function attachResearch() {
    if (!activeConversation) return;

    const references = (activeConversation.messages || [])
      .filter(item => item.role === "assistant" && !item.isError)
      .flatMap(item =>
        (item.sources || []).map((source, index) => ({
          id: `${item.id}-${index}`,
          title: source.title || activeConversation.title,
          url: source.url,
          notes: item.content,
          category: "Research",
          rights: source.license || (source.reuseStatus === "reuse-cleared" ? "Reuse-cleared under listed licence" : "Reference only; reuse not verified"),
          studio: activeConversation.studio || studioName,
          type: source.resourceType || "research",
          resourceType: source.resourceType || "webpage",
          previewUrl: source.previewUrl || (source.resourceType === "image" ? source.url : undefined),
          downloadUrl: source.downloadUrl || undefined,
          creator: source.creator || undefined,
          license: source.license || undefined,
          licenseUrl: source.licenseUrl || undefined,
          attribution: source.attribution || undefined,
          reuseStatus: source.reuseStatus || "reference-only",
          source: "NYX Research"
        }))
      );

    if (!references.length) {
      setNotice(
        "NYX has not returned clickable source links in this conversation yet."
      );
      return;
    }

    if (typeof onAttach === "function") {
      try {
        const result = await onAttach(references);
        setNotice(result?.message || `${references.length} research source(s) attached to the studio.`);
      } catch (error) {
        setNotice("Research links could not be attached: " + (error?.message || "Please try again."));
      }
    } else {
      setNotice("Your research is saved in this conversation.");
    }
  }

  const styles = {
    page: {
      minHeight: "100vh",
      background: "#08080d",
      color: "#f5f1ff",
      display: "flex",
      flexDirection: "column",
      padding: "14px",
      boxSizing: "border-box"
    },
    header: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "10px",
      padding: "5px 0 15px",
      borderBottom: "1px solid #24202d"
    },
    iconButton: {
      background: "#17141f",
      color: "#e8ddff",
      border: "1px solid #30283c",
      borderRadius: "12px",
      padding: "10px",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "6px",
      cursor: "pointer"
    },
    panel: {
      background: "#111018",
      border: "1px solid #292332",
      borderRadius: "16px",
      padding: "15px",
      marginTop: "15px"
    },
    muted: {
      color: "#a9a2b5",
      fontSize: "13px",
      lineHeight: 1.6
    },
    message: {
      maxWidth: "88%",
      padding: "13px 15px",
      borderRadius: "16px",
      lineHeight: 1.7,
      fontSize: "14px",
      overflowWrap: "anywhere",
      whiteSpace: "pre-wrap"
    },
    composer: {
      display: "flex",
      alignItems: "flex-end",
      gap: "9px",
      background: "#17141f",
      border: "1px solid #393044",
      borderRadius: "28px",
      padding: "10px 12px",
      marginTop: "15px",
      width: "min(920px, 100%)",
      alignSelf: "center",
      boxShadow: "0 8px 36px rgba(0,0,0,.22)"
    },
    textarea: {
      flex: 1,
      minWidth: 0,
      resize: "none",
      border: "none",
      outline: "none",
      background: "transparent",
      color: "#ffffff",
      fontSize: "15px",
      padding: "9px",
      minHeight: "42px",
      maxHeight: "130px",
      fontFamily: "inherit"
    }
  };

  return (
    <main style={styles.page}>
      <header style={styles.header}>
        <button
          style={styles.iconButton}
          onClick={onBack}
          aria-label="Go back"
        >
          <ArrowLeft size={20} />
        </button>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            color: "#c79aff",
            fontSize: "12px",
            fontWeight: 700
          }}>
            <Sparkles size={14} />
            NYX INTELLIGENCE
          </div>

          <div style={{
            fontWeight: 700,
            fontSize: "16px",
            marginTop: "3px"
          }}>
            Research &amp; Discovery
          </div>

          <div style={styles.muted}>{studioName}</div>
        </div>

        <button
          style={styles.iconButton}
          onClick={() => setShowSaved(!showSaved)}
          aria-label="Saved conversations"
        >
          <Bookmark size={19} />
        </button>

        <button
          style={styles.iconButton}
          onClick={startNewChat}
          aria-label="New research"
          disabled={isResearching}
        >
          <Plus size={20} />
        </button>
      </header>

      {!showSaved && (
        <nav aria-label="Research type" style={{
          display: "flex", alignItems: "center", justifyContent: "center",
          gap: "8px", flexWrap: "wrap", padding: "13px 0 4px",
          borderBottom: "1px solid #24202d"
        }}>
          {RESEARCH_MODES.map(mode => (
            <button key={mode.id} type="button" onClick={() => setSearchMode(mode.id)}
              aria-pressed={searchMode === mode.id}
              style={{
                border: searchMode === mode.id ? "1px solid #9b68ed" : "1px solid transparent",
                borderRadius: "20px", padding: "8px 15px",
                background: searchMode === mode.id ? "#291a3a" : "transparent",
                color: searchMode === mode.id ? "#e8d7ff" : "#aaa0b5",
                fontSize: "13px", fontWeight: searchMode === mode.id ? 700 : 500
              }}>
              {mode.label}
            </button>
          ))}
        </nav>
      )}

      {showSaved ? (
        <section style={{ paddingTop: "20px" }}>
          <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center"
          }}>
            <h2 style={{
              fontSize: "19px",
              display: "flex",
              alignItems: "center",
              gap: "8px"
            }}>
              <FolderOpen size={19} /> Saved research
            </h2>

            <button
              style={styles.iconButton}
              onClick={() => setShowSaved(false)}
            >
              <X size={18} />
            </button>
          </div>

          {savedConversations.length === 0 ? (
            <div style={styles.panel}>
              <p style={styles.muted}>
                No saved conversations yet. Save a research chat
                to find it here later.
              </p>
            </div>
          ) : (
            savedConversations.map(item => (
              <article key={item.id} style={styles.panel}>
                <button
                  onClick={() => openConversation(item.id)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#ffffff",
                    textAlign: "left",
                    fontSize: "15px",
                    fontWeight: 600,
                    padding: 0,
                    width: "100%",
                    cursor: "pointer"
                  }}
                >
                  {item.title}
                </button>

                <p style={styles.muted}>
                  {item.studio} · {item.messages?.length || 0} messages
                </p>

                <div style={{
                  display: "flex",
                  gap: "8px",
                  alignItems: "center"
                }}>
                  <button
                    style={styles.iconButton}
                    onClick={() => openConversation(item.id)}
                  >
                    Open conversation
                  </button>

                  <button
                    style={styles.iconButton}
                    onClick={() => deleteConversation(item.id)}
                    aria-label="Delete conversation"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      ) : (
        <>
          {!activeConversation ? (
            <section style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              padding: "35px 12px"
            }}>
              <div style={{
                width: "65px",
                height: "65px",
                borderRadius: "22px",
                background: "#21172e",
                display: "grid",
                placeItems: "center",
                color: "#c69aff",
                marginBottom: "20px"
              }}>
                <Search size={30} />
              </div>

              <h1 style={{
                fontSize: "25px",
                margin: "0 0 9px"
              }}>
                Search the universe
              </h1>

              <p style={{
                ...styles.muted,
                maxWidth: "310px"
              }}>
                Search across knowledge, news, images, videos, documents and creative references — for any subject.
              </p>
            </section>
          ) : (
            <section style={{
              flex: 1,
              overflowY: "auto",
              padding: "18px 2px"
            }}>
              <h2 style={{
                fontSize: "16px",
                color: "#c69aff",
                marginBottom: "20px"
              }}>
                {activeConversation.title}
              </h2>

              {(activeConversation.messages || []).map(item => (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    justifyContent:
                      item.role === "user" ? "flex-end" : "flex-start",
                    marginBottom: "15px"
                  }}
                >
                  <div style={{
                    ...styles.message,
                    background:
                      item.role === "user" ? "#39234e" : "#17141f",
                    border:
                      item.role === "user"
                        ? "1px solid #63418a"
                        : item.isError
                          ? "1px solid #8b4545"
                          : "1px solid #30283c"
                  }}>
                    {item.role === "assistant" && (
                      <div style={{
                        color: item.isError ? "#ffaaaa" : "#c69aff",
                        fontSize: "11px",
                        fontWeight: 700,
                        marginBottom: "7px"
                      }}>
                        {item.isError ? "NYX NOTICE" : "NYX RESEARCH"}
                      </div>
                    )}

                    {renderMessageContent(item.content)}

                    {item.role === "assistant" &&
                      item.sources?.length > 0 && (
                        <div style={{
                          borderTop: "1px solid #393044",
                          marginTop: "13px",
                          paddingTop: "10px"
                        }}>
                          <div style={{
                            color: "#c69aff",
                            fontSize: "12px",
                            fontWeight: 700,
                            marginBottom: "8px"
                          }}>
                            RESEARCH SOURCES
                          </div>

                          {filterResearchSources(item.sources, item.searchType || "all").map((source, index) => (
                            <div
                              key={`${item.id}-source-${index}`}
                              style={{ display: "flex", flexDirection: "column", gap: "5px", marginTop: "10px" }}
                            >
                            {source.resourceType === "image" && (source.previewUrl || source.url) ? (
                              <a href={source.url} target="_blank" rel="noopener noreferrer" style={{ display: "block", maxWidth: "240px" }}>
                                <img src={source.previewUrl || source.url} alt={source.title || "Research image"} loading="lazy" referrerPolicy="no-referrer" style={{ display: "block", width: "100%", maxHeight: "180px", objectFit: "cover", borderRadius: "10px", border: "1px solid #393044" }} />
                              </a>
                            ) : null}
                            <a
                              key={`${item.id}-source-link-${index}`}
                              href={source.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: "flex",
                                alignItems: "flex-start",
                                gap: "7px",
                                color: "#d0a7ff",
                                textDecoration: "none",
                                fontSize: "13px",
                                marginTop: "9px",
                                overflowWrap: "anywhere"
                              }}
                            >
                              <ExternalLink
                                size={14}
                                style={{
                                  flexShrink: 0,
                                  marginTop: "2px"
                                }}
                              />
                              <span>
                                {source.title || getDomainName(source.url)}
                              </span>
                            </a>
                            <small style={{ color: "#a9a2b5", fontSize: "11px" }}>
                              {source.resourceType || "webpage"} · {source.reuseStatus || "reference-only"}
                            </small>
                            {source.downloadUrl && (
                              <a href={source.downloadUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#d0a7ff", fontSize: "12px", textDecoration: "underline", overflowWrap: "anywhere" }}>
                                Download original {source.resourceType === "image" ? "image" : source.resourceType === "video" ? "video" : source.resourceType === "audio" ? "audio" : "file"}
                              </a>
                            )}
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              ))}

              {isResearching && (
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "9px",
                  color: "#c69aff",
                  fontSize: "13px",
                  padding: "10px 4px"
                }}>
                  <LoaderCircle size={17} />
                  NYX is researching...
                </div>
              )}

              <div ref={bottomRef} />
            </section>
          )}

          <div style={styles.composer}>
            <textarea
              ref={textareaRef}
              value={message}
              onChange={event => setMessage(event.target.value)}
              onKeyDown={event => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  sendMessage();
                }
              }}
              placeholder={searchMode === "all" ? "Search anything across the web..." : "Search " + searchMode + " across the web..."}
              style={styles.textarea}
              rows={1}
              disabled={isResearching}
            />

            <button
              onClick={sendMessage}
              disabled={!message.trim() || isResearching}
              style={{
                ...styles.iconButton,
                background:
                  message.trim() && !isResearching
                    ? "#8750c9"
                    : "#30283c",
                color: "#ffffff",
                border: "none",
                opacity:
                  message.trim() && !isResearching ? 1 : 0.5
              }}
              aria-label="Send research question"
            >
              {isResearching
                ? <LoaderCircle size={19} />
                : <Send size={19} />}
            </button>
          </div>

          {activeConversation && (
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              flexWrap: "wrap",
              marginTop: "12px"
            }}>
              <button
                style={styles.iconButton}
                onClick={toggleSaved}
              >
                <Bookmark size={16} />
                {activeConversation.saved ? "Saved" : "Save chat"}
              </button>

              <button
                style={styles.iconButton}
                onClick={attachResearch}
              >
                <FolderOpen size={16} />
                Use in studio
              </button>

              <button
                style={styles.iconButton}
                onClick={() => deleteConversation(activeId)}
                aria-label="Delete current conversation"
              >
                <Trash2 size={16} />
              </button>
            </div>
          )}
        </>
      )}

      {notice && (
        <div style={{
          background: "#21172e",
          border: "1px solid #63418a",
          borderRadius: "12px",
          padding: "11px",
          marginTop: "12px",
          color: "#e9dcff",
          fontSize: "13px"
        }}>
          {notice}
          <button
            onClick={() => setNotice("")}
            style={{
              float: "right",
              background: "transparent",
              color: "#ffffff",
              border: "none",
              cursor: "pointer"
            }}
          >
            ×
          </button>
        </div>
      )}
    </main>
  );
}
