/**
 * Keep project memory strictly inside the active project boundary.
 * The active chat remains a separate conversation; these records are only
 * bounded references to other chats explicitly attached to the same project.
 */
export function selectProjectMemoryThreads(conversations, projectId, currentConversationId = null, limit = 8) {
  if (!projectId || !Array.isArray(conversations)) return [];
  const safeLimit = Math.max(0, Math.min(20, Number(limit) || 8));
  return conversations
    .filter(item => item && item.project_id === projectId && item.id !== currentConversationId)
    .sort((a, b) => new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime())
    .slice(0, safeLimit);
}

export function formatProjectMemoryThread(conversation, messages) {
  if (!conversation || !Array.isArray(messages)) return "";
  const excerpt = messages
    .filter(entry => ["user", "assistant"].includes(entry?.role) && typeof entry.content === "string" && entry.content.trim())
    .slice(-6)
    .map(entry => (entry.role === "user" ? "Creator: " : "NYX: ") + entry.content.trim().slice(0, 900));
  if (!excerpt.length) return "";
  return [
    "CHAT: " + String(conversation.title || "Untitled").slice(0, 100),
    "STUDIO: " + String(conversation.studio_id || "unknown"),
    "TYPE: " + String(conversation.conversation_type || "conversation"),
    ...excerpt
  ].join("\n");
}
