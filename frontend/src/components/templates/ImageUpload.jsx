import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ImagePlus, Loader2, Trash2, Upload } from "lucide-react";
import { Button, ErrorNotice } from "../../ui";

/** Upload / preview of the ORIGINAL floor-plan image (kept untouched; detection works on a copy). */
export default function ImageUpload({ image, onPickFile, onRemoveImage, existingUrl }) {
  const replaceInput = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const shownUrl = image.previewUrl || existingUrl;
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [shownUrl]);

  function pick(file) {
    if (file) onPickFile(file);
  }

  if (shownUrl && !broken) {
    return (
      <div className="fp-upload">
        <img src={shownUrl} alt="Uploaded floor plan" className="fp-upload__image" onError={() => setBroken(true)} />
        <div>
          <div className="fp-upload__status" role="status">
            {image.status === "uploading" && (
              <>
                <Loader2 size={14} className="spin" aria-hidden="true" /> Uploading… {image.progress}%
              </>
            )}
            {image.status === "ready" && (
              <>
                <CheckCircle2 size={14} aria-hidden="true" /> Image uploaded
              </>
            )}
            {image.status === "error" && (
              <>
                <AlertTriangle size={14} aria-hidden="true" /> {image.error}
              </>
            )}
            {image.status === "idle" && existingUrl && <>Current image</>}
          </div>
          {image.status === "uploading" && (
            <div className="progress" role="progressbar" aria-valuenow={image.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
              <div className="progress__bar" style={{ width: `${image.progress}%` }} />
            </div>
          )}
          <div className="fp-actions fp-actions--left">
            <Button size="sm" onClick={() => replaceInput.current.click()}>
              <ImagePlus size={14} aria-hidden="true" /> Replace image
            </Button>
            <Button size="sm" onClick={onRemoveImage}>
              <Trash2 size={14} aria-hidden="true" /> Remove
            </Button>
            {image.status === "error" && image.file && (
              <Button size="sm" variant="primary" onClick={() => onPickFile(image.file)}>
                Retry upload
              </Button>
            )}
          </div>
          <input ref={replaceInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pick(e.target.files[0])} />
        </div>
      </div>
    );
  }

  return (
    <div>
      <label
        className="dropzone"
        data-active={dragOver}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          pick(e.dataTransfer.files[0]);
        }}
      >
        <Upload size={22} aria-hidden="true" />
        <strong>{broken ? "The image could not be loaded. Choose it again" : "Drop a floor-plan image here, or click to choose"}</strong>
        <span className="muted">PNG, JPEG or WebP, up to 8 MB. The original is kept as it is.</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pick(e.target.files[0])} />
      </label>
      {image.status === "error" && <ErrorNotice>{image.error}</ErrorNotice>}
    </div>
  );
}
