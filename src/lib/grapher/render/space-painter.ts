import {
  AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, DirectionalLight, DoubleSide, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera,
  Points, PointsMaterial, Raycaster, Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer, type Camera, type Material, type Object3D,
} from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { GROUNDS } from "../project/colors";
import type { GraphSettings, SpaceView } from "../project/model";
import type { Layer } from "../runtime/layers";
import type { Size } from "../runtime/view";
import type { Box, DrawnInSpace } from "../sampling/space";
import { FIELD, sightOf, type P3 } from "./space-camera";
import { boxOf, frameOf, solidish, type Frame } from "./space-scene";

interface Held {
  layer: Layer;
  space: DrawnInSpace | null;
  shape: string;
  look: string;
  /** In the graph's own numbers. The group they are in is scaled to the cube. */
  inside: Group;
  /** In the cube's numbers, for things that mustn't be stretched. */
  outside: Group;
}

/** Draws a graph in 3D. Everything about three.js stays in this file. */
export class SpacePainter {
  private readonly renderer: WebGLRenderer;
  private readonly world = new Scene();
  private readonly cube = new Group();
  private readonly straight = new Group();
  private readonly frame = new Group();
  private readonly near = new PerspectiveCamera(FIELD, 1, 0.01, 200);
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, -60, 200);
  private readonly sun = new DirectionalLight(0xffffff, 1.9);
  private readonly held = new Map<string, Held>();
  private readonly disc: CanvasTexture;
  private readonly wide = new Set<LineMaterial>();
  private frameKey = "";
  private box: Box = { x: [-1, 1], y: [-1, 1], z: [-1, 1] };
  size: Size = { width: 1, height: 1 };
  labels: Frame["labels"] = [];
  readonly canvas: HTMLCanvasElement;

  /** Throws if the browser can't draw in 3D. */
  constructor(onLost: () => void, sharpness = Math.min(2, window.devicePixelRatio || 1)) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(sharpness);
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      onLost();
    });
    this.world.add(new AmbientLight(0xffffff, 1.5), this.sun, this.sun.target, this.frame, this.cube, this.straight);
    this.disc = discTexture();
  }

  resize(size: Size): void {
    if (size.width < 1 || size.height < 1) return;
    this.size = size;
    this.renderer.setSize(size.width, size.height);
    for (const material of this.wide) material.resolution.set(size.width, size.height);
  }

  // ------------------------------------------------------------- the scene

  setScene(layers: readonly Layer[], view: SpaceView, settings: GraphSettings): void {
    const box = boxOf(view);
    const frameKey = JSON.stringify([box, settings.grid, settings.hasAxes, settings.hasNumbers, settings.theme, settings.xLabel, settings.yLabel, settings.zLabel, settings.isPi]);
    const isMoved = frameKey !== this.frameKey;
    this.box = box;
    if (isMoved) {
      this.frameKey = frameKey;
      const spans = [box.x, box.y, box.z];
      this.cube.scale.set(...(spans.map(([a, b]) => 2 / (b - a)) as [number, number, number]));
      this.cube.position.set(...(spans.map(([a, b]) => -(a + b) / (b - a)) as [number, number, number]));
      this.renderer.setClearColor(GROUNDS[settings.theme].paper);
      this.layFrame(frameOf(box, settings), settings);
    }
    const kept = new Set(layers.map((l) => l.id));
    for (const [id, held] of this.held) if (!kept.has(id)) {
      this.release(held.inside, held.outside);
      this.held.delete(id);
    }
    for (const layer of layers) this.put(layer, isMoved, settings);
  }
  private put(layer: Layer, isMoved: boolean, settings: GraphSettings): void {
    const look = JSON.stringify([layer.color, layer.style, layer.isSelected, settings.theme]);
    const shape = JSON.stringify([layer.marks.map((m) => m.at), layer.shapes, layer.joined.length]);
    const before = this.held.get(layer.id);
    if (before && !isMoved && before.space === layer.space && before.look === look && before.shape === shape) {
      before.layer = layer;
      return;
    }
    if (before) this.release(before.inside, before.outside);
    const held: Held = { layer, space: layer.space, shape, look, inside: new Group(), outside: new Group() };
    const { style, color } = layer;
    const tint = new Color(color);
    const surface = () => new MeshStandardMaterial({
      color: tint, roughness: 0.7, metalness: 0, side: DoubleSide, opacity: style.opacity, transparent: style.opacity < 1, depthWrite: style.opacity >= 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      emissive: tint, emissiveIntensity: layer.isSelected ? 0.14 : 0,
    });
    for (const mesh of layer.space?.meshes ?? []) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
      geometry.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
      geometry.setIndex(new BufferAttribute(mesh.indices, 1));
      held.inside.add(named(new Mesh(geometry, surface()), layer.id));
      if (mesh.wires.length > 0) {
        const lines = new BufferGeometry();
        lines.setAttribute("position", new BufferAttribute(mesh.wires, 3));
        held.inside.add(new LineSegments(lines, new LineBasicMaterial({ color: settings.theme === "light" ? 0xffffff : 0x000000, transparent: true, opacity: 0.28 * style.opacity })));
      }
    }
    const parts = solidish(layer, this.box);
    const runs = [...(layer.space?.curves ?? []).map(pairsOf), ...parts.lines.map((run) => pairsOf(run.flat()))];
    if (runs.some((run) => run.length > 0)) held.inside.add(named(this.wideLine(runs, color, style.width + 0.5 + (layer.isSelected ? 1 : 0), style.opacity), layer.id));
    for (const corners of parts.faces) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(corners.slice(2).flatMap((c, i) => [...corners[0]!, ...corners[i + 1]!, ...c])), 3));
      geometry.computeVertexNormals();
      const material = surface();
      [material.opacity, material.transparent, material.depthWrite] = [style.opacity * Math.max(0.3, style.fill), true, false];
      held.inside.add(named(new Mesh(geometry, material), layer.id));
    }
    for (const { c, r } of parts.balls) {
      const ball = named(new Mesh(new SphereGeometry(r, 64, 40), surface()), layer.id);
      ball.position.set(...c);
      held.inside.add(ball);
    }
    for (const { from, to } of parts.arrows) {
      const [a, b] = [this.toCube(from), this.toCube(to)];
      const way = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const long = Math.min(way.length() * 0.5, 0.09 + style.width * 0.008);
      if (long < 1e-6) continue;
      const head = named(new Mesh(new ConeGeometry(long * 0.34, long, 24), surface()), layer.id);
      way.normalize();
      head.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), way);
      head.position.set(...b).addScaledVector(way, -long / 2);
      held.outside.add(head);
    }
    if (parts.points.length > 0) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(parts.points.flat()), 3));
      held.inside.add(named(new Points(geometry, new PointsMaterial({ color: tint, size: (style.size + 3 + (layer.isSelected ? 2 : 0)) * this.renderer.getPixelRatio(), sizeAttenuation: false, map: this.disc, alphaTest: 0.5, transparent: true, opacity: style.opacity })), layer.id));
    }
    this.cube.add(held.inside);
    this.straight.add(held.outside);
    this.held.set(layer.id, held);
  }
  private toCube(p: P3): P3 {
    return [this.box.x, this.box.y, this.box.z].map(([a, b], i) => (2 * p[i]! - a - b) / (b - a)) as unknown as P3;
  }
  private wideLine(runs: readonly Float32Array[], color: string, width: number, opacity: number): LineSegments2 {
    const all = new Float32Array(runs.reduce((n, run) => n + run.length, 0));
    let at = 0;
    for (const run of runs) {
      all.set(run, at);
      at += run.length;
    }
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(all);
    const material = new LineMaterial({ color: new Color(color).getHex(), linewidth: width, transparent: opacity < 1, opacity });
    material.resolution.set(this.size.width, this.size.height);
    this.wide.add(material);
    const line = new LineSegments2(geometry, material);
    line.frustumCulled = false;
    return line;
  }
  private layFrame(frame: Frame, settings: GraphSettings): void {
    this.release(this.frame);
    this.world.add(this.frame);
    this.frame.scale.copy(this.cube.scale);
    this.frame.position.copy(this.cube.position);
    const ground = GROUNDS[settings.theme];
    const thin = (runs: P3[][], color: string, opacity: number) => {
      if (runs.length === 0) return;
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(runs.flat(2)), 3));
      this.frame.add(new LineSegments(geometry, new LineBasicMaterial({ color, transparent: true, opacity })));
    };
    thin(frame.minor, ground.axis, 0.34);
    thin(frame.edges, ground.axis, 0.26);
    if (frame.axes.length > 0) this.frame.add(this.wideLine(frame.axes.map((run) => pairsOf(run.flat())), ground.axis, 1.6, 1));
    this.labels = frame.labels;
  }
  private release(...groups: Group[]): void {
    for (const group of groups) {
      group.traverse((object: Object3D) => {
        const { geometry, material } = object as Partial<Mesh>;
        geometry?.dispose();
        for (const one of [material].flat() as (Material | undefined)[]) {
          if (one instanceof LineMaterial) this.wide.delete(one);
          one?.dispose();
        }
      });
      group.clear();
      group.removeFromParent();
    }
  }

  // ------------------------------------------------------------ the camera

  private cameraFor(view: SpaceView): Camera {
    const sight = sightOf(view);
    const { width, height } = this.size;
    // Whichever way round the window is, the cube fits across it.
    const fit = Math.max(1, height / width);
    const camera = view.isFlat ? this.flat : this.near;
    if (view.isFlat) {
      const half = sight.half * fit;
      [this.flat.top, this.flat.bottom, this.flat.right, this.flat.left] = [half, -half, (half * width) / height, (-half * width) / height];
    } else {
      this.near.aspect = width / height;
      this.near.fov = (2 * Math.atan(Math.tan((FIELD * Math.PI) / 360) * fit) * 180) / Math.PI;
      this.near.near = Math.max(0.005, sight.distance / 200);
      this.near.far = sight.distance + 60;
    }
    camera.position.set(...sight.eye);
    camera.up.set(...sight.up);
    camera.lookAt(...sight.target);
    (view.isFlat ? this.flat : this.near).updateProjectionMatrix();
    camera.updateMatrixWorld();
    // Light comes over the left shoulder, so that every side that is seen has some shape to it.
    this.sun.position.set(...(sight.eye.map((v, i) => v + sight.up[i]! * sight.distance * 0.7 - sight.right[i]! * sight.distance * 0.5) as [number, number, number]));
    return camera;
  }
  render(view: SpaceView): void {
    this.renderer.render(this.world, this.cameraFor(view));
  }
  /** What is under the pointer, and where on it, in the graph's own numbers. */
  hit(px: number, py: number, view: SpaceView): { id: string; at: P3 } | null {
    const camera = this.cameraFor(view);
    const caster = new Raycaster();
    caster.params.Points.threshold = 0.05 / view.zoom;
    caster.params.Line2 = { threshold: 8 };
    caster.setFromCamera(new Vector2((px / this.size.width) * 2 - 1, 1 - (py / this.size.height) * 2), camera);
    const [first] = caster.intersectObjects([this.cube, this.straight], true).filter(({ object }) => object.userData.id !== undefined);
    if (!first) return null;
    const p = this.cube.worldToLocal(first.point.clone());
    return { id: String(first.object.userData.id), at: [p.x, p.y, p.z] };
  }
  /** What it is holding on to, so that leaks can be looked for. */
  get inMemory(): number {
    return this.renderer.info.memory.geometries;
  }
  dispose(): void {
    for (const { inside, outside } of this.held.values()) this.release(inside, outside);
    this.held.clear();
    this.release(this.frame);
    this.disc.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

function named<T extends Object3D>(object: T, id: string): T {
  object.userData.id = id;
  return object;
}
/** A run of points as the pairs of ends that separate lines are drawn from. */
function pairsOf(run: ArrayLike<number>): Float32Array {
  const count = Math.max(0, run.length / 3 - 1);
  const out = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) for (let k = 0; k < 6; k += 1) out[6 * i + k] = run[3 * i + k]!;
  return out;
}
/** Points are round, which the graphics card needs to be shown. */
function discTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [64, 64];
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.beginPath();
  pen.arc(32, 32, 30, 0, 2 * Math.PI);
  pen.fill();
  return new CanvasTexture(canvas);
}
