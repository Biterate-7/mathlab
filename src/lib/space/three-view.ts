import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, FrontSide, Mesh as ThreeMesh,
  MeshStandardMaterial, PerspectiveCamera, Scene as ThreeScene, WebGLRenderer, type Material,
} from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Camera } from "@/lib/notebook/figures";
import { FIELD_OF_VIEW, basis, eyeOf, lightFrom } from "./camera";
import type { Mesh } from "./geometry";
import type { Body, SpaceLine, SpaceScene } from "./space-scene";

/** What the notebook asks of a 3D engine. Nothing outside this file knows which one is in use. */
export interface SpaceView {
  /** Changes what is shown. Parts that are the same as before are left alone. */
  setScene(scene: SpaceScene): void;
  setCamera(camera: Camera): void;
  resize(width: number, height: number): void;
  /** The picture as a PNG data URL, at the size last set. */
  snapshot(): string;
  /** What it is holding on to, so that leaks can be tested for. */
  held(): { geometries: number };
  destroy(): void;
}

interface Drawn {
  mesh: Mesh;
  object: ThreeMesh<BufferGeometry, MeshStandardMaterial>;
}

/** Throws if WebGL isn't available. */
export function createSpaceView(host: HTMLElement, options: { pixelRatio?: number; onLost?(): void } = {}): SpaceView {
  const renderer = new WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: options.pixelRatio !== undefined });
  renderer.setPixelRatio(options.pixelRatio ?? Math.min(2, devicePixelRatio));
  renderer.setClearColor(0xffffff);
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
  const bodies = new Map<string, Drawn>();
  let lines: { source: SpaceLine[]; objects: LineSegments2[] } = { source: [], objects: [] };
  let camera: Camera | null = null;
  let reach = 1;
  let size = { width: 1, height: 1 };
  let queued = 0;
  let destroyed = false;

  const draw = () => {
    queued = 0;
    if (destroyed || !camera) return;
    const position = eyeOf(camera);
    const { up } = basis(camera);
    eye.position.set(...position);
    eye.up.set(...up);
    eye.lookAt(...camera.target);
    const far = camera.distance + reach * 6;
    eye.near = Math.max(far / 20000, camera.distance - reach * 6);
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
      const material = new MeshStandardMaterial({ color: new Color(body.color), roughness: 0.78, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const object = new ThreeMesh(geometryOf(body.mesh), material);
      world.add(object);
      bodies.set(body.id, { mesh: body.mesh, object });
      dress(material, body, clear);
      return;
    }
    if (existing.mesh !== body.mesh) {
      existing.object.geometry.dispose();
      existing.object.geometry = geometryOf(body.mesh);
      existing.mesh = body.mesh;
    }
    dress(existing.object.material, body, clear);
  };
  const dress = (material: MeshStandardMaterial, body: Body, clear: boolean) => {
    material.color.set(body.color);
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
    for (const object of lines.objects) {
      world.remove(object);
      release(object);
    }
    const groups = new Map<string, SpaceLine[]>();
    for (const line of next) {
      const key = `${line.color}/${line.width}/${line.onTop ?? false}`;
      groups.set(key, [...(groups.get(key) ?? []), line]);
    }
    const objects = [...groups.values()].map((group) => {
      const { color, width, onTop = false } = group[0]!;
      const ends = group.flatMap(({ points }) => points.slice(1).flatMap((p, i) => [...points[i]!, ...p]));
      const geometry = new LineSegmentsGeometry();
      geometry.setPositions(ends);
      const material = new LineMaterial({ color: new Color(color).getHex(), linewidth: width, depthTest: !onTop });
      material.resolution.set(size.width, size.height);
      const object = new LineSegments2(geometry, material);
      object.renderOrder = onTop ? 2 : 1;
      world.add(object);
      return object;
    });
    lines = { source: next, objects };
  };

  return {
    setScene(scene) {
      const ids = new Set(scene.bodies.map((b) => b.id));
      for (const [id, { object }] of bodies) {
        if (ids.has(id)) continue;
        world.remove(object);
        release(object);
        bodies.delete(id);
      }
      scene.bodies.forEach(place);
      if (lines.source !== scene.lines) placeLines(scene.lines);
      reach = scene.bounds.radius;
      invalidate();
    },
    setCamera(next) {
      camera = next;
      invalidate();
    },
    resize(width, height) {
      if (width < 1 || height < 1) return;
      size = { width, height };
      renderer.setSize(width, height);
      for (const { material } of lines.objects) (material as LineMaterial).resolution.set(width, height);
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
      for (const object of lines.objects) release(object);
      bodies.clear();
      world.clear();
      canvas.removeEventListener("webglcontextlost", onLost);
      renderer.dispose();
      // Browsers allow only a few contexts at once, and are slow to take one back.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

/** Smooth across curves and sharp at corners. */
function geometryOf(mesh: Mesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(mesh.points.flat()), 3));
  geometry.setIndex(mesh.triangles.flat());
  const creased = toCreasedNormals(geometry, (32 * Math.PI) / 180);
  geometry.dispose();
  return creased;
}
