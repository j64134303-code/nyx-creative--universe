import React, { useState } from "react";
import { supabase } from "../lib/supabase";

const LABELS = {
  active: "Active",
  partially_active: "Partially connected",
  configured_unverified: "Key present · not verified",
  connected: "Live provider check verified",
  rate_limited: "Provider rate limited",
  provider_error: "Provider check failed",
  timeout: "Provider timed out",
  missing_credentials: "Needs connection",
  built_in_unverified: "Built in · device test needed",
  not_implemented: "Not connected yet"
};

export default function EngineConnectionsPanel({ user, brainMode = false }) {
  const [engines, setEngines] = useState([]);
  const [checkedAt, setCheckedAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [executionEnabled, setExecutionEnabled] = useState(null);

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

      const { data, error: invokeError } = await supabase.functions.invoke(brainMode ? "nyx-brain" : "nyx-core", {
        body: { action: "engine_status" },
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !Array.isArray(data.engines)) throw new Error(data?.error || "NYX could not read the engine connection status.");
      setEngines(data.engines); setCheckedAt(data.checkedAt || new Date().toISOString());
      setExecutionEnabled(typeof data.executionEnabled === "boolean" ? data.executionEnabled : null);
    } catch (e) { setError(e?.message || "Connection check failed. Try again."); }
    finally { setBusy(false); }
  };

  return (
    <section className="nyx-engine-connections" aria-label="NYX engine connections">
      <div className="nyx-engine-connections-heading">
        <div><strong>{brainMode ? "NYX Brain connections" : "NYX engine connections"}</strong><small>{brainMode ? "Check the active Brain and registered studio capabilities. Provider key checks do not start generation." : "Check provider credentials and identify missing production engines."}</small></div>
        <button type="button" className="nyx-action-button" onClick={checkConnections} disabled={busy || !user}>{busy ? "Checking…" : "Check connections"}</button>
      </div>
      {!user ? <p>Sign in to check private provider configuration.</p> : null}
      {error ? <p className="nyx-chat-error">{error}</p> : null}
      {checkedAt ? <small>Last checked: {new Date(checkedAt).toLocaleString()}{brainMode && executionEnabled !== null ? " · Brain execution gate: " + (executionEnabled ? "enabled" : "disabled") : ""}. Provider key checks report configuration only; no generation is started.</small> : null}
      {engines.length ? <div className="nyx-engine-connection-list">{engines.map(engine => (
        <div className="nyx-engine-connection" key={engine.id}>
          <div><strong>{engine.name}</strong><small>{engine.category}</small><p>{engine.note}</p></div>
          <span data-status={engine.status}>{LABELS[engine.status] || engine.status}{engine.httpStatus != null ? ` · HTTP ${engine.httpStatus}` : ""}</span>
        </div>
      ))}</div> : <p>Run a check to see the current connection status.</p>}
    </section>
  );
}
