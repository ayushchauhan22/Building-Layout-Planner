import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const SMOOTHING = 16; // higher = snappier (per second); the glide takes roughly a quarter of a second

/**
 * Pan / zoom for a canvas that fills its container: one interaction model for the site plan and the floor-plan editor.
 *   wheel / pinch          zoom, centred on the pointer, smoothly interpolated
 *   right or middle drag   pan (the browser's context menu is suppressed inside the canvas)
 *   left button            left alone: it belongs to the tool / the objects
 * The page never scrolls while the pointer is over the canvas, and the view centre is clamped to `bounds` so the
 * drawing can never be lost off-screen.
 *
 * The view is { cx, cy, k }: the world point in the middle of the container and pixels per world unit.
 * `bounds` = { x, y, w, h } is the world rectangle that "Fit" shows. `fitKey` changes -> refit at once.
 */
export default function useViewport({ elementRef, bounds, fitKey, minZoom = 0.4, maxZoom = 14, onPanStart }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ cx: 0, cy: 0, k: 1 });
  const cur = useRef(view); // what is drawn right now
  const target = useRef(view); // where the glide is heading
  const raf = useRef(0);
  const atFit = useRef(true);
  const sizeRef = useRef(size);
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  sizeRef.current = size;
  const panStart = useRef(onPanStart);
  panStart.current = onPanStart;

  const fitK = size.w > 0 && size.h > 0 ? Math.min(size.w / bounds.w, size.h / bounds.h) : 1;
  const fitKRef = useRef(fitK);
  fitKRef.current = fitK;

  const limits = useCallback(() => {
    const f = fitKRef.current;
    return [f * minZoom, f * maxZoom];
  }, [minZoom, maxZoom]);

  const clampView = useCallback(
    (v) => {
      const b = boundsRef.current;
      const [lo, hi] = limits();
      return { k: clamp(v.k, lo, hi), cx: clamp(v.cx, b.x, b.x + b.w), cy: clamp(v.cy, b.y, b.y + b.h) };
    },
    [limits]
  );

  const commit = useCallback((v) => {
    cur.current = v;
    setView(v);
  }, []);

  const stopGlide = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
  }, []);

  const glide = useCallback(() => {
    if (raf.current) return;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const a = 1 - Math.exp(-dt * SMOOTHING);
      const c = cur.current;
      const t = target.current;
      const next = {
        k: c.k * (t.k / c.k) ** a, // zoom is interpolated in log space so it feels even
        cx: c.cx + (t.cx - c.cx) * a,
        cy: c.cy + (t.cy - c.cy) * a,
      };
      const done = Math.abs(Math.log(t.k / next.k)) < 0.002 && Math.hypot(t.cx - next.cx, t.cy - next.cy) * t.k < 0.4;
      commit(done ? t : next);
      raf.current = done ? 0 : requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [commit]);

  useEffect(() => stopGlide, [stopGlide]);

  // measure the container
  useLayoutEffect(() => {
    const el = elementRef.current;
    if (!el) return undefined;
    const update = () => setSize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [elementRef]);

  const fitView = useCallback(() => {
    const b = boundsRef.current;
    const s = sizeRef.current;
    const k = s.w > 0 ? Math.min(s.w / b.w, s.h / b.h) : 1;
    return { k, cx: b.x + b.w / 2, cy: b.y + b.h / 2 };
  }, []);

  // refit when the drawing changes (new image, site resized) or the container first gets a size / changes size at "fit"
  useEffect(() => {
    if (size.w <= 0) return;
    if (atFit.current) {
      stopGlide();
      target.current = fitView();
      commit(target.current);
    } else {
      const next = clampView(target.current);
      target.current = next;
      commit(clampView(cur.current));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h]);

  // the world rectangle itself changed (e.g. the site was resized): follow it while the view is "fitted"
  useEffect(() => {
    if (sizeRef.current.w <= 0) return;
    if (atFit.current) {
      stopGlide();
      target.current = fitView();
      commit(target.current);
    } else {
      target.current = clampView(target.current);
      commit(clampView(cur.current));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds.x, bounds.y, bounds.w, bounds.h]);

  useEffect(() => {
    atFit.current = true;
    if (sizeRef.current.w <= 0) return;
    stopGlide();
    target.current = fitView();
    commit(target.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const zoomBy = useCallback(
    (factor, anchor) => {
      atFit.current = false;
      const t = target.current;
      const [lo, hi] = limits();
      const k = clamp(t.k * factor, lo, hi);
      const a = anchor || [t.cx, t.cy];
      // keep the anchor under the same screen position
      const next = clampView({ k, cx: a[0] - ((a[0] - t.cx) * t.k) / k, cy: a[1] - ((a[1] - t.cy) * t.k) / k });
      target.current = next;
      glide();
    },
    [clampView, glide, limits]
  );

  const fit = useCallback(() => {
    atFit.current = true;
    target.current = fitView();
    glide();
  }, [fitView, glide]);

  /** Centres the view on a world point (keeps the zoom). */
  const focusOn = useCallback(
    (point) => {
      atFit.current = false;
      target.current = clampView({ ...target.current, cx: point[0], cy: point[1] });
      glide();
    },
    [clampView, glide]
  );

  const panPixels = useCallback(
    (dx, dy) => {
      stopGlide();
      atFit.current = false;
      const c = cur.current;
      const next = clampView({ k: c.k, cx: c.cx - dx / c.k, cy: c.cy - dy / c.k });
      target.current = next;
      commit(next);
    },
    [clampView, commit, stopGlide]
  );

  /** Client (screen) coordinates -> world coordinates, using the view that is drawn right now. */
  const toWorld = useCallback(
    (clientX, clientY) => {
      const el = elementRef.current;
      const r = el.getBoundingClientRect();
      const c = cur.current;
      return [c.cx + (clientX - r.left - r.width / 2) / c.k, c.cy + (clientY - r.top - r.height / 2) / c.k];
    },
    [elementRef]
  );

  // ---- native listeners: wheel zoom, right / middle drag pan, two-finger pinch -------------------------------------
  useEffect(() => {
    const el = elementRef.current;
    if (!el) return undefined;
    const pointers = new Map();
    let pan = null; // { x, y } while a right / middle button drag is running
    let pinch = null; // { distance }
    let previousCursor = "";

    const worldAt = (x, y) => toWorld(x, y);

    const onWheel = (event) => {
      event.preventDefault(); // the page must not scroll while the pointer is over the canvas
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const delta = clamp(event.deltaY * unit, -140, 140);
      zoomBy(Math.exp(-delta * 0.0016), worldAt(event.clientX, event.clientY));
    };

    const stopPan = (event) => {
      if (!pan) return;
      pan = null;
      el.style.cursor = previousCursor;
      try {
        el.releasePointerCapture(event.pointerId);
      } catch {
        // already released
      }
    };

    const onDown = (event) => {
      if (event.pointerType === "touch") {
        pointers.set(event.pointerId, [event.clientX, event.clientY]);
        if (pointers.size === 2) {
          panStart.current?.();
          const [a, b] = [...pointers.values()];
          pinch = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]) };
          event.stopPropagation();
        }
        return;
      }
      if (event.button !== 2 && event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
      panStart.current?.();
      pan = { x: event.clientX, y: event.clientY };
      previousCursor = el.style.cursor;
      el.style.cursor = "grabbing";
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // panning still works while the pointer stays over the canvas
      }
    };

    const onMove = (event) => {
      if (event.pointerType === "touch" && pointers.has(event.pointerId)) {
        const before = pointers.get(event.pointerId);
        pointers.set(event.pointerId, [event.clientX, event.clientY]);
        if (pinch && pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (pinch.distance > 0 && distance > 0) zoomBy(distance / pinch.distance, worldAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
          panPixels((event.clientX - before[0]) / 2, (event.clientY - before[1]) / 2);
          pinch.distance = distance;
          event.stopPropagation();
        }
        return;
      }
      if (!pan) return;
      event.stopPropagation();
      panPixels(event.clientX - pan.x, event.clientY - pan.y);
      pan = { x: event.clientX, y: event.clientY };
    };

    const onUp = (event) => {
      if (event.pointerType === "touch") {
        pointers.delete(event.pointerId);
        if (pointers.size < 2) pinch = null;
        return;
      }
      if (pan) {
        event.stopPropagation();
        stopPan(event);
      }
    };

    const onContext = (event) => event.preventDefault();

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("contextmenu", onContext);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("contextmenu", onContext);
    };
  }, [elementRef, zoomBy, panPixels, toWorld]);

  const w = size.w / view.k;
  const h = size.h / view.k;
  return {
    view,
    size,
    viewBox: size.w > 0 ? `${view.cx - w / 2} ${view.cy - h / 2} ${w} ${h}` : `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`,
    /** pixels per world unit */
    scale: view.k,
    /** 1 = the fitted view */
    zoom: view.k / fitK,
    /** world units that are visible: { x1, y1, x2, y2 } */
    visible: { x1: view.cx - w / 2, y1: view.cy - h / 2, x2: view.cx + w / 2, y2: view.cy + h / 2 },
    zoomBy: (factor, anchor) => zoomBy(factor, anchor),
    fit,
    focusOn,
    toWorld,
    canZoomIn: view.k < fitK * maxZoom * 0.999,
    canZoomOut: view.k > fitK * minZoom * 1.001,
  };
}
