import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, FrontSide, Group, Mesh as ThreeMesh,
  MeshStandardMaterial, PerspectiveCamera, Scene as ThreeScene, Vector3, WebGLRenderer, type InterleavedBufferAttribute, type Material,
} from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { Camera, Placement } from "@/lib/notebook/figures";
import { PAPER } from "@/lib/visualisation/scene";
import { FIELD_OF_VIEW, basis, eyeOf, lightFrom } from "./camera";
import type { Mesh } from "./geometry";
import { cornersOf, type Corners } from "./normals";
import { IN_PLACE } from "./placement";
import type { Body, SpaceLine, SpaceScene } from "./space-scene";

/** What the notebook asks of a 3D engine. Nothing outside this file knows which one is in use. */
export interface SpaceView {
  /** Changes what is shown. Parts that are the same as before are left alone. */
  setScene(scene: SpaceScene): void;
  /** Moves the object without touching what it is made of. Lasts until the next scene, which says where it lies. */
  place(placement: Placement): void;
  setCamera(camera: Camera): void;
  /** What the colours of a scene, and of the paper behind it, look like. Until this is set they are as on paper. */
  setInk(ink: (color: string, isFace?: boolean) => string): void;
  resize(width: number, height: number): void;
  /** The picture as a PNG data URL, at the size last set. */
  snapshot(): string;
  /** What it is holding on to, so that leaks can be tested for. */
  held(): { geometries: number };
  destroy(): void;
}

interface Drawn {
  color: string;
  mesh: Mesh;
  corners: Corners;
  object: ThreeMesh<BufferGeometry, MeshStandardMaterial>;
}
/** Lines that look the same, drawn as one. */
interface Bundle {
  source: SpaceLine[];
  object: LineSegments2;
}
/** Faces that meet at more than this stay sharp. */
const SHARP = 32;

/** Throws if WebGL isn't available. */
export function createSpaceView(host: HTMLElement, options: { pixelRatio?: number; onLost?(): void } = {}): SpaceView {
  const renderer = new WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: options.pixelRatio !== undefined });
  renderer.setPixelRatio(options.pixelRatio ?? Math.min(2, devicePixelRatio));
  let ink: Parameters<SpaceView["setInk"]>[0] = (color) => color;
  renderer.setClearColor(PAPER);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: "block", position: "absolute", inset: "0" });
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  const onLost = (event: Event) => {
    event.preventDefault();
    options.onLost?.();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  const world = new ThreeScene();
  const eye = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.01, 1000);
  const sun = new DirectionalLight(0xffffff, 2.3);
  world.add(new AmbientLight(0xffffff, 1.55), sun, sun.target);
  /** The object itself. What is on the ground stays in the world. */
  const held = new Group();
  world.add(held);
  const bodies = new Map<string, Drawn>();
  const bundles = new Map<string, Bundle>();
  let lines: SpaceLine[] = [];
  let camera: Camera | null = null;
  let reach = 1;
  let size = { width: 1, height: 1 };
  let queued = 0;
  let destroyed = false;
  const middle = new Vector3();

  const draw = () => {
    queued = 0;
    if (destroyed || !camera) return;
    const position = eyeOf(camera);
    const { up } = basis(camera);
    eye.position.set(...position);
    eye.up.set(...up);
    eye.lookAt(...camera.target);
    // Wherever it has been taken, however far, it is still in the picture.
    const away = held.position.distanceTo(middle.set(...camera.target)) + reach;
    const far = camera.distance + Math.max(reach * 6, away * 1.5);
    eye.near = Math.max(far / 20000, camera.distance - Math.max(reach * 6, away * 1.5));
    eye.far = far;
    eye.aspect = size.width / size.height;
    eye.updateProjectionMatrix();
    sun.position.set(...lightFrom(camera));
    renderer.render(world, eye);
  };
  // Nothing is drawn while nothing changes.
  const invalidate = () => {
    if (!queued && !destroyed) queued = requestAnimationFrame(draw);
  };

  const place = (body: Body) => {
    const existing = bodies.get(body.id);
    const clear = body.opacity < 1;
    if (!existing) {
      const material = new MeshStandardMaterial({ roughness: 0.78, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const corners = cornersOf(body.mesh, SHARP);
      const object = new ThreeMesh(geometryOf(corners), material);
      // Its size changes while it is held, and it is never far from the middle of the picture.
      object.frustumCulled = false;
      held.add(object);
      bodies.set(body.id, { color: body.color, mesh: body.mesh, corners, object });
      dress(material, body, clear);
      return;
    }
    if (existing.mesh !== body.mesh) {
      const corners = cornersOf(body.mesh, SHARP, existing.corners);
      if (corners === existing.corners || corners.positions === existing.corners.positions) {
        for (const name of ["position", "normal"]) existing.object.geometry.getAttribute(name).needsUpdate = true;
      } else {
        existing.object.geometry.dispose();
        existing.object.geometry = geometryOf(corners);
        existing.corners = corners;
      }
      existing.mesh = body.mesh;
    }
    existing.color = body.color;
    dress(existing.object.material, body, clear);
  };
  const dress = (material: MeshStandardMaterial, body: Body, clear: boolean) => {
    material.color.set(ink(body.color, true));
    material.opacity = body.opacity;
    if (material.transparent !== clear) material.needsUpdate = true;
    material.transparent = clear;
    material.depthWrite = !clear;
    // A closed solid hides its own back. A sheet is seen from both sides.
    material.side = body.id === "body" || body.id === "rest" ? FrontSide : DoubleSide;
  };
  const release = (object: { geometry: { dispose(): void }; material: Material | Material[] }) => {
    object.geometry.dispose();
    for (const material of [object.material].flat()) material.dispose();
  };
  const placeLines = (next: SpaceLine[]) => {
    const groups = new Map<string, SpaceLine[]>();
    for (const line of next) {
      const key = `${line.isGround ? "ground" : "object"}/${line.color}/${line.width}/${line.onTop ?? false}`;
      const group = groups.get(key);
      if (group) group.push(line);
      else groups.set(key, [line]);
    }
    for (const [key, { object }] of bundles) {
      if (groups.has(key)) continue;
      object.removeFromParent();
      release(object);
      bundles.delete(key);
    }
    for (const [key, group] of groups) {
      const existing = bundles.get(key);
      if (existing) {
        const isSame = existing.source.length === group.length && existing.source.every((line, i) => line === group[i] || line.points === group[i]!.points);
        if (!isSame) stretchOver(existing.object.geometry, group);
        existing.source = group;
        continue;
      }
      const { color, width, onTop = false, isGround } = group[0]!;
      const geometry = new LineSegmentsGeometry();
      stretchOver(geometry, group);
      const material = new LineMaterial({ color: new Color(ink(color)).getHex(), linewidth: width, depthTest: !onTop });
      material.resolution.set(size.width, size.height);
      const object = new LineSegments2(geometry, material);
      object.renderOrder = onTop ? 2 : 1;
      object.frustumCulled = false;
      (isGround ? world : held).add(object);
      bundles.set(key, { source: group, object });
    }
    lines = next;
  };
  const place3d = ({ position, turn }: Placement) => {
    held.position.set(...position);
    held.quaternion.set(...turn);
  };

  return {
    setScene(scene) {
      const ids = new Set(scene.bodies.map((b) => b.id));
      for (const [id, { object }] of bodies) {
        if (ids.has(id)) continue;
        held.remove(object);
        release(object);
        bodies.delete(id);
      }
      scene.bodies.forEach(place);
      if (lines !== scene.lines) placeLines(scene.lines);
      place3d(scene.placement ?? IN_PLACE);
      reach = scene.bounds.radius;
      invalidate();
    },
    place(placement) {
      place3d(placement);
      invalidate();
    },
    setCamera(next) {
      camera = next;
      invalidate();
    },
    setInk(next) {
      ink = next;
      renderer.setClearColor(ink(PAPER));
      for (const { color, object } of bodies.values()) object.material.color.set(ink(color, true));
      for (const { source, object } of bundles.values()) object.material.color.set(ink(source[0]!.color));
      invalidate();
    },
    resize(width, height) {
      if (width < 1 || height < 1) return;
      size = { width, height };
      renderer.setSize(width, height);
      for (const { object } of bundles.values()) object.material.resolution.set(width, height);
      // Resizing clears the canvas, so it is drawn again before the next frame is shown.
      draw();
    },
    snapshot() {
      draw();
      return canvas.toDataURL("image/png");
    },
    held: () => ({ geometries: renderer.info.memory.geometries }),
    destroy() {
      destroyed = true;
      if (queued) cancelAnimationFrame(queued);
      for (const { object } of bodies.values()) release(object);
      for (const { object } of bundles.values()) release(object);
      bodies.clear();
      bundles.clear();
      world.clear();
      canvas.removeEventListener("webglcontextlost", onLost);
      renderer.dispose();
      // Browsers allow only a few contexts at once, and are slow to take one back.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

/** Smooth across curves and sharp at corners. It is drawn from the arrays themselves, so that they can be written into again. */
function geometryOf({ positions, normals }: Corners): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3).setUsage(DynamicDrawUsage));
  return geometry;
}

/** Puts lines into a geometry, in the memory it already has if there is as much of it as before. */
function stretchOver(geometry: LineSegmentsGeometry, group: SpaceLine[]): void {
  const count = group.reduce((sum, { points }) => sum + Math.max(0, points.length - 1), 0);
  const existing = geometry.getAttribute("instanceStart") as InterleavedBufferAttribute | undefined;
  const ends = existing?.data.count === count ? (existing.data.array as Float32Array) : new Float32Array(count * 6);
  let at = 0;
  for (const { points } of group) {
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1]!, points[i]!];
      ends[at] = a[0];
      ends[at + 1] = a[1];
      ends[at + 2] = a[2];
      ends[at + 3] = b[0];
      ends[at + 4] = b[1];
      ends[at + 5] = b[2];
      at += 6;
    }
  }
  if (existing && ends === existing.data.array) existing.data.needsUpdate = true;
  else {
    // Without this the graphics card would keep the old one.
    if (existing) geometry.dispose();
    geometry.setPositions(ends);
  }
}
