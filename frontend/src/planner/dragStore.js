// What is being dragged from the palette / template list onto the site.
// Browsers hide the dragged data during "dragover" (only on drop), so the canvas needs another way to know what is
// being carried in order to draw the placement preview. A tiny module-level store does that.
//   { kind: "tower" | "parking" | "basement" | "template", templateId? }
let payload = null;
const listeners = new Set();

export function startDrag(event, next) {
  payload = next;
  event.dataTransfer.setData("text/plain", `bp:${next.kind}`); // Firefox needs data to start a drag
  event.dataTransfer.effectAllowed = "copy";
  listeners.forEach((fn) => fn(payload));
}

export function endDrag() {
  payload = null;
  listeners.forEach((fn) => fn(null));
}

export const getDrag = () => payload;

export function subscribeDrag(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
