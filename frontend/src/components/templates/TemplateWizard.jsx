import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Check, ImageOff, Loader2, PencilRuler, ScanSearch, Square } from "lucide-react";
import ImageUpload from "./ImageUpload.jsx";
import ImageCanvas from "../floorplan/ImageCanvas.jsx";
import PlanPreview from "../floorplan/PlanPreview.jsx";
import ReviewWorkspace from "../floorplan/ReviewWorkspace.jsx";
import * as templateService from "../../services/templateService";
import { errorMessage } from "../../services/api";
import { extractFloorPlan } from "../../planner/extraction";
import { estimateScale, outlineIssues, scaleFromDimension, toMeterGeometry, toPixelGeometry, wallIssues } from "../../planner/floorplan";
import { bbox, polygonArea } from "../../planner/geometry";
import { geometrySignature, isLabelled, refreshRooms, roomIssues, roomTypeLabel, roomsToMeters, roomsToPixels } from "../../planner/rooms";
import { compareSaved } from "../../planner/templateVerify";
import { loadImage, normalizeImage, validateImageFile } from "../../utils/images";
import { Badge, Button, ConfirmDialog, Dialog, ErrorNotice, Field, Input, Textarea } from "../../ui";

const UnitPreview3D = lazy(() => import("../../three/UnitPreview3D.jsx"));

const STEPS = [
  { id: "details", label: "Details", next: "Next: Floor plan" },
  { id: "image", label: "Upload image", next: "Next: Detect footprint" },
  { id: "footprint", label: "Detect / trace", next: "Next: Review geometry" },
  { id: "review", label: "Review & rooms", next: "Next: Confirm" },
  { id: "confirm", label: "Confirm & save", next: "Save template" },
];

const CATEGORY_SUGGESTIONS = ["2 BHK", "3 BHK", "4 BHK"];
const EMPTY = { name: "", type: "2 BHK", description: "", bedrooms: 2, bathrooms: 2, width: 9, length: 9, floorHeight: 3, maxFloors: 20, color: "#8fa8e8" };
const BLANK = { width: 1000, height: 750 };

const fromTemplate = (t) => ({
  name: t.name, type: t.type, description: t.description || "", bedrooms: t.bedrooms, bathrooms: t.bathrooms,
  width: t.width, length: t.length, floorHeight: t.floorHeight, maxFloors: t.maxFloors, color: t.color || EMPTY.color,
});

/** Fetches the picture into a blob URL (so its pixels can be read) and builds the normalised working copy. */
async function prepareWorkImage(url) {
  let blobUrl = url;
  if (!url.startsWith("blob:") && !url.startsWith("data:")) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("The image could not be loaded from the server.");
    blobUrl = URL.createObjectURL(await response.blob());
  }
  const image = await loadImage(blobUrl);
  return { ...normalizeImage(image), url: blobUrl };
}

/**
 * "New template" / "Edit template": a blocking, five-step modal.
 *   1 Details -> 2 Upload image -> 3 Detect / trace footprint -> 4 Review geometry & label rooms -> 5 Confirm and save
 * Everything typed is kept when moving Back / Next. Nothing is saved before step 5. The footer is always visible.
 * There is no separate "set the scale" page: dimensions are estimated from the picture and the user confirms the real
 * width or length inline while reviewing (the UI always says whether the size is Estimated or Confirmed).
 */
export default function TemplateWizard({ template, categories = [], onSaved, onClose }) {
  const editing = Boolean(template);
  const hasGeometry = Boolean(template?.geometry);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(editing ? fromTemplate(template) : EMPTY);
  const [errors, setErrors] = useState({});
  const [stepError, setStepError] = useState("");
  const [image, setImage] = useState({ status: "idle", progress: 0, file: null, previewUrl: null, key: template?.imageKey || null, error: "", removed: false });
  const [work, setWork] = useState(null);
  const [method, setMethod] = useState(editing ? (hasGeometry ? "existing" : "rectangle") : null); // detect | manual | existing | rectangle
  const [draft, setDraft] = useState(null); // { outline, walls, rooms } in image pixels
  const [seed, setSeed] = useState(null); // what the review workspace starts from
  const [seedKey, setSeedKey] = useState(0);
  const [scale, setScale] = useState(null); // metres per pixel
  const [originPx, setOriginPx] = useState([0, 0]);
  const [dimsStatus, setDimsStatus] = useState("ESTIMATED");
  const [detection, setDetection] = useState(null);
  const [redetect, setRedetect] = useState(false); // asking before a new detection replaces the user's geometry
  const [imageNote, setImageNote] = useState("");
  const [processing, setProcessing] = useState(false);
  const [touched, setTouched] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const previewRef = useRef(null);
  const uploadToken = useRef(0);
  const draftRef = useRef(null);
  draftRef.current = draft;
  // what the last automatic detection produced: anything different from it is the user's own work
  const detectedSig = useRef(null);
  // the review workspace's undo history, kept here so it survives Back / Next
  const historyRef = useRef(null);
  const methodRef = useRef(method);
  methodRef.current = method;

  useEffect(() => () => previewRef.current && URL.revokeObjectURL(previewRef.current), []);

  const sourceUrl = image.removed ? null : image.previewUrl || templateService.templateImageUrl(template);
  const set = (field) => (e) => {
    setTouched(true);
    setForm((f) => ({ ...f, [field]: e.target.value }));
  };

  // a different picture invalidates everything derived from the old one (but never the typed details)
  useEffect(() => {
    setWork(null);
  }, [sourceUrl]);

  // ---- derived -----------------------------------------------------------------------------------------------
  const meters = useMemo(() => (draft && draft.outline.length >= 3 && scale ? toMeterGeometry(draft, scale) : null), [draft, scale]);
  const issues = useMemo(() => (meters ? outlineIssues(meters.outline) : []), [meters]);
  const rectangle = method === "rectangle";
  // the geometry exactly as it will be saved (metres) and everything that is wrong with it
  const confirmed = useMemo(
    () => (!(method === "rectangle") && meters && draft ? { outline: meters.outline, walls: meters.walls, rooms: roomsToMeters(draft.rooms, scale, meters.originPx) } : null),
    [method, meters, draft, scale]
  );
  const roomProblems = useMemo(() => (confirmed ? roomIssues(confirmed.rooms, confirmed.outline, 1) : []), [confirmed]);
  const openEnds = useMemo(
    () =>
      confirmed
        ? wallIssues(confirmed.walls, confirmed.outline, 0.12)
            .filter((i) => i.code === "OPEN_END")
            .map((i) => {
              const w = confirmed.walls[i.index];
              return i.end ? [w[2], w[3]] : [w[0], w[1]];
            })
        : [],
    [confirmed]
  );
  const rectSize = { width: Number(form.width), length: Number(form.length) };
  const size = rectangle
    ? { width: rectSize.width, length: rectSize.length, area: Math.round(rectSize.width * rectSize.length * 10) / 10 }
    : meters
      ? { width: bbox(meters.outline).w, length: bbox(meters.outline).l, area: polygonArea(meters.outline) }
      : null;

  const options = [...new Set([...CATEGORY_SUGGESTIONS, ...categories])];

  /** True when the geometry in the draft contains work that a new detection would throw away. */
  function hasUserGeometry() {
    const d = draftRef.current;
    if (!d || d.outline.length < 3) return false;
    if (methodRef.current === "detect") return geometrySignature(d) !== detectedSig.current || d.rooms.some((r) => r.name || r.type);
    return true; // traced by hand, or the saved footprint of a template being edited
  }

  // ---- image -------------------------------------------------------------------------------------------------
  async function pickFile(file) {
    const problem = validateImageFile(file);
    if (problem) return setImage((i) => ({ ...i, status: "error", error: problem }));
    setTouched(true);
    const token = ++uploadToken.current;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const previewUrl = URL.createObjectURL(file);
    previewRef.current = previewUrl;
    setImage({ status: "uploading", progress: 0, file, previewUrl, key: null, error: "", removed: false });
    newPicture();
    try {
      const uploaded = await templateService.uploadFloorPlan(file, (progress) => token === uploadToken.current && setImage((i) => ({ ...i, progress })));
      if (token === uploadToken.current) setImage((i) => ({ ...i, status: "ready", progress: 100, key: uploaded.key }));
    } catch (err) {
      if (token === uploadToken.current) setImage((i) => ({ ...i, status: "error", error: errorMessage(err, "The upload failed") }));
    }
  }

  // A different picture: if the user already has their own geometry it is KEPT (never silently replaced); otherwise the
  // old detection is dropped and "Detect footprint from image" becomes the selected mode again.
  function newPicture() {
    if (hasUserGeometry()) {
      setImageNote("You uploaded a new picture. Your current outline, walls and rooms were kept. Use 'Detect footprint from image' in the next step to detect again; you will be asked before anything is replaced.");
      return;
    }
    setImageNote("");
    setDraft(null);
    setDetection(null);
    setMethod(null);
    historyRef.current = null;
    detectedSig.current = null;
  }

  function removeImage() {
    setTouched(true);
    uploadToken.current++;
    setImage({ status: "idle", progress: 0, file: null, previewUrl: null, key: null, error: "", removed: true });
  }

  // ---- footprint (step 3) ---------------------------------------------------------------------------------------
  async function ensureWork() {
    if (work) return work;
    if (!sourceUrl) {
      const blank = { ...BLANK, imageData: null, url: null };
      setWork(blank);
      return blank;
    }
    const prepared = await prepareWorkImage(sourceUrl);
    setWork(prepared);
    return prepared;
  }

  function adopt(nextDraft, nextMethod, nextDetection, status = "ESTIMATED", nextScale = null) {
    setTouched(true);
    historyRef.current = null; // a new starting point: the old undo history no longer applies
    detectedSig.current = nextMethod === "detect" ? geometrySignature(nextDraft) : null;
    setDraft(nextDraft);
    setMethod(nextMethod);
    setDetection(nextDetection);
    setDimsStatus(status);
    setScale(nextScale ?? (nextDraft.outline.length >= 3 ? estimateScale(nextDraft.outline) : 0.02));
    setOriginPx([0, 0]);
    setStepError("");
  }

  // Detection is an initial draft. It never replaces the user's own geometry without asking.
  function requestDetect() {
    if (hasUserGeometry()) setRedetect(true);
    else runDetect();
  }

  async function runDetect() {
    setRedetect(false);
    setImageNote("");
    setStepError("");
    setProcessing(true);
    try {
      const prepared = await ensureWork();
      if (!prepared.imageData) throw new Error("Upload a floor-plan image first (step 2) to detect its footprint.");
      await new Promise((resolve) => setTimeout(resolve, 40)); // let the progress bar paint before the heavy work
      const result = extractFloorPlan(prepared.imageData);
      // detection is a DRAFT: keep whatever was found, and always allow correcting it or tracing by hand
      adopt({ outline: result.outline, walls: result.walls, rooms: [], roomsSig: null }, "detect", result);
    } catch (err) {
      setStepError(err.message || "The image could not be processed. You can still trace the footprint by hand.");
    } finally {
      setProcessing(false);
    }
  }

  async function startManual() {
    setStepError("");
    // "Trace / edit manually" keeps whatever is already drawn (a detection or the saved footprint): it only switches
    // to editing. A blank grid is the start only when there is no outline yet.
    const d = draftRef.current;
    if (d && d.outline.length >= 3) {
      setTouched(true);
      setMethod("manual");
      return;
    }
    setProcessing(true);
    try {
      await ensureWork();
      adopt({ outline: [], walls: [], rooms: [], roomsSig: null }, "manual", { ok: false, manual: true, rating: "manual", warnings: [] });
    } catch (err) {
      setStepError(err.message || "The image could not be opened. You can trace on a blank grid instead.");
      setWork({ ...BLANK, imageData: null, url: null });
      adopt({ outline: [], walls: [], rooms: [], roomsSig: null }, "manual", { ok: false, manual: true, rating: "manual", warnings: [] });
    } finally {
      setProcessing(false);
    }
  }

  async function loadExisting() {
    setStepError("");
    setProcessing(true);
    try {
      const g = template.geometry;
      const prepared = await ensureWork().catch(() => null);
      const s = g.scaleMetersPerPixel || 1 / 60;
      const origin = g.calibration?.originPx || [40, 40];
      const px = toPixelGeometry(g, s, origin);
      const rooms = roomsToPixels(g.rooms, s, origin);
      const box = bbox(px.outline);
      // no usable picture (e.g. a built-in template): edit on a blank grid big enough for the drawing
      if (!prepared) setWork({ width: Math.max(BLANK.width, Math.ceil(box.x2 + 60)), height: Math.max(BLANK.height, Math.ceil(box.y2 + 60)), imageData: null, url: null });
      historyRef.current = null;
      detectedSig.current = null;
      setDraft({ ...px, rooms, roomsSig: geometrySignature(px) });
      setMethod("existing");
      setDetection(null);
      setScale(s);
      setOriginPx(origin);
      setDimsStatus(g.dimensionsStatus === "ESTIMATED" ? "ESTIMATED" : "CONFIRMED");
    } finally {
      setProcessing(false);
    }
  }

  // editing a template that already has a footprint: start from it (no need to process the image again)
  useEffect(() => {
    if (editing && hasGeometry) loadExisting();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onDimensionsChange(axis, value) {
    const d = draftRef.current;
    if (!d || d.outline.length < 3) return;
    const next = scaleFromDimension(d.outline, axis, value);
    if (next) {
      setTouched(true);
      setScale(next);
      setDimsStatus("CONFIRMED");
    }
  }

  // ---- navigation -------------------------------------------------------------------------------------------------
  function validateDetails() {
    const next = {};
    if (!form.name.trim()) next.name = "Give the template a name.";
    if (!form.type.trim()) next.type = "Choose or type a category.";
    const num = (field, min, max, label) => {
      const value = Number(form[field]);
      if (!Number.isFinite(value) || value < min || value > max) next[field] = `${label} must be between ${min} and ${max}.`;
    };
    num("bedrooms", 0, 20, "Bedrooms");
    num("bathrooms", 0, 20, "Bathrooms");
    num("floorHeight", 2, 10, "Floor height");
    num("maxFloors", 1, 200, "Max floors");
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function enterReview() {
    // the review workspace starts from the current draft; rooms are detected once if there are walls but no rooms yet
    const d = draftRef.current;
    const next = { ...d, ...roomsFor(d) };
    setSeed(next);
    setSeedKey((k) => k + 1);
    setDraft(next);
  }

  // Rooms always describe the CURRENT walls: rebuilt when they are missing or stale (names and types carry over).
  // Rooms drawn by hand belong to the user and are left alone.
  function roomsFor(d) {
    const sig = geometrySignature(d);
    if (d.rooms.some((r) => r.manual) || (!d.walls.length && !d.rooms.length) || d.roomsSig === sig) return { rooms: d.rooms, roomsSig: d.roomsSig ?? null };
    return { rooms: refreshRooms(d, d.rooms), roomsSig: sig };
  }

  function goNext() {
    setStepError("");
    if (step === 0) {
      if (!validateDetails()) return;
    } else if (step === 1) {
      if (image.status === "uploading") return setStepError("Wait for the image upload to finish.");
      if (image.status === "error" && image.file) return setStepError("The image upload failed. Retry it or remove the image.");
    } else if (step === 2) {
      if (!method) return setStepError("Choose how to get the footprint: detect it, trace it by hand, or use a simple rectangle.");
      if (rectangle) {
        if (!(rectSize.width >= 2 && rectSize.width <= 200 && rectSize.length >= 2 && rectSize.length <= 200)) return setStepError("Enter the width and length (2 to 200 m) of the rectangle.");
        return setStep(4); // a rectangle has nothing to review
      }
      if (!draft || draft.outline.length < 3) return setStepError("There is no outline yet. Detect it from the image, or trace it by hand.");
      enterReview();
      // the picture behind the editor may have been dropped (a new upload): load it again, or fall back to a blank grid
      if (!work) ensureWork().catch(() => setWork({ ...BLANK, imageData: null, url: null }));
    } else if (step === 3) {
      if (issues.length) return setStepError("Fix the problems listed on the right before continuing (the buttons next to each one do it for you).");
      // the rooms may still be waiting for their refresh after the last edit: make them current before confirming
      const d = draftRef.current;
      const fresh = roomsFor(d);
      if (fresh.rooms !== d.rooms) setDraft({ ...d, ...fresh });
    }
    if (step === 1 && !draftRef.current && sourceUrl && method !== "rectangle" && (!editing || image.file)) {
      // a picture was uploaded and nothing exists yet: "Detect footprint from image" is the selected mode and runs now
      // (editing a template that was saved without a footprint keeps its own choice unless a new picture was uploaded)
      setMethod("detect");
      setStep(2);
      runDetect();
      return;
    }
    setStep(step + 1);
  }

  function goBack() {
    setStepError("");
    if (step === 4 && rectangle) return setStep(2);
    setStep(Math.max(0, step - 1));
  }

  function requestClose() {
    if (touched && !saving) setDiscarding(true);
    else onClose();
  }

  // ---- save ----------------------------------------------------------------------------------------------------------
  async function save() {
    setSaveError("");
    setSaving(true);
    try {
      let geometry = null;
      let width = rectSize.width;
      let length = rectSize.length;
      if (!rectangle) {
        const d = draftRef.current;
        const m = toMeterGeometry(d, scale);
        const box = bbox(m.outline);
        width = box.w;
        length = box.l;
        geometry = {
          outline: m.outline,
          walls: m.walls,
          rooms: roomsToMeters(d.rooms, scale, m.originPx),
          scaleMetersPerPixel: scale,
          imageWidthPx: work?.width ?? null,
          imageHeightPx: work?.height ?? null,
          calibration: { p1: null, p2: null, realLength: Math.round(box.w * 100) / 100, originPx: m.originPx },
          extractionStatus: method === "detect" && detection?.ok ? "AUTO_CONFIRMED" : method === "existing" ? template.geometry.extractionStatus || "MANUAL" : "MANUAL",
          dimensionsStatus: dimsStatus,
          confidence: detection?.confidence ?? null,
        };
      }
      const body = {
        name: form.name.trim(), type: form.type.trim(), description: form.description.trim(),
        bedrooms: Number(form.bedrooms), bathrooms: Number(form.bathrooms),
        width: Math.min(200, Math.max(2, width)), length: Math.min(200, Math.max(2, length)),
        floorHeight: Number(form.floorHeight), maxFloors: Number(form.maxFloors), color: form.color,
        imageKey: image.key || null,
        floorPlanImage: !image.key && !image.removed ? template?.floorPlanImage || null : null,
        geometry,
      };
      if (editing && !image.file && !image.removed) body.imageKey = template.imageKey || null;
      const saved = editing ? await templateService.updateTemplate(template.id, body) : await templateService.createTemplate(body);
      // reopen what was stored and compare it with the confirmed preview: a mismatch is reported, never hidden
      let check = { verified: true, mismatches: [] };
      if (geometry) {
        try {
          const stored = await templateService.getTemplate(saved.id);
          check = compareSaved(geometry, stored.geometry);
        } catch {
          check = { verified: false, mismatches: ["The saved template could not be reopened to double-check it."] };
        }
      }
      onSaved(saved, check);
    } catch (err) {
      setSaveError(errorMessage(err, "Could not save the template"));
      setSaving(false);
    }
  }

  // ---- render ------------------------------------------------------------------------------------------------------
  const current = STEPS[step];
  const nextLabel = current.next;
  const reviewStep = step === 3;

  const header = (
    <ol className="wz-steps" aria-label="Template steps" data-testid="wizard-steps">
      {STEPS.map((s, i) => {
        const skipped = rectangle && i === 3;
        const done = i < step && !skipped;
        return (
          <li key={s.id} aria-current={i === step ? "step" : undefined} data-state={i === step ? "current" : done ? "done" : "todo"} className={skipped ? "wz-steps__skipped" : ""}>
            <button type="button" className="wz-steps__btn" disabled={!done} onClick={() => setStep(i)} aria-label={`${i + 1}. ${s.label}${done ? " (completed, go back)" : ""}`}>
              <span className="wz-steps__num" aria-hidden="true">{done ? <Check size={12} /> : i + 1}</span>
              {s.label}
            </button>
          </li>
        );
      })}
    </ol>
  );

  return (
    <>
      <Dialog
        size="wizard"
        title={editing ? "Edit template" : "New template"}
        description={`Step ${step + 1} of ${STEPS.length}: ${current.label}`}
        onClose={requestClose}
        closeOnOverlay={false}
        header={header}
        footer={
        <div className="wz-footer" data-testid="wizard-footer">
          <Button onClick={requestClose}>Cancel</Button>
          <div className="wz-footer__right">
            {step > 0 && (
              <Button onClick={goBack} data-testid="wizard-back" disabled={saving}>
                Back
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button variant="primary" onClick={goNext} data-testid="wizard-next" disabled={processing}>
                {nextLabel}
              </Button>
            ) : (
              <Button variant="primary" onClick={save} loading={saving} data-testid="wizard-save" disabled={(issues.length > 0 || roomProblems.length > 0) && !rectangle}>
                {editing ? "Save changes" : "Save template"}
              </Button>
            )}
          </div>
        </div>
        }
      >
        <div className="wz-body" data-step={current.id}>
          <ErrorNotice>{stepError}</ErrorNotice>

          {step === 0 && (
            <div className="wz-details">
              <div className="form-row">
                <Field label="Name" error={errors.name}>
                  {(a11y) => <Input {...a11y} value={form.name} onChange={set("name")} placeholder="e.g. 2 BHK Corner" maxLength={120} data-autofocus />}
                </Field>
                <Field label="Category" error={errors.type} hint="Used by the library filters">
                  {(a11y) => (
                    <>
                      <Input {...a11y} list="template-categories" value={form.type} onChange={set("type")} maxLength={40} />
                      <datalist id="template-categories">
                        {options.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </>
                  )}
                </Field>
              </div>
              <div className="form-row">
                <Field label="Bedrooms" error={errors.bedrooms}>
                  {(a11y) => <Input {...a11y} type="number" min="0" max="20" value={form.bedrooms} onChange={set("bedrooms")} />}
                </Field>
                <Field label="Bathrooms" error={errors.bathrooms}>
                  {(a11y) => <Input {...a11y} type="number" min="0" max="20" value={form.bathrooms} onChange={set("bathrooms")} />}
                </Field>
              </div>
              <div className="form-row">
                <Field label="Floor height (m)" error={errors.floorHeight}>
                  {(a11y) => <Input {...a11y} type="number" min="2" max="10" step="0.1" value={form.floorHeight} onChange={set("floorHeight")} />}
                </Field>
                <Field label="Max floors" error={errors.maxFloors}>
                  {(a11y) => <Input {...a11y} type="number" min="1" max="200" value={form.maxFloors} onChange={set("maxFloors")} />}
                </Field>
              </div>
              <div className="form-row">
                <Field label="Colour">
                  {(a11y) => <Input {...a11y} type="color" value={form.color} onChange={set("color")} style={{ padding: 2 }} />}
                </Field>
                <div />
              </div>
              <Field label="Description (optional)">
                {(a11y) => <Textarea {...a11y} rows={2} maxLength={1000} value={form.description} onChange={set("description")} />}
              </Field>
              <p className="muted">Size and area come from the floor plan in the next steps, so you do not have to type them here.</p>
            </div>
          )}

          {step === 1 && (
            <div className="wz-image">
              <ImageUpload image={image} onPickFile={pickFile} onRemoveImage={removeImage} existingUrl={image.removed ? null : templateService.templateImageUrl(template)} />
              <div className="notice" style={{ marginTop: 16 }}>
                Use a clear top-down plan: dark lines on a light background work best. The original image is kept exactly as you uploaded it; detection works on a
                copy. You can also skip the image and trace on a blank grid, or use a simple rectangle.
              </div>
            </div>
          )}

          {step === 2 && (
            <FootprintStep
              hasImage={Boolean(sourceUrl)}
              imageNote={imageNote}
              processing={processing}
              method={method}
              existing={hasGeometry}
              detection={detection}
              draft={draft}
              work={work}
              onDetect={requestDetect}
              onManual={startManual}
              onExisting={loadExisting}
              onRectangle={() => {
                setTouched(true);
                setMethod("rectangle");
                setStepError("");
              }}
              form={form}
              set={set}
              errors={errors}
            />
          )}

          {reviewStep && !(seed && work && scale) && (
            <div className="wz-progress" role="status">
              <Loader2 size={16} className="spin" aria-hidden="true" /> Preparing the picture…
            </div>
          )}

          {reviewStep && seed && work && scale && (
            <ReviewWorkspace
              key={seedKey}
              work={work}
              imageUrl={work.url}
              initialDraft={seed}
              scale={scale}
              dimensionsStatus={dimsStatus}
              onDimensionsChange={onDimensionsChange}
              historyRef={historyRef}
              onDraftChange={(d) => {
                if (geometrySignature(d) !== geometrySignature(draftRef.current || d) || d.rooms !== draftRef.current?.rooms) setTouched(true);
                setDraft(d);
              }}
              notice={
                detection && !detection.manual && (
                  <div className={`notice rw__notice ${detection.rating === "good" ? "" : "notice--warn"}`} role="status">
                    <strong>Detected geometry is a draft.</strong> It may need correction: check every corner and wall.
                    {detection.warnings.length > 0 && <span> {detection.warnings.join(" ")}</span>}
                  </div>
                )
              }
            />
          )}

          {step === 4 && (
            <ConfirmStep
              geometry={confirmed}
              roomProblems={roomProblems}
              openEnds={openEnds}
              form={form}
              rectangle={rectangle}
              size={size}
              dimsStatus={dimsStatus}
              meters={meters}
              draft={draft}
              scale={scale}
              image={image}
              hasImage={Boolean(sourceUrl)}
              issues={issues}
              saveError={saveError}
              onFix={() => setStep(3)}
            />
          )}
        </div>

      </Dialog>
      {redetect && (
        <ConfirmDialog
          danger
          title="Detect again?"
          message="You have changed the detected geometry (or traced it yourself). Detecting again replaces your outline, walls and rooms with a fresh draft from the picture. Keep your version, or replace it?"
          confirmLabel="Replace with new detection"
          cancelLabel="Keep my version"
          onConfirm={runDetect}
          onCancel={() => setRedetect(false)}
        />
      )}
      {discarding && (
        <ConfirmDialog
          danger
          title="Discard this template?"
          message="You have entered information that has not been saved. If you close now it will be lost."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={onClose}
          onCancel={() => setDiscarding(false)}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------
// Step 3: detect or trace. The three actions live in a visible toolbar at the TOP of the step (never under a scroll).

function FootprintStep({ hasImage, imageNote, processing, method, existing, detection, draft, work, onDetect, onManual, onExisting, onRectangle, form, set, errors }) {
  const hasOutline = draft && draft.outline.length >= 3;
  return (
    <div className="wz-footprint">
      <div className="wz-toolbar" role="toolbar" aria-label="Footprint actions">
        {existing && (
          <Button onClick={onExisting} aria-pressed={method === "existing"} disabled={processing}>
            <PencilRuler size={16} aria-hidden="true" /> Use current footprint
          </Button>
        )}
        <Button variant={method === "detect" ? "secondary" : "primary"} onClick={onDetect} disabled={processing || !hasImage} aria-pressed={method === "detect"} data-testid="detect-footprint" title={hasImage ? undefined : "Upload an image in step 2 to enable detection"}>
          <ScanSearch size={16} aria-hidden="true" /> Detect footprint from image
        </Button>
        <Button onClick={onManual} disabled={processing} aria-pressed={method === "manual"} data-testid="trace-manually">
          <PencilRuler size={16} aria-hidden="true" /> Trace / edit manually
        </Button>
        <Button onClick={onRectangle} disabled={processing} aria-pressed={method === "rectangle"} data-testid="use-rectangle">
          <Square size={16} aria-hidden="true" /> Use a simple rectangle
        </Button>
      </div>

      {imageNote && <div className="notice" role="status">{imageNote}</div>}

      {processing && (
        <div className="wz-progress" role="status" aria-live="polite">
          <Loader2 size={16} className="spin" aria-hidden="true" /> Analysing the image…
          <div className="progress progress--indeterminate" aria-hidden="true"><div className="progress__bar" /></div>
        </div>
      )}

      {!processing && !method && (
        <div className="empty-state">
          <ImageOff size={28} aria-hidden="true" />
          <div className="empty-state__title">Choose how to get the footprint</div>
          <div>Detection gives a draft you correct in the next step. Automatic detection is never perfect.</div>
        </div>
      )}

      {method === "rectangle" && (
        <div className="wz-rect">
          <p className="muted">A rectangle has no inner walls or rooms. Enter its real size.</p>
          <div className="form-row">
            <Field label="Width (m)" error={errors.width}>
              {(a11y) => <Input {...a11y} type="number" min="2" max="200" step="0.1" value={form.width} onChange={set("width")} data-testid="rect-width" />}
            </Field>
            <Field label="Length (m)" error={errors.length}>
              {(a11y) => <Input {...a11y} type="number" min="2" max="200" step="0.1" value={form.length} onChange={set("length")} data-testid="rect-length" />}
            </Field>
          </div>
        </div>
      )}

      {method && method !== "rectangle" && work && (
        <div className="wz-preview">
          <div className="wz-preview__canvas">
            <ImageCanvas work={work} imageUrl={work.url}>
              {() => (
                <g pointerEvents="none">
                  {hasOutline && <polygon points={draft.outline.map((p) => p.join(",")).join(" ")} fill="rgba(37,99,235,0.12)" stroke="#2563eb" strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
                  {draft?.walls.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ea580c" strokeWidth={3} strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
                </g>
              )}
            </ImageCanvas>
          </div>
          <div className="wz-preview__info">
            {method === "detect" && detection && (
              <>
                <Badge tone={detection.rating === "good" ? "ok" : detection.rating === "low" ? "warn" : "error"}>
                  {detection.rating === "good" ? "Draft detected" : detection.rating === "low" ? "Low confidence" : "Detection failed"}
                </Badge>
                <p>
                  {detection.rating === "failed"
                    ? "Nothing reliable was found. Your image is kept: continue to trace the footprint by hand in the next step."
                    : `Found ${draft.outline.length} corners and ${draft.walls.length} internal walls. This is a draft: you check and correct it in the next step.`}
                </p>
                {detection.warnings.length > 0 && <ul className="fp-warnings">{detection.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
              </>
            )}
            {method === "manual" && hasOutline && <p>Your current outline and walls are kept. Edit them in the next step.</p>}
            {method === "manual" && !hasOutline && <p>You will draw the outline and walls in the next step. {hasImage ? "Your image is shown underneath as a guide." : "There is no image, so you will trace on a blank grid."}</p>}
            {method === "existing" && <p>The saved footprint is loaded. Edit it in the next step without processing the image again.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------------
// Step 5: summary, 2D + 3D preview, final save. Everything here is drawn from the geometry that will be saved.

function ConfirmStep({ geometry, roomProblems, openEnds, form, rectangle, size, dimsStatus, draft, image, hasImage, issues, saveError, onFix }) {
  const rooms = geometry?.rooms || [];
  const unlabelled = rooms.filter((r) => !isLabelled(r)).length;
  const outline = geometry?.outline || [[0, 0], [size.width, 0], [size.width, size.length], [0, size.length]];
  const errors = [...issues.map((i) => i.message), ...roomProblems.map((i) => i.message)];
  const problemRoomIds = roomProblems.map((i) => i.roomId);

  return (
    <div className="wz-confirm">
      {errors.length > 0 && (
        <div className="notice notice--error" role="alert" data-testid="confirm-errors">
          <strong>Fix before saving:</strong>
          <ul className="fp-warnings">{errors.map((m) => <li key={m}>{m}</li>)}</ul>
          <Button size="sm" onClick={onFix}>Go back to Review &amp; rooms</Button>
        </div>
      )}
      {errors.length === 0 && openEnds.length > 0 && (
        <div className="notice notice--warn" role="status" data-testid="confirm-warning">
          {openEnds.length} wall end{openEnds.length === 1 ? "" : "s"} do not touch another wall or the outline (circled in red), so neighbouring rooms may have merged.{" "}
          <Button size="sm" onClick={onFix}>Fix in Review &amp; rooms</Button>
        </div>
      )}
      <ErrorNotice>{saveError}</ErrorNotice>
      <div className="fp-confirm">
        <figure>
          <div className="fp-confirm__view fp-confirm__view--plan">
            <PlanPreview
              geometry={geometry || { outline, walls: [], rooms: [] }}
              color={form.color}
              problemRoomIds={problemRoomIds}
              openEnds={openEnds}
              label={rectangle ? "Plan of the simple rectangle" : "Confirmed plan with room names"}
            />
          </div>
          <figcaption className="muted">2D plan{rectangle ? " (simple rectangle)" : " from your confirmed geometry"}</figcaption>
        </figure>
        <figure>
          <div className="fp-confirm__view fp-confirm__view--plan">
            <Suspense fallback={<Loader2 className="spin" />}>
              <UnitPreview3D outline={outline} walls={geometry?.walls || []} rooms={rooms} height={Number(form.floorHeight) || 3} color={form.color} />
            </Suspense>
          </div>
          <figcaption className="muted">3D extrusion of the same footprint (drag to orbit, right-click and drag to pan)</figcaption>
        </figure>
      </div>
      <dl className="detail-list" data-testid="confirm-summary">
        <dt>Name</dt>
        <dd>{form.name} · {form.type}</dd>
        <dt>Bedrooms / bathrooms</dt>
        <dd>{form.bedrooms} / {form.bathrooms}</dd>
        <dt>Size</dt>
        <dd>
          {size.width.toFixed(2)} × {size.length.toFixed(2)} m · {size.area.toFixed(1)} m²{" "}
          {!rectangle && <Badge tone={dimsStatus === "CONFIRMED" ? "ok" : "warn"}>{dimsStatus === "CONFIRMED" ? "Confirmed measurements" : "Estimated measurements"}</Badge>}
        </dd>
        {!rectangle && (
          <>
            <dt>Geometry</dt>
            <dd>{draft.outline.length} corners · {draft.walls.length} internal walls · {rooms.length} rooms ({unlabelled} unlabelled)</dd>
            {rooms.some((r) => isLabelled(r)) && (
              <>
                <dt>Rooms</dt>
                <dd data-testid="confirm-room-names">{rooms.filter((r) => isLabelled(r)).map((r) => r.name?.trim() || roomTypeLabel(r.type)).join(", ")}</dd>
              </>
            )}
          </>
        )}
        <dt>Floor height / max floors</dt>
        <dd>{form.floorHeight} m / {form.maxFloors}</dd>
        <dt>Floor-plan image</dt>
        <dd>{hasImage ? (image.removed ? "Removed" : "Kept as the original reference") : "None"}</dd>
      </dl>
      {!rectangle && dimsStatus !== "CONFIRMED" && (
        <div className="notice notice--warn" role="status">
          The size is estimated from the picture. You can still save, but the template will be marked as estimated. Go back to <strong>Review &amp; rooms</strong> and type the real width or length to confirm it.
        </div>
      )}
    </div>
  );
}
