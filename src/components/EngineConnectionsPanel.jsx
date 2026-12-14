import React, { useState } from "react";
import { supabase } from "../lib/supabase";

const LABELS = {
  configured_unverified: "Key present · not verified",
  connected: "Live search verified",
  rate_limited: "Provider rate limited",
  provider_error: "Provider check failed",
  timeout: "Provider timed out",
  missing_credentials: "Needs connection",
  built_in_unverified: "Built in · device test needed",
  not_implemented: "Not connected yet"
};

export default function EngineConnectionsPanel({ user }) {
  const [engines, setEngines] = useState([]);
  const [checkedAt, setCheckedAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const checkConnections = async () => {
    if (!user) { setError("Sign in to check your NYX connections."); return; }
    setBusy(true); setError("");
    try {
      // Resolve the active Supabase session and explicitly attach its JWT.
      // This keeps the read-only engine check on the same authenticated path
      // used by NYX studio requests.
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) throw new Error("Your session has expired. Sign in again, then retry the connection check.");

      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "engine_status" },
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !Array.isArray(data.engines)) throw new Error(data?.error || "NYX could not read the engine connection status.");
      setEngines(data.engines); setCheckedAt(data.checkedAt || new Date().toISOString());
    } catch (e) {
      const details = [e?.message, e?.name, e?.cause?.message, e?.context?.message]
        .filter((value, index, values) => typeof value === "string" && value.trim() && values.indexOf(value) === index);
      if (e?.context && typeof e.context.clone === "function") {
        try {
          const response = e.context;
          details.push("HTTP " + response.status + (response.statusText ? " " + response.statusText : ""));
          const raw = await response.clone().text();
          if (raw) {
            let payload;
            try { payload = JSON.parse(raw); } catch { payload = null; }
            const serverMessage = payload?.error || payload?.message || payload?.details || payload?.hint;
            if (serverMessage) details.push(String(serverMessage));
            else if (!payload) details.push(raw.slice(0, 500));
          }
        } catch (readError) {
          if (readError?.message) details.push(readError.message);
        }
      }
      setError((details.join(" · ") || "Unknown browser request failure. Check network access and retry.").slice(0, 900));
    }
    finally { setBusy(false); }
  };

  return (
    <section className="nyx-engine-connections" aria-label="NYX engine connections">
      <div className="nyx-engine-connections-heading">
        <div><strong>NYX engine connections</strong><small>Check provider credentials and identify missing production engines.</small></div>
        <button type="button" className="nyx-action-button" onClick={checkConnections} disabled={busy || !user}>{busy ? "Checking…" : "Check connections"}</button>
      </div>
      {!user ? <p>Sign in to check private provider configuration.</p> : null}
      {error ? <p className="nyx-chat-error">{error}</p> : null}
      {checkedAt ? <small>Last checked: {new Date(checkedAt).toLocaleString()} · Tavily and Cloudflare are checked with read-only provider requests. Other provider statuses may report secret presence only. No paid media generation is started.</small> : null}
      {engines.length ? <div className="nyx-engine-connection-list">{engines.map(engine => (
        <div className="nyx-engine-connection" key={engine.id}>
          <div><strong>{engine.name}</strong><small>{engine.category}</small><p>{engine.note}</p></div>
          <span data-status={engine.status}>{LABELS[engine.status] || engine.status}</span>
        </div>
      ))}</div> : <p>Run a check to see the current connection status.</p>}
    </section>
  );
}
