import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import useViewport from "../../hooks/useViewport";

/**
 * The floor-plan image with an SVG layer on top. The SVG uses the working image's pixel grid as its coordinate
 * system, so everything drawn (outline, walls, rooms) is in image pixels.
 *
 * It FILLS its container (the review workspace fits the screen, the page never scrolls). Navigation is the same as the
 * site editor: mouse wheel = smooth zoom at the pointer, right-click and drag (or the middle button) = pan, left button
 * = the active tool. There is no separate Pan tool.
 * `children` is a function receiving `unit` = image pixels per screen pixel, so handles keep a constant size.
 */
const ImageCanvas = forwardRef(function ImageCanvas({ work, imageUrl, children, cursor = "default", onZoomChange, ...handlers }, ref) {
  const svgRef = useRef(null);
  const pad = Math.max(work.width, work.height) * 0.02;
  const bounds = useMemo(() => ({ x: -pad, y: -pad, w: work.width + 2 * pad, h: work.height + 2 * pad }), [work.width, work.height, pad]);
  const viewport = useViewport({ elementRef: svgRef, bounds, fitKey: `${work.width}x${work.height}`, minZoom: 1, maxZoom: 14 });

  const unit = 1 / viewport.scale;
  const unitRef = useRef(unit);
  unitRef.current = unit;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  useEffect(() => onZoomChange?.(viewport.zoom), [viewport.zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(
    ref,
    () => ({
      toImage: (event) => viewportRef.current.toWorld(event.clientX, event.clientY),
      zoomBy: (factor, center) => viewportRef.current.zoomBy(factor, center),
      fit: () => viewportRef.current.fit(),
      getUnit: () => unitRef.current,
      svg: () => svgRef.current,
      zoom: () => viewportRef.current.zoom,
    }),
    []
  );

  return (
    <svg
      ref={svgRef}
      className="fp-canvas"
      viewBox={viewport.viewBox}
      preserveAspectRatio="none"
      style={{ cursor }}
      tabIndex={0}
      {...handlers}
    >
      <rect x="0" y="0" width={work.width} height={work.height} fill="#fff" />
      {imageUrl && <image href={imageUrl} width={work.width} height={work.height} preserveAspectRatio="none" style={{ pointerEvents: "none" }} />}
      {children(unit)}
    </svg>
  );
});

export default ImageCanvas;
