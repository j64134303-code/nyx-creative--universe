import React, { useEffect, useRef, useState } from "react";
import { Plus, Image as ImageIcon, Video, FileText, X, Music2, Paperclip } from "lucide-react";

export default function AttachmentPicker({ files = [], onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const photoRef = useRef(null);
  const videoRef = useRef(null);
  const fileRef = useRef(null);
  const objectUrls = useRef(new Set());

  useEffect(() => () => {
    objectUrls.current.forEach(url => {
      try { URL.revokeObjectURL(url); } catch { /* Ignore cleanup errors. */ }
    });
    objectUrls.current.clear();
  }, []);

  const addFiles = event => {
    const input = event.currentTarget;
    const selected = Array.from(input.files || []).slice(0, Math.max(0, 10 - files.length));
    input.value = "";
    if (!selected.length) return;

    setPickerError("");
    const additions = selected.map(file => {
      let preview = "";
      try {
        if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && file instanceof Blob) {
          preview = URL.createObjectURL(file);
          objectUrls.current.add(preview);
        }
      } catch (error) {
        console.warn("NYX attachment preview unavailable:", error);
      }
      return {
        id: `${file.name || "attachment"}-${file.size || 0}-${file.lastModified || 0}-${Math.random().toString(36).slice(2)}`,
        file,
        preview
      };
    });

    try {
      onChange([...files, ...additions].slice(0, 10));
      setOpen(false);
    } catch (error) {
      console.error("NYX could not stage the selected attachment:", error);
      setPickerError("NYX couldn't prepare that file. Please try another photo.");
      additions.forEach(item => {
        if (item.preview) {
          try { URL.revokeObjectURL(item.preview); } catch { /* Ignore cleanup errors. */ }
          objectUrls.current.delete(item.preview);
        }
      });
    }
  };

  const remove = id => {
    const item = files.find(file => file.id === id);
    if (item?.preview) {
      try { URL.revokeObjectURL(item.preview); } catch { /* Ignore cleanup errors. */ }
      objectUrls.current.delete(item.preview);
    }
    onChange(files.filter(file => file.id !== id));
  };

  const sizeLabel = bytes => {
    const size = Number(bytes) || 0;
    return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="nyx-attachment-picker">
      <input ref={photoRef} hidden type="file" accept="image/*" multiple onChange={addFiles} />
      <input ref={videoRef} hidden type="file" accept="video/*" multiple onChange={addFiles} />
      <input ref={fileRef} hidden type="file" multiple onChange={addFiles} />
      <button type="button" className="nyx-attachment-plus" disabled={disabled || files.length >= 10}
        onClick={() => { setPickerError(""); setOpen(value => !value); }} aria-label="Add attachment" title="Attach photos, videos or files">
        <Plus size={20} />
      </button>
      {open && <div className="nyx-attachment-menu">
        <button type="button" onClick={() => photoRef.current?.click()}><ImageIcon size={17} /> Photos</button>
        <button type="button" onClick={() => videoRef.current?.click()}><Video size={17} /> Videos</button>
        <button type="button" onClick={() => fileRef.current?.click()}><FileText size={17} /> Files</button>
      </div>}
      {pickerError && <div role="alert" className="nyx-attachment-error">{pickerError}</div>}
      {files.length > 0 && <div className="nyx-attachment-staging" aria-label="Attachments ready to send">
        {files.map(item => {
          const file = item.file || {};
          const mimeType = typeof file.type === "string" ? file.type : "";
          const image = mimeType.startsWith("image/");
          const video = mimeType.startsWith("video/");
          const audio = mimeType.startsWith("audio/");
          return <div className="nyx-attachment-preview" key={item.id}>
            {image && item.preview ? <img src={item.preview} alt={file.name || "Selected photo"} /> :
              video && item.preview ? <video src={item.preview} muted playsInline preload="metadata" /> :
              <div className="nyx-attachment-file-icon">{audio ? <Music2 size={20} /> : image ? <ImageIcon size={20} /> : <Paperclip size={20} />}</div>}
            <div className="nyx-attachment-file-info">
              <strong>{file.name || "Selected attachment"}</strong>
              <small>{audio ? "Audio" : image ? "Photo" : video ? "Video" : (mimeType || "File")} · {sizeLabel(file.size)}</small>
              {audio && item.preview && <audio controls src={item.preview} />}
            </div>
            <button type="button" onClick={() => remove(item.id)} aria-label={`Remove ${file.name || "attachment"}`}><X size={15} /></button>
          </div>;
        })}
      </div>}
    </div>
  );
}
