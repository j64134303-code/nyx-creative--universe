
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles, Film, Music, BookOpen, Mic, Gamepad2,
  Megaphone, UserRound, AudioLines, Clapperboard, Laugh,
  Send, Paperclip, ArrowLeft, Trash2, ChevronRight,
  FolderOpen, Search, Headphones, Settings, LogOut,
  Link as LinkIcon, ExternalLink, House, Compass,
  CircleUserRound, Video, X, Menu as MenuIcon
} from "lucide-react";

import { supabase } from "./lib/supabase";
import Home from "./Home";
const loadStudioWorkspace = () =>
  import("./studios/StudioWorkspace")
    .then((module) => {
      try { sessionStorage.removeItem("nyx-studio-chunk-reload"); } catch {}
      return module;
    })
    .catch((error) => {
      const retryKey = "nyx-studio-chunk-reload";
      try {
        if (!sessionStorage.getItem(retryKey)) {
          sessionStorage.setItem(retryKey, "1");
          window.location.reload();
        }
      } catch {}
      throw error;
    });
const StudioWorkspace = lazy(loadStudioWorkspace);
import MessageContent from "./components/MessageContent";
import TikTokAccountPanel from "./components/TikTokAccountPanel";
import EngineConnectionsPanel from "./components/EngineConnectionsPanel";
import AttachmentPicker from "./components/AttachmentPicker";
import { uploadMessageAttachments, attachmentDisplay } from "./lib/MessageAttachments";
import { saveProjectAsset, importDirectVideoUrl } from "./studios/ProjectAssets";
import PlayStation from "./studios/PlayStation";

class StudioWorkspaceErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false, message: "", componentStack: "" };
  }

  static getDerivedStateFromError(error) {
    return { failed: true, message: String(error?.message || "Studio workspace render failed").slice(0, 300) };
  }

  componentDidCatch(error, info) {
    console.error("NYX studio workspace failed:", error, info?.componentStack || "");
    this.setState({ componentStack: info?.componentStack || "" });
  }

  render() {
    if (this.state.failed) {
      return (
        <section role="alert" style={{ minHeight: "45vh", display: "grid", alignContent: "center", justifyItems: "center", gap: 12, padding: 24, color: "#f5efff", background: "#0b0712", textAlign: "center" }}>
          <strong style={{ color: "#fca5a5" }}>This studio section could not render.</strong>
          <p style={{ maxWidth: 520, margin: 0, color: "#c4b5d0" }}>Your saved projects and media have not been cleared. The rest of NYX is still available.</p>
          <pre style={{ maxWidth: "min(560px, 90vw)", maxHeight: "28vh", overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: 12, borderRadius: 10, background: "#160f20", color: "#fca5a5", textAlign: "left", fontSize: 11 }}>{this.state.message}{this.state.componentStack ? "\n\n" + this.state.componentStack : ""}</pre>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" onClick={() => this.setState({ failed: false, message: "", componentStack: "" })}>Try again</button>
            <button type="button" onClick={this.props.onBack}>Back to Studios</button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

const STORAGE_KEY = "nyx-conversations-v1";
const isInternalStudioConversation = (item) => item?.context?.visibility === "internal" || item?.context?.internalTest === true;

const STUDIOS = [
  { id: "film", name: "Film & Video", icon: Film, color: "#a78bfa", description: "Create films, scenes, videos and visual stories." },
  { id: "music", name: "Music", icon: Music, color: "#f472b6", description: "Create original songs, beats and sounds." },
  { id: "books", name: "Books & Writing", icon: BookOpen, color: "#fbbf24", description: "Write, edit and develop books and stories." },
  { id: "voice", name: "Storytelling & Voice", icon: Mic, color: "#22d3ee", description: "Create narration and distinctive character voices." },
  { id: "games", name: "Game Creation", icon: Gamepad2, color: "#4ade80", description: "Develop game concepts, characters and worlds." },
  { id: "marketing", name: "Marketing", icon: Megaphone, color: "#fb923c", description: "Build campaigns, brands and promotional content." },
  { id: "characters", name: "Character Studio", icon: UserRound, color: "#c4b5fd", description: "Design and develop consistent characters." },
  { id: "audio", name: "Audio Production", icon: AudioLines, color: "#2dd4bf", description: "Create sound effects and audio experiences." },
  { id: "animation", name: "Animation", icon: Clapperboard, color: "#e879f9", description: "Bring characters and ideas to life." },
  { id: "comedy", name: "Comedy & Entertainment", icon: Laugh, color: "#facc15", description: "Create comedy, sketches and entertainment." },
  { id: "audiobooks", name: "Audiobook Production", icon: Headphones, color: "#60a5fa", description: "Turn written books into chapter-based audiobooks." },
  { id: "research", name: "Research & Discovery", icon: Search, color: "#34d399", description: "Explore ideas, references, styles and creative direction." }
];

const NAVIGATION = [
  { name: "Home", page: "home", icon: House },
  { name: "Reels", page: "reels", icon: Film },
  { name: "Studios", page: "studio", icon: MenuIcon },
  { name: "Play Station", page: "play", icon: Gamepad2 },
  { name: "Account", page: "account", icon: CircleUserRound }
];

const makeId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const findStudio = (id) =>
  STUDIOS.find((studio) => studio.id === id);

const loadConversations = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
};

const formatDate = (date) =>
  date ? new Date(date).toLocaleDateString() : "";

const formatTime = (date) =>
  date
    ? new Date(date).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
      })
    : "";

const getTitle = (text) => {
  const clean = text.trim();
  return clean
    ? clean.length > 35 ? `${clean.slice(0, 35)}...` : clean
    : "New conversation";
};

function StudioCard({ studio, onClick }) {
  const Icon = studio.icon;

  return (
    <button className="nyx-studio-card" onClick={onClick} type="button">
      <span className="nyx-studio-icon" style={{ color: studio.color }}>
        <Icon size={25} />
      </span>
      <span className="nyx-studio-name">{studio.name}</span>
      <span className="nyx-studio-description">{studio.description}</span>
      <span className="nyx-studio-open">
        Explore studio <ChevronRight size={15} />
      </span>
    </button>
  );
}

function MessageBubble({ item, searchTerm = "" }) {
  const isUser = item.role === "user";

  const highlightText = (text) => {
    if (!searchTerm || !text) return text;

    const index = text.toLowerCase().indexOf(searchTerm.toLowerCase());
    if (index === -1) return text;

    return (
      <>
        {text.slice(0, index)}
        <mark>{text.slice(index, index + searchTerm.length)}</mark>
        {text.slice(index + searchTerm.length)}
      </>
    );
  };

  return (
    <div className={`nyx-message-row ${isUser ? "nyx-message-user" : "nyx-message-assistant"}`}>
      {!isUser && (
        <div className="nyx-message-avatar">
          <Sparkles size={15} />
        </div>
      )}

      <div className="nyx-message-bubble">
        {item.text && (searchTerm ? <p>{highlightText(item.text)}</p> : <MessageContent content={item.text} />)}

        {item.attachments?.map((file, index) => (
          <div className="nyx-message-attachment" key={index}>
            {file.kind === "image" && (file.preview || file.url) ? <img src={file.preview || file.url} alt={file.name} /> :
              file.kind === "video" && (file.preview || file.url) ? <video src={file.preview || file.url} controls playsInline /> :
              file.kind === "audio" && (file.preview || file.url) ? <audio src={file.preview || file.url} controls /> :
              <Paperclip size={14} />}
            <span>{file.name}{file.status ? <small> · {file.status}</small> : null}</span>
          </div>
        ))}

        {item.references?.map((reference, index) => (
          <div key={index} className="nyx-message-attachment">
            {reference.resourceType === "image" && reference.previewUrl ? <img src={reference.previewUrl} alt={reference.label || "Research image"} loading="lazy" /> : null}
            <a href={reference.url} target="_blank" rel="noreferrer">
              <LinkIcon size={13} />
              {reference.label || reference.url}
              {reference.importStatus ? <small> · {reference.importStatus}</small> : null}
              <ExternalLink size={12} />
            </a>
          </div>
        ))}

        {item.audio && (
          <div className="nyx-audio-message">
            <Mic size={16} />
            <audio controls src={item.audio}>
              Audio playback is not supported.
            </audio>
          </div>
        )}

        <small>{formatTime(item.createdAt)}</small>
      </div>
    </div>
  );
}

function Composer({ onSend, disabled = false }) {
  const [message, setMessage] = useState("");
  const [attachments, setAttachments] = useState([]);
  const textareaRef = useRef(null);

  const resizeTextarea = (element) => {
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`;
    element.style.overflowY = element.scrollHeight > 132 ? "auto" : "hidden";
  };

  const submitMessage = (event) => {
    event.preventDefault();
    const clean = message.trim();

    if ((!clean && attachments.length === 0) || disabled) return;

    onSend(clean, attachments);
    setMessage("");
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = "25px";
      textareaRef.current.style.overflowY = "hidden";
    }
  };

  return (
    <form className="nyx-composer" onSubmit={submitMessage}>
      <AttachmentPicker files={attachments} onChange={setAttachments} disabled={disabled} />
      <textarea
        ref={textareaRef}
        value={message}
        onChange={(event) => {
          setMessage(event.target.value);
          resizeTextarea(event.target);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder="Tell NYX what you're imagining..."
        rows={1}
        disabled={disabled}
        aria-label="Type your message to NYX"
      />

      <button
        type="submit"
        disabled={(!message.trim() && attachments.length === 0) || disabled}
        aria-label="Send message"
      >
        <Send size={18} />
      </button>
    </form>
  );
}

function BottomNavigation({ page, onNavigate }) {
  return (
    <nav className="nyx-bottom-nav">
      {NAVIGATION.map((item) => {
        const Icon = item.icon;

        return (
          <button
            key={item.page}
            type="button"
            className={`nyx-nav-item ${page === item.page ? "active" : ""}`}
            onClick={() => onNavigate(item.page)}
          >
            <Icon size={19} />
            <span>{item.name}</span>
          </button>
        );
      })}
    </nav>
  );
}

export default function App() {
  const [conversations, setConversations] = useState(loadConversations);
  const [savedProjects, setSavedProjects] = useState([]);
  const [savedProjectsLoading, setSavedProjectsLoading] = useState(false);
  const [savedProjectsError, setSavedProjectsError] = useState("");
  const [savedStudioConversations, setSavedStudioConversations] = useState([]);
  const [projectConversationsLoading, setProjectConversationsLoading] = useState(false);
  const [savedStudioConversationsError, setSavedStudioConversationsError] = useState("");
  const [savedReels, setSavedReels] = useState([]);
  const [reelsLoading, setReelsLoading] = useState(false);
  const [reelsError, setReelsError] = useState("");
  const [activeSharedProjectId, setActiveSharedProjectId] = useState(() => {
    try { return localStorage.getItem("nyx-active-project-id") || ""; } catch { return ""; }
  });
  const [activeConversation, setActiveConversation] = useState(null);
  const [activeStudio, setActiveStudio] = useState(null);
  const [workspaceStudioId, setWorkspaceStudioId] = useState(null);
  const [workspaceNewProject, setWorkspaceNewProject] = useState(false);
  const [workspaceUniversalMode, setWorkspaceUniversalMode] = useState(false);
  const [workspaceConversationId, setWorkspaceConversationId] = useState(null);

  const [page, setPage] = useState(() => new URLSearchParams(window.location.search).has("game") ? "play" : "home");
  const [menuSection, setMenuSection] = useState("overview");
  const [researchReturnPage, setResearchReturnPage] = useState("home");

  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [deleteDataOpen, setDeleteDataOpen] = useState(false);
  const [deleteDataPhrase, setDeleteDataPhrase] = useState("");
  const [deletingData, setDeletingData] = useState(false);
  const [deleteDataError, setDeleteDataError] = useState("");
  const [deleteDataResult, setDeleteDataResult] = useState(null);

  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [search, setSearch] = useState("");
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearch, setChatSearch] = useState("");
  const messagesContainerRef = useRef(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
  }, [conversations]);

  useEffect(() => {
    let mounted = true;

    const loadSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (mounted) setUser(data.session?.user || null);
      } catch (error) {
        console.error("NYX session error:", error);
      }
    };

    loadSession();

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((_event, session) => {
        if (mounted) setUser(session?.user || null);
      });

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      const refreshed = await Promise.all(conversations.map(async conversation => ({
        ...conversation,
        messages: await Promise.all((conversation.messages || []).map(async item => ({
          ...item,
          attachments: await Promise.all((item.attachments || []).map(async file => {
            if (!file.path) return file;
            const { data } = await supabase.storage.from("nyx-chat-attachments").createSignedUrl(file.path, 60 * 10);
            return { ...file, url: data?.signedUrl || null, preview: data?.signedUrl || null, status: "Uploaded" };
          }))
        })))
      })));
      if (active && refreshed.some((conversation, index) => JSON.stringify(conversation) !== JSON.stringify(conversations[index]))) {
        setConversations(refreshed);
      }
    })().catch(error => console.warn("Could not refresh attachment previews:", error));
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if ((page !== "projects" && page !== "menu" && page !== "play") || !user) return;
    let active = true;
    setSavedProjectsLoading(true);
    setSavedProjectsError("");
    (async () => {
      const { data, error } = await supabase
        .from("nyx_projects")
        .select("id, title, description, lead_studio_id, status, created_at, updated_at")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })
        .limit(100);
      if (!active) return;
      if (error) {
        setSavedProjectsError(error.message || "Could not load saved projects.");
        setSavedProjects([]);
      } else {
        const rows = (Array.isArray(data) ? data : []);
        setSavedProjects(rows);
        setActiveSharedProjectId(current => {
          const selected = rows.some(project => project.id === current)
            ? current
            : rows.length === 1 ? rows[0].id : "";
          try {
            if (selected) localStorage.setItem("nyx-active-project-id", selected);
            else localStorage.removeItem("nyx-active-project-id");
          } catch {}
          return selected;
        });
      }
      setSavedProjectsLoading(false);
    })();
    return () => { active = false; };
  }, [page, user]);

  useEffect(() => {
    const shouldLoadHistory = page === "menu" && menuSection === "history";
    const shouldLoadProjectThreads = page === "projects" && Boolean(activeSharedProjectId);
    if ((!shouldLoadHistory && !shouldLoadProjectThreads) || !user) {
      if (page === "projects" && !activeSharedProjectId) setSavedStudioConversations([]);
      return;
    }
    let active = true;
    setProjectConversationsLoading(true);
    setSavedStudioConversationsError("");
    (async () => {
      let query = supabase
        .from("nyx_conversations")
        .select("id, title, studio_id, project_id, conversation_type, context, created_at, updated_at")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })
        .limit(200);
      if (shouldLoadProjectThreads) query = query.eq("project_id", activeSharedProjectId);
      const { data, error } = await query;
      if (!active) return;
      if (error) {
        setSavedStudioConversationsError(error.message || "Could not load saved studio conversations.");
        setSavedStudioConversations([]);
      } else {
        setSavedStudioConversations((Array.isArray(data) ? data : []).filter(item => !isInternalStudioConversation(item)));
      }
      setProjectConversationsLoading(false);
    })();
    return () => { active = false; };
  }, [page, menuSection, user, activeSharedProjectId]);

  const projectRecentConversations = useMemo(() => {
    return savedStudioConversations.filter(conversation =>
      conversation.project_id === activeSharedProjectId
    );
  }, [savedStudioConversations, activeSharedProjectId]);

  useEffect(() => {
    if (page !== "reels") return;
    if (!user) {
      setSavedReels([]);
      setReelsError("");
      return;
    }
    let active = true;
    setReelsLoading(true);
    setReelsError("");
    (async () => {
      const { data, error } = await supabase
        .from("nyx_project_assets")
        .select("id, project_id, studio_id, file_name, mime_type, storage_bucket, storage_path, metadata, created_at")
        .eq("user_id", user.id)
        .eq("asset_type", "video")
        .order("created_at", { ascending: false })
        .limit(24);
      if (!active) return;
      if (error) {
        setReelsError(error.message || "Could not load your saved videos.");
        setSavedReels([]);
        setReelsLoading(false);
        return;
      }
      const playable = (Array.isArray(data) ? data : []).filter(asset =>
        ["video/mp4", "video/webm", "video/quicktime"].includes(String(asset.mime_type || "").split(";")[0].trim().toLowerCase()) &&
        Boolean(asset.storage_path) &&
        asset.metadata?.qualityStatus !== "reference_only" &&
        asset.metadata?.reuseStatus !== "reference-only" &&
        asset.metadata?.handoffReady !== false
      );
      const signed = await Promise.all(playable.map(async asset => {
        const bucket = asset.storage_bucket || "nyx-project-assets";
        const { data: signedData, error: signedError } = await supabase.storage
          .from(bucket)
          .createSignedUrl(asset.storage_path, 3600);
        return { ...asset, playbackUrl: signedError ? "" : signedData?.signedUrl || "", playbackError: signedError?.message || "" };
      }));
      if (!active) return;
      setSavedReels(signed);
      setReelsLoading(false);
    })().catch(error => {
      if (!active) return;
      setReelsError(error?.message || "Could not load your saved videos.");
      setReelsLoading(false);
    });
    return () => { active = false; };
  }, [page, user]);

  const selectSharedProject = (id) => {
    setActiveSharedProjectId(id);
    try {
      if (id) localStorage.setItem("nyx-active-project-id", id);
      else localStorage.removeItem("nyx-active-project-id");
    } catch {}
  };

  const currentConversation = conversations.find(
    (conversation) => conversation.id === activeConversation
  );

  const visibleMessages = useMemo(() => {
    const messages = currentConversation?.messages || [];

    if (!chatSearch.trim()) return messages;

    return messages.filter((item) =>
      (item.text || "").toLowerCase().includes(chatSearch.toLowerCase())
    );
  }, [currentConversation, chatSearch]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: "smooth"
    });
  }, [visibleMessages, generating, page, activeConversation]);

  // New chats open the universal production workspace. Its chatbox is the
  // single creator control surface; NYX CORE chooses the responsible studios
  // and StudioWorkspace dispatches their validated operations automatically.
  // Keep openConversation below for reading legacy chat history.
  const startConversation = (studio) => {
    if (!studio) return;
    setWorkspaceStudioId(studio.id);
    setWorkspaceNewProject(true);
    setWorkspaceUniversalMode(true);
    setWorkspaceConversationId(null);
    setActiveStudio(studio);
    setChatSearch("");
    setChatSearchOpen(false);
    setPage("studio-workspace");
  };

  const openStudioWorkspace = (studio) => {
    if (!studio) return;

    // Entering a studio from the studio directory starts a clean project.
    // Existing work is resumed only through the explicit Projects/History path.
    setWorkspaceNewProject(true);
    setWorkspaceUniversalMode(false);
    setWorkspaceConversationId(null);
    setWorkspaceStudioId(studio.id);
    setActiveStudio(studio);
    setPage("studio-workspace");
  };

  const openSavedStudioConversation = (conversation) => {
    const studio = findStudio(conversation?.studio_id);
    if (!conversation?.id || !studio) return;
    // Re-select the exact project before opening its saved thread. The
    // workspace is keyed by conversation ID so React cannot reuse a stale
    // blank/new-chat instance when a creator opens a Recent conversation.
    selectSharedProject(conversation.project_id || "");
    setWorkspaceNewProject(false);
    setWorkspaceUniversalMode(conversation.context?.routingMode === "universal");
    setWorkspaceConversationId(conversation.id);
    setWorkspaceStudioId(studio.id);
    setActiveStudio(studio);
    setPage("studio-workspace");
  };

  const openConversation = (conversation) => {
    const studio = findStudio(conversation.studioId) || STUDIOS[0];

    setActiveStudio(studio);
    setWorkspaceUniversalMode(false);
    setActiveConversation(conversation.id);
    setChatSearch("");
    setChatSearchOpen(false);
    setPage("chat");
  };

  const goHome = () => {
    setPage("home");
    setChatSearch("");
    setChatSearchOpen(false);
  };

  const openResearch = () => {
    if (page === "chat" && activeStudio) {
      setResearchReturnPage("chat");
    } else if (page === "studio-workspace") {
      setResearchReturnPage("studio-workspace");
    } else {
      setResearchReturnPage("home");
      setActiveStudio(findStudio("research"));
    }

    setPage("research");
  };

  const navigate = (nextPage) => {
    if (nextPage === "menu") setMenuSection("overview");
    if (nextPage === "research") {
      openResearch();
      return;
    }
    if (nextPage === "games") {
      openStudioWorkspace(findStudio("games"));
      return;
    }

    setPage(nextPage);
  };

  const addAssistantMessage = (conversationId, text) => {
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              messages: [
                ...conversation.messages,
                {
                  id: makeId(),
                  role: "assistant",
                  text,
                  createdAt: new Date().toISOString()
                }
              ],
              updatedAt: new Date().toISOString()
            }
          : conversation
      )
    );
  };

  const getServerError = async (error) => {
    let message = error?.message || "Unknown server error.";

    try {
      const response = error?.context;

      if (response && typeof response.clone === "function") {
        const body = await response.clone().json();
        message = body?.error || body?.message || message;

        if (response.status) {
          message = `Server error (${response.status}): ${message}`;
        }
      }
    } catch {
      // Keep the original error.
    }

    return message;
  };

  const sendMessage = async (message, stagedAttachments = []) => {
    if (!activeStudio || generating) return;
    const creatorMessage = String(message || "").trim() || "Please review the attached file(s) and tell me what you can identify.";

    let conversationId = activeConversation;

    if (!conversationId) {
      const newConversation = {
        id: makeId(),
        studioId: activeStudio.id,
        title: getTitle(creatorMessage),
        messages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      conversationId = newConversation.id;
      setActiveConversation(conversationId);
      setConversations((previous) => [newConversation, ...previous]);
    }

    const existingConversation = conversations.find(
      (conversation) => conversation.id === conversationId
    );

    const previousMessages = existingConversation?.messages || [];

    const userMessage = {
      id: makeId(),
      role: "user",
      text: creatorMessage,
      attachments: stagedAttachments.map(item => ({ name: item.file.name, mimeType: item.file.type, size: item.file.size, kind: item.file.type.startsWith("image/") ? "image" : item.file.type.startsWith("video/") ? "video" : item.file.type.startsWith("audio/") ? "audio" : "file", status: "Uploading", preview: item.preview })),
      createdAt: new Date().toISOString()
    };

    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              title: conversation.messages.length === 0
                ? getTitle(creatorMessage)
                : conversation.title,
              messages: [...conversation.messages, userMessage],
              updatedAt: new Date().toISOString()
            }
          : conversation
      )
    );

    setGenerating(true);

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const accessToken = sessionData.session?.access_token;

      if (!accessToken) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      // Reuse the creator's selected shared project when starting a new
      // conversation. StudioWorkspace stores this selection across studios.
      // Existing conversations keep their original project association.
      let selectedSharedProjectId = null;
      try {
        selectedSharedProjectId = localStorage.getItem("nyx-active-project-id") || null;
      } catch {
        selectedSharedProjectId = null;
      }

      let cloudProjectId =
        existingConversation?.projectId || selectedSharedProjectId;
      let cloudConversationId = existingConversation?.cloudConversationId || null;

      if (cloudProjectId) {
        const { data: selectedProject, error: selectedProjectError } = await supabase
          .from("nyx_projects")
          .select("id")
          .eq("id", cloudProjectId)
          .eq("user_id", sessionData.session.user.id)
          .maybeSingle();

        if (selectedProjectError) throw selectedProjectError;
        if (!selectedProject) {
          throw new Error(
            "Your selected shared project could not be found. Open a studio and select the project again."
          );
        }
      } else {
        // Standalone conversations are not projects. Only attach a chat to
        // a project when the creator explicitly selected one.
        cloudProjectId = null;
      }

      if (existingConversation?.projectId !== cloudProjectId) {
        setConversations((previous) => previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, projectId: cloudProjectId }
            : conversation
        ));
      }

      if (!cloudConversationId) {
        const { data: cloudConversation, error: conversationError } = await supabase
          .from("nyx_conversations")
          .insert({
            user_id: sessionData.session.user.id,
            project_id: cloudProjectId,
            studio_id: activeStudio.id,
            title: getTitle(creatorMessage)
          })
          .select("id")
          .single();

        if (conversationError) throw conversationError;
        cloudConversationId = cloudConversation.id;

        setConversations((previous) => previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, cloudConversationId }
            : conversation
        ));
      }

      const uploadedAttachments = await uploadMessageAttachments(stagedAttachments, cloudConversationId);
      const displayAttachments = attachmentDisplay(uploadedAttachments);
      setConversations(previous => previous.map(conversation => conversation.id === conversationId
        ? { ...conversation, messages: conversation.messages.map(item => item.id === userMessage.id ? { ...item, attachments: uploadedAttachments.map((file, index) => ({ ...displayAttachments[index], status: "Uploaded", url: file.url, preview: file.url })) } : item) }
        : conversation));

      const { error: userMessageError } = await supabase
        .from("nyx_messages")
        .insert({
          conversation_id: cloudConversationId,
          user_id: sessionData.session.user.id,
          role: "user",
          content: creatorMessage,
          metadata: { attachments: displayAttachments }
        });

      if (userMessageError) throw userMessageError;

      const history = previousMessages
        .filter((item) =>
          ["user", "assistant"].includes(item.role) &&
          typeof item.text === "string" &&
          item.text.trim()
        )
        .slice(-12)
        .map((item) => ({
          role: item.role,
          content: item.text
        }));

      const { data, error } = await supabase.functions.invoke(
        "nyx-core",
        {
          body: {
            message: creatorMessage,
            attachments: uploadedAttachments.map(file => ({ name: file.name, mimeType: file.mimeType, kind: file.kind, url: file.url, frames: file.frames || [] })),
            studioId: activeStudio.id,
            studioName: activeStudio.name,
            projectId: cloudProjectId,
            history
          },
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        }
      );

      if (error) throw new Error(await getServerError(error));

      const result = data?.data && typeof data.data === "object"
        ? data.data
        : data;

      if (typeof result?.response !== "string" || !result.response.trim()) {
        throw new Error(data?.error || "NYX did not return a response.");
      }

      const { error: assistantMessageError } = await supabase
        .from("nyx_messages")
        .insert({
          conversation_id: cloudConversationId,
          user_id: sessionData.session.user.id,
          role: "assistant",
          content: result.response,
          metadata: {
            provider: result.provider || null,
            model: result.model || null,
            productionStatus: result.productionStatus || null
          }
        });

      if (assistantMessageError) throw assistantMessageError;
      addAssistantMessage(conversationId, result.response);
    } catch (error) {
      console.error("NYX CORE error:", error);
      setConversations(previous => previous.map(conversation => conversation.id === conversationId
        ? { ...conversation, messages: conversation.messages.map(item => item.id === userMessage.id && item.attachments?.length ? { ...item, attachments: item.attachments.map(file => file.status === "Uploading" ? { ...file, status: "Upload failed" } : file) } : item) }
        : conversation));

      addAssistantMessage(
        conversationId,
        `I couldn't complete that request. ${error.message || "Please try again."}`
      );
    } finally {
      setGenerating(false);
    }
  };

  const attachReferences = async (references) => {
    if (!activeStudio) return { message: "Open a studio before attaching research." };

    let projectId = "";
    try { projectId = localStorage.getItem("nyx-active-project-id") || ""; } catch { /* Project selection is optional. */ }

    const importedReferences = await Promise.all((references || []).map(async (reference) => {
      const item = { ...reference, label: reference.title || reference.label || reference.url, importStatus: "Reference only" };
      if (!projectId) {
        item.importStatus = "No shared project selected; link attached only";
        return item;
      }
      try {
        if (reference.resourceType === "video" && reference.downloadUrl) {
          const asset = await importDirectVideoUrl({
            projectId, studioId: activeStudio.id, url: reference.downloadUrl,
            sourceUrl: reference.url, sourceTitle: reference.title,
            description: reference.notes, creator: reference.creator,
            license: reference.license, licenseUrl: reference.licenseUrl,
            attribution: reference.attribution,
            contentEvidence: reference.notes
          });
          item.projectAssetId = asset.id;
          item.importStatus = "Video imported to Project Files";
          return item;
        }

        const isResearchDocument = ["document", "dataset"].includes(reference.resourceType);
        const mediaUrl = reference.resourceType === "image"
          ? (reference.downloadUrl || reference.url || reference.previewUrl)
          : reference.resourceType === "audio" && /\.(mp3|wav|m4a|ogg|flac)(?:$|[?#])/i.test(reference.downloadUrl || reference.url || "")
            ? (reference.downloadUrl || reference.url)
            : isResearchDocument && reference.downloadUrl
              ? reference.downloadUrl
              : "";
        if (!mediaUrl) return item;

        const parsed = new URL(mediaUrl);
        if (parsed.protocol !== "https:" || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(parsed.hostname) || parsed.hostname.endsWith(".local")) {
          item.importStatus = "Unsafe or unsupported media URL; link only";
          return item;
        }
        const response = await fetch(parsed.toString(), { credentials: "omit", redirect: "follow" });
        if (!response.ok) throw new Error("Source download returned HTTP " + response.status + ".");
        const finalUrl = new URL(response.url || parsed.toString());
        if (finalUrl.protocol !== "https:" || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(finalUrl.hostname) || finalUrl.hostname.endsWith(".local")) {
          throw new Error("The media redirect was not a public HTTPS URL.");
        }
        const blob = await response.blob();
        if (!blob.size || blob.size > 50 * 1024 * 1024) throw new Error("Media is empty or exceeds NYX's 50 MB limit.");
        const mime = String(blob.type || response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        const documentMimeTypes = [
          "application/pdf", "text/plain", "text/csv", "application/csv",
          "application/msword", "application/rtf", "text/rtf",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "application/json"
        ];
        const allowedMime = reference.resourceType === "image"
          ? ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(mime)
          : reference.resourceType === "audio"
            ? mime.startsWith("audio/") || (mime === "application/octet-stream" && /\.(mp3|wav|m4a|ogg|flac)(?:$|[?#])/i.test(mediaUrl))
            : isResearchDocument
              ? documentMimeTypes.includes(mime) || (mime === "application/octet-stream" && /\.(pdf|txt|csv|doc|docx|rtf|xls|xlsx|ppt|pptx|json)(?:$|[?#])/i.test(mediaUrl))
              : false;
        if (!allowedMime) throw new Error("The source did not return a supported " + reference.resourceType + " file.");
        const extensionByMime = {
          "image/jpeg": "jpg", "application/pdf": "pdf", "text/plain": "txt",
          "text/csv": "csv", "application/csv": "csv", "application/msword": "doc",
          "application/rtf": "rtf", "text/rtf": "rtf",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
          "application/vnd.ms-excel": "xls",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
          "application/vnd.ms-powerpoint": "ppt",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
          "application/epub+zip": "epub", "application/json": "json"
        };
        const sourceExtension = (() => { try { return new URL(mediaUrl).pathname.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() || ""; } catch { return ""; } })();
        const extension = extensionByMime[mime] || sourceExtension || (mime.startsWith("image/") || mime.startsWith("audio/") ? mime.split("/")[1].replace(/[^a-z0-9]/g, "") : "") || "bin";
        const safeBaseName = (reference.title || "research-media").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[^a-z0-9._-]+/gi, "-").slice(0, 90);
        const file = new File([blob], safeBaseName + "." + extension, { type: mime === "application/octet-stream" ? "application/octet-stream" : mime });
        const asset = await saveProjectAsset({
          projectId, studioId: activeStudio.id, file,
          assetType: isResearchDocument ? "document" : reference.resourceType,
          metadata: {
            importedFrom: "nyx-universal-research",
            sourceUrl: reference.url,
            sourceTitle: reference.title,
            creator: reference.creator || "",
            license: reference.license || "",
            licenseUrl: reference.licenseUrl || "",
            attribution: reference.attribution || "",
            reuseStatus: reference.reuseStatus || "reference-only",
            sourceAttributionRequired: true,
            privateDraftNotice: "Imported for the selected NYX project. Public reuse permission is not established unless the source licence explicitly confirms it."
          }
        });
        item.projectAssetId = asset.id;
        item.importStatus = reference.resourceType === "image"
          ? "Image imported to Project Files"
          : reference.resourceType === "audio"
            ? "Audio imported to Project Files"
            : "Research document imported to Project Files";
      } catch (error) {
        item.importStatus = "Import failed: " + String(error?.message || "source unavailable").slice(0, 140);
      }
      return item;
    }));

    let conversationId = activeConversation;
    if (!conversationId) {
      const newConversation = {
        id: makeId(),
        studioId: activeStudio.id,
        title: "Research references",
        messages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      conversationId = newConversation.id;
      setActiveConversation(conversationId);
      setConversations((previous) => [newConversation, ...previous]);
    }

    const referenceText = importedReferences.map((item) =>
      "- " + (item.title || item.label || "Research source") + ": " + item.url + " [" + item.importStatus + "]"
    ).join("\n");
    const messageText = "Research materials added for " + activeStudio.name + ". NYX should use these source links and any imported Project Files in the next task.\n" + referenceText;
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              messages: [...conversation.messages, {
                id: makeId(), role: "user", text: messageText,
                references: importedReferences, createdAt: new Date().toISOString()
              }],
              updatedAt: new Date().toISOString()
            }
          : conversation
      )
    );
    setPage("chat");
    const importedCount = importedReferences.filter(item => item.projectAssetId).length;
    return {
      importedCount,
      referenceCount: importedReferences.length,
      message: importedCount
        ? importedCount + " media file(s) imported to Project Files; all research links attached to the studio chat."
        : "Research links attached to the studio chat. Select a shared project and use direct downloadable files to import media."
    };
  };

  const deleteConversation = (id) => {
    setConversations((previous) =>
      previous.filter((conversation) => conversation.id !== id)
    );

    if (activeConversation === id) {
      setActiveConversation(null);
      setActiveStudio(null);
      setPage("home");
    }
  };

  const handleAuth = async (event) => {
    event.preventDefault();
    setLoading(true);
    setAuthMessage("");

    try {
      if (authMode === "signup") {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;

        setAuthMessage(
          "Account created. Check your email if confirmation is required."
        );
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password
        });

        if (error) throw error;

        setUser(data.user || null);
        setAuthMessage("Welcome back.");
        setPage("home");
      }
    } catch (error) {
      setAuthMessage(error.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAllNYXData = async () => {
    if (deletingData) return;
    if (deleteDataPhrase.trim() !== "DELETE") {
      setDeleteDataError("Type the exact word DELETE in capital letters to confirm permanent cleanup.");
      return;
    }
    setDeletingData(true);
    setDeleteDataError("");
    setDeleteDataResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("nyx-delete-my-data", {
        body: { confirm: "DELETE_MY_NYX_DATA" }
      });
      if (error) {
        let detail = error.message || "NYX data cleanup failed.";
        try {
          const responseBody = await error.context?.json?.();
          detail = responseBody?.error || responseBody?.message || detail;
        } catch {}
        throw new Error(detail);
      }
      if (!data?.success) throw new Error(data?.error || "NYX did not confirm that cleanup completed.");

      setConversations([]);
      setSavedProjects([]);
      setSavedStudioConversations([]);
      setSavedReels([]);
      setActiveConversation(null);
      setActiveStudio(null);
      setWorkspaceConversationId(null);
      setActiveSharedProjectId("");
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem("nyx-active-project-id");
      } catch {}
      setDeleteDataResult(data);
      setDeleteDataOpen(false);
      setDeleteDataPhrase("");
    } catch (error) {
      setDeleteDataError(error?.message || "NYX data cleanup failed. You can retry safely.");
    } finally {
      setDeletingData(false);
    }
  };

  const handleSignOut = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;

      setUser(null);
      setPage("home");
    } catch (error) {
      setAuthMessage(error.message || "Could not sign out.");
    }
  };

  const filteredStudios = STUDIOS.filter((studio) => studio.id !== "research").filter((studio) =>
    `${studio.name} ${studio.description}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  if (page === "auth") {
    return (
      <main className="nyx-app">
        <section className="nyx-auth-page">
          <button
            className="nyx-back-button"
            onClick={() => setPage("account")}
          >
            <ArrowLeft size={18} /> Back
          </button>

          <div className="nyx-auth-card">
            <Sparkles size={35} />
            <h1>{authMode === "signup" ? "Join NYX" : "Welcome back"}</h1>
            <p>Your creative universe starts here.</p>

            <form onSubmit={handleAuth}>
              <input
                type="email"
                placeholder="Email address"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />

              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={6}
              />

              <button type="submit" disabled={loading}>
                {loading
                  ? "Please wait..."
                  : authMode === "signup"
                    ? "Create account"
                    : "Sign in"}
              </button>
            </form>

            {authMessage && <p>{authMessage}</p>}

            <button
              className="nyx-text-button"
              onClick={() => {
                setAuthMode(authMode === "signup" ? "signin" : "signup");
                setAuthMessage("");
              }}
            >
              {authMode === "signup"
                ? "Already have an account? Sign in"
                : "New to NYX? Create an account"}
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (page === "studio-workspace" && workspaceStudioId) {
    return (
      <main className="nyx-app">
        <header className="nyx-workspace-menu-bar">
          <button
            className="nyx-menu-toggle"
            type="button"
            onClick={() => { setMenuSection("overview"); setPage("menu"); }}
            aria-label="Open History, Projects and Production menu"
          >
            <MenuIcon size={20} />
            <span>Menu</span>
          </button>
          <span className="nyx-workspace-menu-title">NYX · Visual Production</span>
        </header>
        <StudioWorkspaceErrorBoundary onBack={() => setPage("studio")}>
          <Suspense fallback={<section role="status" aria-live="polite" style={{ minHeight: "45vh", display: "grid", placeItems: "center", padding: 24, color: "#e9ddf5", background: "#0b0712" }}>Opening your studio…</section>}>
            <StudioWorkspace
              key={workspaceConversationId || workspaceStudioId}
              studioId={workspaceStudioId}
              chatOnly
              universalMode={workspaceUniversalMode}
              newProjectOnStart={workspaceNewProject}
              initialConversationId={workspaceConversationId}
              onBack={() => setPage("studio")}
              onResearch={() => {}}
            />
          </Suspense>
        </StudioWorkspaceErrorBoundary>

        <BottomNavigation
          page="studio"
          onNavigate={navigate}
        />
      </main>
    );
  }

  if (page === "chat" && activeStudio) {
    const StudioIcon = activeStudio.icon;
    const hasMessages = (currentConversation?.messages || []).length > 0;

    return (
      <main className="nyx-app nyx-chat-screen">
        <header className="nyx-chat-header">
          <button
            className="nyx-chat-back"
            onClick={goHome}
            aria-label="Back to homepage"
            title="Back to homepage"
          >
            <ArrowLeft size={21} />
          </button>

          <div className="nyx-chat-heading">
            <div
              className="nyx-chat-studio-icon"
              style={{ color: activeStudio.color }}
            >
              <StudioIcon size={20} />
            </div>

            <div>
              <strong>{activeStudio.name}</strong>
              <small>
                <span className="nyx-online-dot" />
                NYX creative assistant
              </small>
            </div>
          </div>

          <button
            className={`nyx-chat-search-button ${chatSearchOpen ? "selected" : ""}`}
            onClick={() => {
              setChatSearchOpen((open) => !open);
              setChatSearch("");
            }}
            aria-label="Search this conversation"
            title="Search conversation"
          >
            {chatSearchOpen ? <X size={20} /> : <Search size={20} />}
          </button>
        </header>

        {chatSearchOpen && (
          <div className="nyx-chat-search-bar">
            <Search size={17} />

            <input
              autoFocus
              value={chatSearch}
              onChange={(event) => setChatSearch(event.target.value)}
              placeholder="Search messages in this chat..."
            />

            {chatSearch && (
              <button
                onClick={() => setChatSearch("")}
                aria-label="Clear search"
              >
                <X size={16} />
              </button>
            )}
          </div>
        )}

        <section className="nyx-chat-main">
          <div
            ref={messagesContainerRef}
            className={`nyx-messages ${!hasMessages ? "nyx-messages-empty" : ""}`}
          >
            {!hasMessages ? (
              <div className="nyx-chat-welcome">
                <div className="nyx-welcome-orb">
                  <Sparkles size={30} />
                </div>

                <span className="nyx-welcome-eyebrow">
                  YOUR CREATIVE SPACE
                </span>

                <h1>
                  Let's make something <span>beautiful.</span>
                </h1>

                <p>
                  Tell me what's on your mind. We can explore your idea
                  and shape it together.
                </p>

                <div className="nyx-prompt-list">
                  {[
                    "Help me develop a creative idea",
                    "Let's plan a new project",
                    "I have a concept. Help me bring it to life."
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => sendMessage(prompt)}
                      disabled={generating}
                    >
                      <Sparkles size={15} />
                      <span>{prompt}</span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              </div>
            ) : visibleMessages.length ? (
              visibleMessages.map((item) => (
                <MessageBubble
                  item={item}
                  key={item.id}
                  searchTerm={chatSearch}
                />
              ))
            ) : (
              <div className="nyx-no-search-results">
                <Search size={25} />
                <p>No matching messages found.</p>
              </div>
            )}

            {generating && (
              <div className="nyx-message-row nyx-message-assistant">
                <div className="nyx-message-avatar">
                  <Sparkles size={15} />
                </div>

                <div className="nyx-message-bubble nyx-typing-bubble">
                  <span className="nyx-typing-dots">
                    <i /><i /><i />
                  </span>
                  <small>NYX is thinking</small>
                </div>
              </div>
            )}
          </div>

          <div className="nyx-composer-area">
            <Composer onSend={sendMessage} disabled={generating} />
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="nyx-app">
      <header className="nyx-topbar">
        <button className="nyx-brand" onClick={goHome}>
          <Sparkles size={23} />
          <span>NYX</span>
        </button>

        <div className="nyx-topbar-actions">
          <button
            className="nyx-menu-toggle"
            type="button"
            onClick={() => { setMenuSection("overview"); setPage("menu"); }}
            aria-label="Open History, Projects and Production menu"
            title="Menu"
          >
            <MenuIcon size={21} />
            <span>Menu</span>
          </button>
          <button
            className="nyx-account-button"
            onClick={() => setPage("account")}
          >
            <UserRound size={18} />
            {user ? "Account" : "Sign in"}
          </button>
        </div>
      </header>

      {page === "menu" ? (
        <section className="nyx-page-content nyx-menu-page">
          <div className="nyx-page-title"><MenuIcon size={24} /><h1>NYX Menu</h1></div>
          <p>Your creative universe, organised in one place.</p>
          {menuSection !== "overview" && (
            <button className="nyx-menu-back" type="button" onClick={() => setMenuSection("overview")}>
              <ArrowLeft size={17} /> Menu
            </button>
          )}
          {menuSection === "overview" ? (
            <div className="nyx-menu-sections">
              <button type="button" className="nyx-menu-section" onClick={() => setMenuSection("history")}>
                <span className="nyx-menu-number">01</span><span><strong>History</strong><small>Open previous conversations</small></span><ChevronRight size={19} />
              </button>
              <button type="button" className="nyx-menu-section" onClick={() => setMenuSection("projects")}>
                <span className="nyx-menu-number">02</span><span><strong>Major Projects</strong><small>Choose a shared project across studios</small></span><ChevronRight size={19} />
              </button>
              <button type="button" className="nyx-menu-section" onClick={() => setMenuSection("studios")}>
                <span className="nyx-menu-number">03</span><span><strong>Production</strong><small>Open the 12 production studios</small></span><ChevronRight size={19} />
              </button>
            </div>
          ) : menuSection === "history" ? (
            <>
              <h2>01 — History</h2>
              <p>Your saved conversations. Select one to continue.</p>
              {!user ? <div className="nyx-empty-chat"><p>Sign in to view saved studio history.</p></div> :
                projectConversationsLoading ? <p>Loading saved studio conversations…</p> :
                savedStudioConversationsError ? <p className="nyx-chat-error">{savedStudioConversationsError}</p> :
                savedStudioConversations.length === 0 ? <div className="nyx-empty-chat"><p>No saved studio conversations yet.</p></div> :
                savedStudioConversations.map((conversation, index) => {
                  const studio = findStudio(conversation.studio_id);
                  return <div className="nyx-project-item" key={conversation.id}>
                    <button type="button" onClick={() => openSavedStudioConversation(conversation)}>
                      <span className="nyx-menu-number">{String(index + 1).padStart(2, "0")}</span>
                      <span><strong>{conversation.title || "New conversation"}</strong><small>{studio?.name || "Studio"} · {formatDate(conversation.updated_at)}</small></span>
                    </button>
                  </div>;
                })}
            </>
          ) : menuSection === "projects" ? (
            <>
              <h2>02 — Major Projects</h2>
              <p>Select a project to make it active across your studios.</p>
              {!user ? <div className="nyx-empty-chat"><p>Sign in to view your major projects.</p></div> :
                savedProjectsLoading ? <p>Loading major projects...</p> :
                savedProjectsError ? <p className="nyx-chat-error">{savedProjectsError}</p> :
                savedProjects.length === 0 ? <div className="nyx-empty-chat"><p>No major projects yet.</p></div> :
                savedProjects.map((project, index) => (
                  <div className="nyx-project-item" key={project.id}>
                    <button type="button" onClick={() => { selectSharedProject(project.id); openStudioWorkspace(findStudio(project.lead_studio_id) || STUDIOS[0]); }} aria-pressed={activeSharedProjectId === project.id}>
                      <span className="nyx-menu-number">{String(index + 1).padStart(2, "0")}</span>
                      <span><strong>{project.title || "Untitled project"}</strong><small>{project.lead_studio_id || "Creative project"} · {project.status || "active"}</small>{project.description ? <small>{project.description}</small> : null}</span>
                    </button>
                    {activeSharedProjectId === project.id && <span className="nyx-project-selected">Active</span>}
                  </div>
                ))}
            </>
          ) : (
            <>
              <h2>03 — Production</h2>
              <p>Choose a production studio to open its workspace.</p>
              <div className="nyx-menu-studio-list">
                {STUDIOS.filter(studio => studio.id !== "research").map((studio, index) => {
                  const Icon = studio.icon;
                  return <button type="button" className="nyx-menu-studio" key={studio.id} onClick={() => openStudioWorkspace(studio)}>
                    <span className="nyx-menu-number">{String(index + 1).padStart(2, "0")}</span>
                    <Icon size={19} style={{ color: studio.color }} />
                    <span><strong>{studio.name}</strong><small>{studio.description}</small></span>
                    <ChevronRight size={17} />
                  </button>;
                })}
              </div>
            </>
          )}
        </section>
      ) : page === "home" ? (
        <Home
          onNavigate={navigate}
          onNewChat={() => startConversation(STUDIOS[0])}
        />
      ) : page === "studio" ? (
        <section className="nyx-page-content">
          <h1>Creative Studios</h1>
          <p>Choose a studio to bring your ideas to life.</p>

          <input
            className="nyx-search-input"
            type="search"
            placeholder="Find a studio..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />

          <div className="nyx-studio-grid">
            {filteredStudios.map((studio) => (
              <StudioCard
                key={studio.id}
                studio={studio}
                onClick={() => openStudioWorkspace(studio)}
              />
            ))}
          </div>
        </section>
      ) : page === "play" ? (
        <PlayStation
          user={user}
          projects={savedProjects}
          activeProjectId={activeSharedProjectId}
          onNavigate={navigate}
          onOpenGameCreation={() => openStudioWorkspace(findStudio("games"))}
          launchGameId={new URLSearchParams(window.location.search).get("game") || ""}
        />
      ) : page === "reels" ? (
        <section className="nyx-page-content">
          <div className="nyx-page-title">
            <Video size={25} />
            <h1>Your Reels</h1>
          </div>

          <p>Your saved, playable video exports from NYX projects.</p>

          {!user ? (
            <div className="nyx-empty-chat">
              <Film size={38} />
              <h3>Sign in to view your videos</h3>
              <p>Your saved videos are private to your NYX account.</p>
            </div>
          ) : reelsLoading ? (
            <div className="nyx-empty-chat"><p>Loading your saved videos…</p></div>
          ) : reelsError ? (
            <div className="nyx-chat-error">{reelsError}</div>
          ) : savedReels.length === 0 ? (
            <div className="nyx-empty-chat">
              <Film size={38} />
              <h3>No playable videos yet</h3>
              <p>Finished MP4 and WebM exports saved to Project Files will appear here.</p>
            </div>
          ) : (
            <div className="nyx-reels-grid">
              {savedReels.map((asset, index) => (
                <article className="nyx-reel-card" key={asset.id}>
                  {asset.playbackUrl ? (
                    <video
                      src={asset.playbackUrl}
                      controls
                      playsInline
                      preload="metadata"
                      aria-label={asset.file_name || "Saved NYX video"}
                    />
                  ) : (
                    <div className="nyx-empty-chat"><p>Video could not be opened. Reopen Project Files to retry.</p></div>
                  )}
                  <div className="nyx-reel-caption">
                    <strong>{asset.file_name || "NYX video " + (index + 1)}</strong>
                    <small>{asset.studio_id || "Studio"} · {new Date(asset.created_at).toLocaleDateString()}</small>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : page === "projects" ? (
        <section className="nyx-page-content">
          <h1>Your Projects</h1>
          <p>Saved creative projects shared across your NYX studios.</p>

          {!user ? (
            <div className="nyx-empty-chat">
              <FolderOpen size={35} />
              <h3>Sign in to view saved projects</h3>
              <p>Your project records are private to your account.</p>
            </div>
          ) : (
            <>
              <div className="nyx-projects-shared">
                <strong>ACTIVE SHARED PROJECT</strong>
                <select
                  value={activeSharedProjectId}
                  disabled={savedProjectsLoading || savedProjects.length === 0}
                  onChange={event => selectSharedProject(event.target.value)}
                >
                  <option value="">No project selected</option>
                  {savedProjects.map(project => (
                    <option key={project.id} value={project.id}>{project.title || "Untitled project"}</option>
                  ))}
                </select>
                <small>Choose a project to make it available across your studios.</small>
              </div>

              {savedProjectsLoading && <p>Loading saved projects...</p>}
              {savedProjectsError && <p className="nyx-chat-error">{savedProjectsError}</p>}
              {!savedProjectsLoading && !savedProjectsError && savedProjects.length === 0 && (
                <div className="nyx-empty-chat">
                  <FolderOpen size={35} />
                  <h3>No saved projects found</h3>
                  <p>Your existing database projects will appear here when available.</p>
                </div>
              )}
              {savedProjects.map(project => (
                <div className="nyx-project-item" key={project.id}>
                  <button
                    type="button"
                    onClick={() => selectSharedProject(project.id)}
                    aria-pressed={activeSharedProjectId === project.id}
                  >
                    <FolderOpen size={19} />
                    <span>
                      <strong>{project.title || "Untitled project"}</strong>
                      <small>{project.status || "active"} · {project.lead_studio_id || "No lead studio"} · Updated {formatDate(project.updated_at || project.created_at)}</small>
                      {project.description ? <small>{project.description}</small> : null}
                    </span>
                  </button>
                  {activeSharedProjectId === project.id && <span className="nyx-project-selected">Shared</span>}
                </div>
              ))}
            </>
          )}

          <h2 style={{ marginTop: 28 }}>Recent conversations</h2>
          <p>These are chats, not separate project records.</p>
          {!activeSharedProjectId ? (
            <div className="nyx-empty-chat"><p>Select The Last Kingdom above to view its conversations.</p></div>
          ) : projectConversationsLoading ? (
            <p>Loading project conversations...</p>
          ) : projectRecentConversations.length === 0 ? (
            <div className="nyx-empty-chat"><p>No conversations are linked to this project yet.</p></div>
          ) : projectRecentConversations.map(conversation => {
            const studio = findStudio(conversation.studio_id);
            return (
              <div className="nyx-project-item" key={conversation.id}>
                <button type="button" onClick={() => openSavedStudioConversation(conversation)}>
                  <FolderOpen size={19} />
                  <span>
                    <strong>{conversation.title || "New conversation"}</strong>
                    <small>{studio?.name || "Studio"} · {formatDate(conversation.updated_at)}</small>
                  </span>
                </button>
              </div>
            );
          })}
        </section>
      ) : page === "account" ? (
        <section className="nyx-page-content">
          <h1>Your Account</h1>
          <p>Manage your NYX account and preferences.</p>

          <div className="nyx-account-card">
            <div className="nyx-account-avatar">
              <UserRound size={28} />
            </div>

            <div>
              <strong>{user ? user.email : "Guest account"}</strong>
              <p>
                {user
                  ? "You are signed in to NYX."
                  : "Sign in to access your account."}
              </p>
            </div>
          </div>

          <TikTokAccountPanel user={user} />

          {!user && (
            <>
              <button
                className="nyx-action-button"
                onClick={() => {
                  setAuthMode("signin");
                  setAuthMessage("");
                  setPage("auth");
                }}
              >
                Sign in
              </button>

              <button
                className="nyx-action-button"
                onClick={() => {
                  setAuthMode("signup");
                  setAuthMessage("");
                  setPage("auth");
                }}
              >
                Create an account
              </button>
            </>
          )}

          <button
            className="nyx-action-button"
            onClick={() => setPage("settings")}
          >
            <Settings size={18} /> Settings
          </button>

          {user && (
            <button className="nyx-action-button" onClick={handleSignOut}>
              <LogOut size={18} /> Sign out
            </button>
          )}
        </section>
      ) : page === "settings" ? (
        <section className="nyx-page-content">
          <button
            className="nyx-back-button"
            onClick={() => setPage("account")}
          >
            <ArrowLeft size={18} /> Account
          </button>

          <h1>Settings</h1>
          <p>Manage your NYX preferences.</p>

          <div className="nyx-settings-item">
            <Sparkles size={19} />
            <span>
              <strong>Appearance</strong>
              <small>NYX uses its dark creative theme.</small>
            </span>
          </div>

          <div className="nyx-settings-item">
            <FolderOpen size={19} />
            <span>
              <strong>Conversation storage</strong>
              <small>
                Studio conversations and project files are saved to your NYX account. Older legacy chats may remain on this device.
              </small>
            </span>
          </div>

          <div className="nyx-settings-item">
            <Compass size={19} />
            <span>
              <strong>Research and discovery</strong>
              <small>
                Research tools are available through the Research section.
              </small>
            </span>
          </div>

          <EngineConnectionsPanel user={user} />

          {user && (
            <section className="nyx-settings-item" style={{ display: "block", border: "1px solid rgba(248,113,113,.35)", marginTop: 20 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Trash2 size={19} color="#f87171" />
                <strong>Delete all NYX data</strong>
              </div>
              <small style={{ display: "block", marginTop: 8 }}>
                Permanently delete all your NYX projects, conversations, messages, research, studio runs, saved files, connected TikTok credentials and game-room data. This includes Aisha and every other project. Your NYX sign-in account will remain active.
              </small>
              {!deleteDataOpen ? (
                <button
                  type="button"
                  className="nyx-action-button"
                  style={{ marginTop: 12, borderColor: "#f87171", color: "#fca5a5" }}
                  onClick={() => { setDeleteDataError(""); setDeleteDataPhrase(""); setDeleteDataOpen(true); }}
                >
                  <Trash2 size={17} /> Delete all my NYX data
                </button>
              ) : (
                <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
                  <strong style={{ color: "#fca5a5" }}>This cannot be undone.</strong>
                  <small>Type DELETE below, then confirm. Your login account will not be deleted.</small>
                  <input
                    aria-label="Type DELETE to confirm"
                    value={deleteDataPhrase}
                    onChange={(event) => setDeleteDataPhrase(event.target.value)}
                    placeholder="Type DELETE"
                    autoComplete="off"
                  />
                  {deleteDataError && <p className="nyx-chat-error" role="alert">{deleteDataError}</p>}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="nyx-action-button" onClick={() => { setDeleteDataOpen(false); setDeleteDataPhrase(""); }} disabled={deletingData}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="nyx-action-button"
                      style={{ borderColor: "#f87171", color: "#fca5a5" }}
                      onClick={handleDeleteAllNYXData}
                      disabled={deletingData}
                    >
                      {deletingData ? "Deleting NYX data…" : "Permanently delete everything"}
                    </button>
                  </div>
                </div>
              )}
              {deleteDataResult && (
                <p role="status" style={{ marginTop: 12, color: "#86efac" }}>
                  NYX data deletion completed. Removed {deleteDataResult.totalDatabaseRowsDeleted || 0} database records and {Object.values(deleteDataResult.storageDeleted || {}).reduce((sum, count) => sum + count, 0)} stored files. Your sign-in account remains active.
                </p>
              )}
            </section>
          )}

          {user && (
            <button className="nyx-action-button" onClick={handleSignOut}>
              <LogOut size={18} /> Sign out
            </button>
          )}
        </section>
      ) : (
        <Home
          onNavigate={navigate}
          onNewChat={() => startConversation(STUDIOS[0])}
        />
      )}

      <footer className="nyx-public-legal-links" aria-label="Legal information">
        <span>© 2026 NYX Creative Universe</span>
        <a href="/terms">Terms of Service</a>
        <a href="/privacy">Privacy Policy</a>
      </footer>
      <BottomNavigation page={page} onNavigate={navigate} />
    </main>
  );
}
