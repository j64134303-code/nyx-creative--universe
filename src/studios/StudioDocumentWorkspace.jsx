import React, { useEffect, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { saveProjectAsset } from "./ProjectAssets";
import { isStudioDocumentOperation } from "./StudioExecutionPipeline.js";

const CONTENT_KEYS = ["content", "text", "script", "lyrics", "chapterText", "manuscriptText", "brief", "outline", "description"];

function safeFileName(value) {
  return String(value || "nyx-studio-deliverable").normalize("NFKD")
    .replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "nyx-studio-deliverable";
}

function documentText(deliverables, parameters, studioId, operationId, requireOperationTag) {
  const assigned = deliverables.filter(item =>
    item && typeof item.content === "string" && item.content.trim() &&
    item.studioId === studioId && (item.operation === operationId || (!requireOperationTag && !item.operation))
  );
  const sections = assigned.map(item => ({
    title: String(item.title || "Studio deliverable").slice(0, 180),
    type: String(item.type || "document").slice(0, 80),
    content: item.content.trim()
  }));
  if (!sections.length) {
    const fallback = CONTENT_KEYS.map(key => parameters?.[key])
      .find(value => typeof value === "string" && value.trim().length >= 80);
    if (fallback) sections.push({
      title: String(parameters?.title || "Studio deliverable").slice(0, 180),
      type: "studio-document",
      content: fallback.trim()
    });
  }
  if (!sections.length && !requireOperationTag && deliverables.length === 1 && !deliverables[0]?.studioId &&
      typeof deliverables[0]?.content === "string" && deliverables[0].content.trim()) {
    sections.push({
      title: String(deliverables[0].title || "Studio deliverable").slice(0, 180),
      type: String(deliverables[0].type || "studio-document").slice(0, 80),
      content: deliverables[0].content.trim()
    });
  }
  if (!sections.length) return null;
  return sections.map(item => "# " + item.title + "\n\n**Type:** " + item.type + "\n\n" + item.content).join("\n\n---\n\n");
}

export default function StudioDocumentWorkspace({ execution, projectId, onProjectSaved, onOperationCompleted, onOperationFailed }) {
  const handledExecution = useRef("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!execution?.id || handledExecution.current === execution.id) return;
    const studioId = String(execution.studioId || "");
    const operation = (execution.plan?.operations || []).find(item =>
      item?.studioId === studioId && isStudioDocumentOperation(item)
    );
    if (!operation) return;
    handledExecution.current = execution.id;

    const fail = reason => {
      setError(reason);
      setStatus("");
      onOperationFailed?.({
        studioId,
        operation: operation.operation,
        executionId: execution.id,
        error: reason,
        message: studioId + " could not save its assigned document. Independent studios will continue."
      });
    };

    if (!projectId) {
      fail("Open a NYX project before saving this studio document.");
      return;
    }

    const deliverables = Array.isArray(execution.output?.deliverables) ? execution.output.deliverables : [];
    const allPlannedOperations = execution.allOperations || execution.plan?.operations || [];
    const documentOperationCount = allPlannedOperations.filter(item => item?.studioId === studioId && isStudioDocumentOperation(item)).length;
    const requireOperationTag = documentOperationCount > 1 || allPlannedOperations.length > 1;
    const content = documentText(deliverables, operation.parameters || {}, studioId, operation.operation, requireOperationTag);
    if (!content || content.trim().length < 80) {
      fail("NYX did not return a complete document assigned to " + studioId + ". No placeholder file was saved.");
      return;
    }

    const matching = deliverables.filter(item => item?.studioId === studioId && (item.operation === operation.operation || (!requireOperationTag && !item.operation)) && typeof item.content === "string" && item.content.trim());
    const title = String(operation.parameters?.title || matching[0]?.title || studioId + " deliverable").trim().slice(0, 180);
    const file = new File([content], safeFileName(title) + ".md", { type: "text/markdown;charset=utf-8" });
    setError("");
    setStatus("Saving " + title + " to NYX Project Files…");

    (async () => {
      try {
        const asset = await saveProjectAsset({
          projectId,
          studioId,
          file,
          assetType: "document",
          metadata: {
            deliverableType: "studio-document",
            title,
            studioExecutionId: execution.id,
            studioOperation: operation.operation,
            productionRunId: execution.productionRunId || null,
            sourceDeliverableIds: matching.map(item => item.id).filter(Boolean),
            createdFromChat: true
          }
        });
        const handoffAccepted = await confirmStudioAssetHandoff(onProjectSaved, asset, execution.id);
        if (handoffAccepted === false) throw new Error("The document was uploaded, but NYX rejected its verified project handoff.");
        // Every document route is a real Worker stage. Confirm completion
        // for all owning studios so the shared queue does not leave Voice,
        // Marketing, Characters, Animation, Research or Film documents pending.
        await onOperationCompleted?.({ studioId, operation: operation.operation, executionId: execution.id });
        setStatus(title + " saved to NYX Project Files.");
      } catch (saveError) {
        fail(saveError?.message || "The studio document could not be saved.");
      }
    })();
  }, [execution, projectId, onProjectSaved, onOperationCompleted, onOperationFailed]);

  return (
    <section className="nyx-studio-document-result" aria-live="polite" aria-label="Studio document delivery">
      {error ? <p role="alert" className="nyx-chat-error">{error}</p> : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}
