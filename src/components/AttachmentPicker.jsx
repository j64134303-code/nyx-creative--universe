import React, { useEffect, useRef, useState } from "react";
import { Plus, Image as ImageIcon, Video, FileText, X, Music2, Paperclip } from "lucide-react";

/**
 * Shared NYX attachment picker. Keeps the original File objects so the caller
 * can upload them when the message is sent; object URLs are only for previews.
 */
export default function AttachmentPicker({ files = [], onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const photoRef = useRef(null);
  const videoRef = useRef(null);
  const fileRef = useRef(null);
  const objectUrls = useRef(new Set());

  useEffect(() => () => {
    objectUrls.current.forEach(url => URL.revokeObjectURL(url));
    objectUrls.current.clear();
  }, []);

  const addFiles = event => {
    const selected = Array.from(event.target.files || []).slice(0, Math.max(0, 10 - files.length));
    event.target.value = "";
    if (!selected.length) return;
    const additions = selected.map(file => ({
      id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
      file,
      preview: URL.createObjectURL(file)
    }));
    additions.forEach(item => objectUrls.current.add(item.preview));
    onChange([...files, ...additions].slice(0, 10));
    setOpen(false);
  };

  const remove = id => {
    const item = files.find(file => file.id === id);
    if (item?.preview) { URL.revokeObjectURL(item.preview); objectUrls.current.delete(item.preview); }
    onChange(files.filter(file => file.id !== id));
  };

  const sizeLabel = bytes => bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="nyx-attachment-picker">
      <input ref={photoRef} hidden type="file" accept="image/*" multiple onChange={addFiles} />
      <input ref={videoRef} hidden type="file" accept="video/*" multiple onChange={addFiles} />
      <input ref={fileRef} hidden type="file" multiple onChange={addFiles} />
      <button type="button" className="nyx-attachment-plus" disabled={disabled || files.length >= 10}
        onClick={() => setOpen(value => !value)} aria-label="Add attachment" title="Attach photos, videos or files">
        <Plus size={20} />
      </button>
      {open && <div className="nyx-attachment-menu">
        <button type="button" onClick={() => photoRef.current?.click()}><ImageIcon size={17} /> Photos</button>
        <button type="button" onClick={() => videoRef.current?.click()}><Video size={17} /> Videos</button>
        <button type="button" onClick={() => fileRef.current?.click()}><FileText size={17} /> Files</button>
      </div>}
      {files.length > 0 && <div className="nyx-attachment-staging" aria-label="Attachments ready to send">
        {files.map(item => {
          const file = item.file;
          const image = file.type.startsWith("image/");
          const video = file.type.startsWith("video/");
          const audio = file.type.startsWith("audio/");
          return <div className="nyx-attachment-preview" key={item.id}>
            {image ? <img src={item.preview} alt={file.name} /> :
              video ? <video src={item.preview} muted playsInline preload="metadata" /> :
              <div className="nyx-attachment-file-icon">{audio ? <Music2 size={20} /> : <Paperclip size={20} />}</div>}
            <div className="nyx-attachment-file-info">
              <strong>{file.name}</strong>
              <small>{audio ? "Audio" : image ? "Photo" : video ? "Video" : (file.type || "File")} · {sizeLabel(file.size)}</small>
              {audio && <audio controls src={item.preview} />}
            </div>
            <button type="button" onClick={() => remove(item.id)} aria-label={`Remove ${file.name}`}><X size={15} /></button>
          </div>;
        })}
      </div>}
    </div>
  );
}
