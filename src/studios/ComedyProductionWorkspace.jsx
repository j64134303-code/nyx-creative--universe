import React, { useEffect, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { saveProjectAsset } from "./ProjectAssets";

function downloadText(text, name) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeName(value) {
  return String(value || "nyx-comedy-script")
    .normalize("NFKD")
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70) || "nyx-comedy-script";
}

export default function ComedyProductionWorkspace({ execution, projectId, onProjectSaved, onOperationCompleted, onOperationFailed }) {
  const handledExecution = useRef("");
  const [title, setTitle] = useState("NYX Comedy Script");
  const [content, setContent] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!execution?.id || handledExecution.current === execution.id) return;
    const operation = (execution.plan?.operations || []).find(item =>
      item.studioId === "comedy" &&
      ["write_sketch", "write_standup", "write_comedy_scene", "revise_comedy", "create_document"].includes(item.operation)
    );
    if (!operation) return;
    handledExecution.current = execution.id;
    const requireOperationTag = (execution.allOperations || execution.plan?.operations || []).length > 1;
    const deliverable = (execution.output?.deliverables || []).find(item =>
      typeof item.content === "string" && item.content.trim() &&
      (item.studioId === "comedy" || /comedy|sketch|stand.?up/i.test(String(item.type || "") + " " + String(item.title || ""))) && (!requireOperationTag || (item.studioId === "comedy" && item.operation === operation.operation))
      && (!item.operation || item.operation === operation.operation)
    );
    const params = operation.parameters || {};
    const parameterScript = [params.script, params.comedyScript, params.sceneText, params.content, params.text]
      .find(value => typeof value === "string" && value.trim().length >= 120);
    const responseScript = String(execution.output?.response || "").trim();
    const usableResponse = responseScript.length >= 240 &&
      !/prepared the production work order|deliverable.*pending|studios? (?:are|is) preparing|recovered the production/i.test(responseScript);
    const script = String(deliverable?.content || parameterScript || (usableResponse ? responseScript : "")).trim();
    if (!script) {
      setError("The Comedy Studio received the task, but NYX returned no complete script to display.");
      setStatus("");
      onOperationFailed?.({studioId:"comedy",operation:operation.operation,error:"NYX returned no complete comedy script."});
      return;
    }
    const nextTitle = String(deliverable.title || operation.parameters?.title || "NYX Comedy Script");
    setTitle(nextTitle);
    setContent(script);
    setError("");
    setStatus(projectId ? "Comedy script generated. Saving it to NYX Project Files…" : "Comedy script generated, but no project is open for saving.");
    if (projectId) {
      (async () => {
        try {
          const file = new File([script], safeName(nextTitle) + ".md", { type: "text/markdown;charset=utf-8" });
          const asset = await saveProjectAsset({
            projectId,
            studioId: "comedy",
            file,
            assetType: "document",
            metadata: { deliverableType: "comedy-script", title: nextTitle, createdFromChat: true, productionRunId: execution.productionRunId || null, studioExecutionId: execution.id, studioOperation: operation.operation }
          });
          await confirmStudioAssetHandoff(onProjectSaved, asset, execution.id);
          setStatus("Comedy script generated from chat and saved to NYX Project Files.");
          onOperationCompleted?.({studioId:"comedy",operation:operation.operation,executionId:execution.id});
        } catch (err) {
          setError(err.message || "Comedy script was generated but could not be saved to Project Files.");
          setStatus("");
          onOperationFailed?.({studioId:"comedy",operation:operation.operation,error:err.message||"Comedy script save failed."});
        }
      })();
    } else {
      onOperationFailed?.({studioId:"comedy",operation:operation.operation,error:"No project is available to save the comedy script."});
    }
  }, [execution, projectId, onProjectSaved, onOperationFailed]);

  return (
    <section aria-label="Comedy production workspace" style={{ margin: "10px 12px", padding: 13, border: "1px solid #49365f", borderRadius: 13, background: "#120d1a", color: "#eee6f7" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div>
          <strong>Comedy Production</strong>
          <div style={{ fontSize: 12, opacity: .75 }}>Sketches · stand-up · scenes · dialogue</div>
        </div>
        <button type="button" disabled={!content} onClick={() => downloadText(content, safeName(title) + ".txt")}>Export script</button>
      </div>
      {error && <p role="alert" style={{ color: "#ff9ca8" }}>{error}</p>}
      {status && <p role="status" style={{ color: "#b9e6c8", fontSize: 12 }}>{status}</p>}
      {content ? (
        <article style={{ marginTop: 10, padding: 12, borderRadius: 9, background: "#0b0712", whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 420, overflowY: "auto" }}>
          <h3 style={{ marginTop: 0 }}>{title}</h3>
          {content}
        </article>
      ) : (
        <p style={{ fontSize: 13, opacity: .8 }}>Give NYX a comedy task in chat. The studio will display the complete script here and provide a text export.</p>
      )}
    </section>
  );
}
