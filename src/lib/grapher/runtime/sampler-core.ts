import { Engine, type LineInput, type Options } from "../engine/engine";
import { TooSlow, withLimit } from "../engine/guard";
import { isSampled } from "../engine/plots";
import type { Window } from "../sampling/curve";
import { drawn, findingsOf, type Drawn, type Findings } from "../sampling/draw";
import { drawnInSpace, type Box, type DrawnInSpace } from "../sampling/space";

/** What the page asks for. Only lines that changed are sent, with the order of all of them. */
export interface SampleRequest {
  serial: number;
  changed: LineInput[];
  order: string[];
  options: Options;
  /** What to draw, most wanted first. */
  ids: string[];
  window: Window;
  box: Box | null;
  find: { id: string; others: string[]; window: Window } | null;
  /** Integrals the algebra system has found since the last request. */
  learned: [string, string | null][];
}
export type SampleReply =
  | { kind: "ready" }
  | { kind: "drawing"; serial: number; id: string }
  | { kind: "drawn"; serial: number; id: string; window: Window; drawn: Drawn }
  | { kind: "space"; serial: number; id: string; drawn: DrawnInSpace }
  | { kind: "failed"; serial: number; id: string; message: string }
  | { kind: "found"; serial: number; id: string; findings: Findings }
  | { kind: "done"; serial: number };

/** How long one line may take to draw. */
const PATIENCE = 2500;

/**
 * Draws lines for the page, one at a time, and drops what it is doing as soon as
 * something newer is wanted. It keeps a copy of the engine, so that only what
 * changed has to be sent across.
 */
export class SamplerCore {
  private readonly engine = new Engine();
  private readonly inputs = new Map<string, LineInput>();
  private readonly keys = new Map<string, string>();
  private latest = 0;

  constructor(private readonly post: (reply: SampleReply) => void, private readonly pause: () => Promise<void> = () => Promise.resolve()) {}

  async handle(request: SampleRequest): Promise<void> {
    const { serial, changed, order, options, ids, window, box, find, learned } = request;
    this.latest = serial;
    for (const [key, result] of learned) this.engine.learn(key, result);
    for (const input of changed) this.inputs.set(input.id, input);
    const wanted = new Set(order);
    for (const id of [...this.inputs.keys()]) if (!wanted.has(id)) {
      this.inputs.delete(id);
      this.keys.delete(id);
    }
    this.engine.update(order.map((id) => this.inputs.get(id)).filter((input) => input !== undefined), options);

    const place = box ? JSON.stringify(box) : JSON.stringify(window);
    for (const id of ids) {
      const statement = this.engine.statement(id);
      if (!statement || statement.problem || !statement.plots.some(isSampled)) continue;
      const key = `${statement.version}/${place}`;
      if (this.keys.get(id) === key) continue;
      // A newer request may have come in meanwhile. What is left of this one is then no longer wanted.
      await this.pause();
      if (this.latest !== serial) return;
      this.post({ kind: "drawing", serial, id });
      try {
        withLimit(PATIENCE, () => {
          if (box) this.post({ kind: "space", serial, id, drawn: drawnInSpace(statement, box, options.degrees) });
          else this.post({ kind: "drawn", serial, id, window, drawn: drawn(statement, window, options.degrees) });
        });
        this.keys.set(id, key);
      } catch (error) {
        this.keys.set(id, key);
        this.post({ kind: "failed", serial, id, message: error instanceof TooSlow ? "This takes too long to draw. Zooming in may help." : "This can’t be drawn." });
      }
    }
    if (find && !box) {
      await this.pause();
      if (this.latest !== serial) return;
      try {
        withLimit(PATIENCE, () => this.post({ kind: "found", serial, id: find.id, findings: findingsOf(this.engine, find.id, find.others, find.window) }));
      } catch {
        this.post({ kind: "found", serial, id: find.id, findings: { features: [], asymptotes: [], stretches: [] } });
      }
    }
    this.post({ kind: "done", serial });
  }
}

/** The memory a reply can hand over instead of copying. */
export function handovers(reply: SampleReply): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const add = (view: ArrayBufferView) => buffers.add(view.buffer as ArrayBuffer);
  if (reply.kind === "drawn") {
    for (const stroke of reply.drawn.strokes) {
      add(stroke.points);
      add(stroke.at);
    }
    for (const fill of reply.drawn.fills) fill.loops.forEach(add);
  }
  if (reply.kind === "space") {
    for (const mesh of reply.drawn.meshes) [mesh.positions, mesh.normals, mesh.indices, mesh.wires].forEach(add);
    for (const curve of reply.drawn.curves) add(curve);
  }
  return [...buffers];
}
