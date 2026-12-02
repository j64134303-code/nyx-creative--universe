import React, { useRef, useState } from "react";
import { Plus, Image as ImageIcon, Video, X, Music2, Paperclip } from "lucide-react";

function detectKind(file) {
  const type = String(file?.type || "").toLowerCase();
  const name = String(file?.name || "").toLowerCase();
  if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif|svg)$/.test(name)) return "image";
  if (type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/.test(name)) return "video";
  if (type.startsWith("audio/") || /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/.test(name)) return "audio";
  return "file";
}

export default function AttachmentPicker({ files = [], onChange, disabled = false, actions = [] }) {
  const [open, setOpen] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const photoRef = useRef(null);
  const videoRef = useRef(null);
  const musicRef = useRef(null);

  const addFiles = event => {
    const input = event.currentTarget;
    const selected = Array.from(input.files || []).slice(0, Math.max(0, 10 - files.length));
    input.value = "";
    if (!selected.length) return;

    const additions = selected.map((file, index) => {
      const kind = detectKind(file);
      let preview = null;
      if (["image", "video", "audio"].includes(kind)) {
        try { preview = URL.createObjectURL(file); } catch {}
      }
      return {
        id: `${file.name || "attachment"}-${file.size || 0}-${file.lastModified || 0}-${Date.now()}-${index}`,
        file,
        kind,
        preview
      };
    });

    try {
      onChange([...files, ...additions].slice(0, 10));
      setPickerError("");
      setOpen(false);
    } catch (error) {
      additions.forEach(item => { if (item.preview) URL.revokeObjectURL(item.preview); });
      console.error("NYX could not stage the selected attachment:", error);
      setPickerError("NYX couldn't prepare that file. Please try again.");
    }
  };

  const remove = id => {
    const item = files.find(file => file.id === id);
    if (item?.preview) URL.revokeObjectURL(item.preview);
    onChange(files.filter(file => file.id !== id));
  };

  const sizeLabel = bytes => {
    const size = Number(bytes) || 0;
    return size < 1024 * 1024
      ? `${Math.max(1, Math.round(size / 1024))} KB`
      : `${(size / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="nyx-attachment-picker">
      <input ref={photoRef} hidden type="file" accept="image/*" multiple onChange={addFiles} />
      <input ref={videoRef} hidden type="file" accept="video/*" multiple onChange={addFiles} />
      <input ref={musicRef} hidden type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac,.opus" multiple onChange={addFiles} />
      <button type="button" className="nyx-attachment-plus" disabled={disabled || files.length >= 10}
        onClick={() => { setPickerError(""); setOpen(value => !value); }} aria-label="Add attachment" title="Attach photos, videos or files">
        <Plus size={20} />
      </button>
      {open && <div className="nyx-attachment-menu">
        <button type="button" onClick={() => photoRef.current?.click()}><ImageIcon size={17} /> Photos</button>
        <button type="button" onClick={() => videoRef.current?.click()}><Video size={17} /> Videos</button>
        <button type="button" onClick={() => musicRef.current?.click()}><Music2 size={17} /> Music</button>
        {actions.length > 0 && <div className="nyx-attachment-menu-divider" />}
        {actions.map((action, index) => action.accept ? (
          <label className="nyx-attachment-menu-action" key={action.label || index}>
            <span>{action.label}</span>
            <input hidden type="file" accept={action.accept} multiple={action.multiple !== false} onChange={event => { action.onChange?.(event); setOpen(false); }} />
          </label>
        ) : (
          <button type="button" key={action.label || index} onClick={() => { action.onClick?.(); setOpen(false); }}>{action.label}</button>
        ))}
      </div>}
      {pickerError && <div role="alert" className="nyx-attachment-error">{pickerError}</div>}
      {files.length > 0 && <div className="nyx-attachment-staging" aria-label="Attachments ready to send">
        {files.map(item => {
          const file = item.file || {};
          const mimeType = typeof file.type === "string" ? file.type : "";
          const kind = item.kind || detectKind(file);
          const image = kind === "image";
          const video = kind === "video";
          const audio = kind === "audio";
          const thumbStyle = { display: "block", width: 64, height: 56, flex: "0 0 64px", objectFit: "cover", borderRadius: 7, background: "#09060d" };
          return <div className="nyx-attachment-preview" key={item.id}>
            {image && item.preview ? <img className="nyx-attachment-thumb" style={thumbStyle} src={item.preview} alt={file.name || "Selected photo"} /> :
              video && item.preview ? <video className="nyx-attachment-thumb" style={thumbStyle} src={item.preview} controls playsInline preload="metadata" /> :
              <div className="nyx-attachment-file-icon">
                {audio ? <Music2 size={20} /> : image ? <ImageIcon size={20} /> : video ? <Video size={20} /> : <Paperclip size={20} />}
              </div>}
            <div className="nyx-attachment-file-info">
              <strong>{file.name || "Selected attachment"}</strong>
              <small>{audio ? "Audio" : image ? "Photo" : video ? "Video" : (mimeType || "File")} · {sizeLabel(file.size)}</small>
            </div>
            <button type="button" onClick={() => remove(item.id)} aria-label={`Remove ${file.name || "attachment"}`}><X size={15} /></button>
          </div>;
        })}
      </div>}
    </div>
  );
}
