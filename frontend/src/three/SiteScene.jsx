import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { MOUSE, Plane, Vector2, Vector3 } from "three";
import { Copy, RotateCcw, RotateCw, SlidersHorizontal, Trash2 } from "lucide-react";
import SitePlane from "./SitePlane.jsx";
import BuildingModel from "./BuildingModel.jsx";
import ElementModel from "./ElementModel.jsx";
import { statusOf } from "../planner/validation";
import { normalizeAngle } from "../planner/geometry";
import { IconButton } from "../ui";

const DRAG_THRESHOLD = 4; // screen pixels before a press becomes a drag
const GROUND = new Plane(new Vector3(0, 1, 0), 0);
const round1 = (v) => Math.round(v * 10) / 10;

// Development / test hook: lets the end-to-end tests look inside the scene (never enabled in production builds)
function DevHook() {
  const state = useThree();
  useEffect(() => {
    if (import.meta.env.DEV) window.__r3f = state;
  }, [state]);
  return null;
}

/**
 * Everything that needs the three.js context: camera API for the toolbar, the clamped pan, and DRAGGING.
 * Dragging is owned here (not by the orbit controls): a left press on a building / parking / basement selects it and
 * moves it over the ground plane (a ray from the pointer, so it follows the cursor exactly at any camera angle) while
 * the orbit controls are switched off for the duration; right-drag pans, left-drag on empty ground orbits.
 */
function SceneRuntime({ site, snap, items, apiRef, dragRef, onSelect, onMove, onCancelGesture, revealRequest }) {
  const { camera, gl, controls, raycaster } = useThree();
  const siteRef = useRef(site);
  siteRef.current = site;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const actions = useRef({ onSelect, onMove, onCancelGesture });
  actions.current = { onSelect, onMove, onCancelGesture };

  const home = useCallback(() => {
    const s = siteRef.current;
    const distance = Math.max(s.width, s.length);
    return {
      target: new Vector3(s.width / 2, 0, s.length / 2),
      position: new Vector3(s.width / 2 + distance * 0.7, distance * 0.7, s.length / 2 + distance * 0.9),
    };
  }, []);

  // ---- toolbar API ------------------------------------------------------------------------------------------------
  useEffect(() => {
    apiRef.current = {
      zoomBy: (factor) => {
        if (!controls) return;
        const offset = camera.position.clone().sub(controls.target);
        const s = siteRef.current;
        const distance = Math.min(Math.max(s.width, s.length) * 4, Math.max(4, offset.length() / factor));
        camera.position.copy(controls.target).add(offset.setLength(distance));
        controls.update();
      },
      fit: () => {
        if (!controls) return;
        const h = home();
        controls.target.copy(h.target);
        camera.position.copy(h.position);
        controls.update();
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [camera, controls, home, apiRef]);

  // the pan can never carry the site off-screen: the orbit target stays over (a margin around) the site
  useEffect(() => {
    if (!controls) return undefined;
    const onChange = () => {
      const s = siteRef.current;
      const mx = s.width * 0.25;
      const mz = s.length * 0.25;
      const t = controls.target;
      const cx = Math.min(s.width + mx, Math.max(-mx, t.x));
      const cz = Math.min(s.length + mz, Math.max(-mz, t.z));
      const cy = Math.min(Math.max(s.width, s.length), Math.max(-5, t.y));
      if (cx !== t.x || cz !== t.z || cy !== t.y) {
        const shift = new Vector3(cx - t.x, cy - t.y, cz - t.z);
        t.add(shift);
        camera.position.add(shift);
      }
    };
    controls.addEventListener("change", onChange);
    return () => controls.removeEventListener("change", onChange);
  }, [controls, camera]);

  // selecting something in the tree: bring it to the middle of the view when it is off-screen
  useEffect(() => {
    if (!revealRequest || !controls) return;
    const item = itemsRef.current.find((i) => i.id === revealRequest.id);
    if (!item) return;
    const projected = new Vector3(item.x, 0, item.z).project(camera);
    if (Math.abs(projected.x) < 0.85 && Math.abs(projected.y) < 0.85 && projected.z < 1) return;
    const shift = new Vector3(item.x - controls.target.x, 0, item.z - controls.target.z);
    controls.target.add(shift);
    camera.position.add(shift);
    controls.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealRequest]);

  // ---- dragging ----------------------------------------------------------------------------------------------------
  const pointerToGround = useCallback(
    (event) => {
      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = new Vector3();
      return raycaster.ray.intersectPlane(GROUND, hit) ? hit : null;
    },
    [camera, gl, raycaster]
  );

  const finish = useCallback(() => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    window.removeEventListener("pointermove", d.move);
    window.removeEventListener("pointerup", d.up);
    window.removeEventListener("pointercancel", d.cancel);
    window.removeEventListener("keydown", d.key);
    if (controls) controls.enabled = true;
    gl.domElement.style.cursor = "";
  }, [controls, dragRef, gl]);

  useEffect(() => finish, [finish]);

  const begin = useCallback(
    (event, item) => {
      if (event.button !== undefined && event.button !== 0) return; // right / middle = the controls' pan
      event.stopPropagation();
      finish();
      // the part (apartment, lift, corridor ...) under the pointer: the nearest hit that knows what it is
      const hit = (event.intersections || []).find((i) => i.object?.userData?.part);
      const part = hit ? parsePart(hit.object.userData.part) : null;
      if (event.nativeEvent?.shiftKey && !item.type) {
        // Shift + click on a storey selects that floor
        const floor = Math.min(item.floors - 1, Math.max(0, Math.floor((event.point.y - (item.y || 0)) / item.floorHeight)));
        actions.current.onSelect(item.id, { floor });
        return;
      }
      actions.current.onSelect(item.id, part ? { part } : undefined);

      const start = pointerToGround(event.nativeEvent);
      if (!start) return;
      const state = {
        id: item.id, startX: item.x, startZ: item.z, dx: start.x - item.x, dz: start.z - item.z,
        client: [event.nativeEvent.clientX, event.nativeEvent.clientY], started: false,
      };
      state.move = (e) => {
        if (!state.started) {
          if (Math.hypot(e.clientX - state.client[0], e.clientY - state.client[1]) < DRAG_THRESHOLD) return;
          state.started = true;
          gl.domElement.style.cursor = "grabbing";
        }
        const p = pointerToGround(e);
        if (!p) return;
        const x = snapRef.current ? Math.round(p.x - state.dx) : round1(p.x - state.dx);
        const z = snapRef.current ? Math.round(p.z - state.dz) : round1(p.z - state.dz);
        actions.current.onMove(state.id, x, z, !state.recorded);
        state.recorded = true;
      };
      state.up = () => finish();
      // a cancelled pointer ends the gesture where it stands, never half-way
      state.cancel = () => finish();
      state.key = (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        const started = state.recorded;
        finish();
        if (started) actions.current.onCancelGesture?.();
      };
      dragRef.current = state;
      if (controls) controls.enabled = false; // the orbit controls already saw the press: stop them acting on the moves
      window.addEventListener("pointermove", state.move);
      window.addEventListener("pointerup", state.up);
      window.addEventListener("pointercancel", state.cancel);
      window.addEventListener("keydown", state.key);
    },
    [controls, dragRef, finish, gl, pointerToGround]
  );

  useEffect(() => {
    dragRef.api = begin;
    return () => {
      dragRef.api = null;
    };
  }, [begin, dragRef]);

  return null;
}

const parsePart = (value) => {
  const [kind, index] = value.split(":");
  return { kind, index: index === undefined ? 0 : Number(index) };
};

/**
 * The 3D site. Same interaction model as the 2D plan:
 *   left press on a building / parking / basement   select + drag (snaps like 2D)
 *   Shift + click on a storey                       select that floor
 *   left drag on empty ground                       orbit        right drag   pan        wheel   zoom to the pointer
 * Keyboard (click the scene first): arrows move, [ and ] rotate, Delete removes, Ctrl+D duplicates, Esc cancels.
 */
const SiteScene = forwardRef(function SiteScene(
  {
    site, buildings, elements = [], templateById, validation, selectedId, selectedFloor, selectedPart, snap, revealRequest,
    onSelect, onMove, onRotate, onCancelGesture, onDuplicate, onRequestDelete, onOpenProperties,
  },
  ref
) {
  const centre = [site.width / 2, 0, site.length / 2];
  const distance = Math.max(site.width, site.length);
  const apiRef = useRef(null);
  // { current: the drag in progress, api: the function the models call on pointer down }
  const dragHolder = useMemo(() => ({ current: null, api: null }), []);
  const [hover, setHover] = useState(null);

  useImperativeHandle(
    ref,
    () => ({
      zoomBy: (factor) => apiRef.current?.zoomBy(factor),
      fit: () => apiRef.current?.fit(),
    }),
    []
  );

  const items = useMemo(() => [...buildings, ...elements], [buildings, elements]);
  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const selected = byId[selectedId];
  const problem = selected ? (validation[selected.id] || []).find((m) => m.level !== "info") : null;

  const onItemDown = useCallback((event, item) => dragHolder.api?.(event, item), [dragHolder]);

  function handleKeyDown(event) {
    const item = selected;
    if (event.key === "Escape") {
      if (dragHolder.current) return; // a drag is running: its own Esc handler cancels it and the selection stays
      return onSelect(null);
    }
    if (!item) return;
    const step = event.shiftKey ? 5 : snap ? 1 : 0.1;
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (event.key) {
      case "ArrowLeft": handled(); return onMove(item.id, round1(item.x - step), item.z, true);
      case "ArrowRight": handled(); return onMove(item.id, round1(item.x + step), item.z, true);
      case "ArrowUp": handled(); return onMove(item.id, item.x, round1(item.z - step), true);
      case "ArrowDown": handled(); return onMove(item.id, item.x, round1(item.z + step), true);
      case "[": handled(); return onRotate(item.id, normalizeAngle(item.rotation - (event.shiftKey ? 1 : 15)), true);
      case "]": handled(); return onRotate(item.id, normalizeAngle(item.rotation + (event.shiftKey ? 1 : 15)), true);
      case "Delete":
      case "Backspace": handled(); return onRequestDelete(item);
      default:
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
          handled();
          onDuplicate(item);
        }
    }
  }

  return (
    <div className="scene3d" tabIndex={0} onKeyDown={handleKeyDown} aria-label="3D site view. Click a building to select it and drag to move it. Right-click and drag to pan, scroll to zoom." data-testid="scene3d">
      <Canvas
        camera={{ position: [centre[0] + distance * 0.7, distance * 0.7, centre[2] + distance * 0.9], fov: 50 }}
        dpr={[1, 2]}
        gl={{ antialias: true }}
        style={{ cursor: hover ? "grab" : "default" }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <DevHook />
        <color attach="background" args={["#e9eff7"]} />
        <hemisphereLight args={["#ffffff", "#9aa7b8", 0.75]} />
        <directionalLight position={[centre[0] + 60, 100, centre[2] + 40]} intensity={1.0} />
        <directionalLight position={[centre[0] - 60, 50, centre[2] - 50]} intensity={0.35} />

        <group onPointerMissed={(e) => e.button === 0 && onSelect(null)}>
          <SitePlane site={site} />
          {buildings.map((b) => (
            <BuildingModel
              key={b.id}
              building={b}
              templateById={templateById}
              status={statusOf(validation[b.id])}
              isSelected={b.id === selectedId}
              selectedFloor={selectedFloor}
              selectedPart={selectedPart}
              onItemDown={onItemDown}
              onHover={setHover}
            />
          ))}
          {elements.map((e) => (
            <ElementModel key={e.id} element={e} status={statusOf(validation[e.id])} isSelected={e.id === selectedId} onItemDown={onItemDown} onHover={setHover} />
          ))}
        </group>

        <SceneRuntime
          site={site}
          snap={snap}
          items={items}
          apiRef={apiRef}
          dragRef={dragHolder}
          onSelect={onSelect}
          onMove={onMove}
          onCancelGesture={onCancelGesture}
          revealRequest={revealRequest}
        />
        <OrbitControls
          makeDefault
          target={centre}
          enableDamping
          dampingFactor={0.1}
          zoomToCursor
          screenSpacePanning
          minDistance={4}
          maxDistance={distance * 4}
          maxPolarAngle={Math.PI / 2 - 0.03}
          mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }}
        />
      </Canvas>

      {/* the same actions as the 2D plan's floating toolbar */}
      {selected && (
        <div className="context-toolbar context-toolbar--top" role="toolbar" aria-label={`Actions for ${selected.name}`}>
          <span className="context-toolbar__name">{selected.name}</span>
          <IconButton label="Rotate −15° ( [ )" icon={RotateCcw} size="sm" onClick={() => onRotate(selected.id, normalizeAngle(selected.rotation - 15), true)} />
          <IconButton label="Rotate +15° ( ] )" icon={RotateCw} size="sm" onClick={() => onRotate(selected.id, normalizeAngle(selected.rotation + 15), true)} />
          <IconButton label="Properties" icon={SlidersHorizontal} size="sm" onClick={() => onOpenProperties(selected)} />
          <IconButton label="Duplicate (Ctrl+D)" icon={Copy} size="sm" onClick={() => onDuplicate(selected)} />
          <IconButton label="Delete (Del)" icon={Trash2} size="sm" onClick={() => onRequestDelete(selected)} />
        </div>
      )}
      {/* bottom error banner hidden on request; the same message is in the inspector and status bar */}
      {false && problem && (
        <div className={`scene-problem scene-problem--${problem.level}`} role="status" data-testid="scene-problem">
          <strong>{problem.level === "error" ? "Error: " : "Warning: "}</strong>
          {problem.text}.{problem.fix ? ` ${problem.fix}` : ""}
        </div>
      )}
    </div>
  );
});

export default SiteScene;
