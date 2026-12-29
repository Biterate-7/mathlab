import { Editor, type Host, type Press } from "@/lib/diagram/editor";
import { resolve, type Shown } from "@/lib/diagram/resolve";
import type { Pt } from "@/lib/diagram/geometry";
import { newDiagram, type Diagram, type DiagramObject, type Parts } from "@/lib/diagram/model";
import { measuresOf } from "@/lib/diagram/measure";

export const none: Parts = { objects: [], constraints: [] };
export const shownIn = (parts: Parts, id: string): Shown => {
  const shown = resolve(parts.objects).get(id);
  if (!shown) throw new Error(`${id} isn't there`);
  return shown;
};
export const at = (parts: Parts, id: string): Pt => {
  const shown = shownIn(parts, id);
  if (shown.kind !== "point") throw new Error(`${id} isn't a point`);
  return shown.at;
};
export const corners = (parts: Parts, id: string): readonly Pt[] => {
  const shown = shownIn(parts, id);
  if (shown.kind !== "polygon") throw new Error(`${id} isn't a polygon`);
  return shown.points;
};
export const measured = (parts: Parts, id: string, part: string): number => {
  const measure = measuresOf(parts, resolve(parts.objects), id).find((m) => m.part === part);
  if (!measure) throw new Error(`${id} has no ${part}`);
  return measure.value;
};

/** An editor on a diagram that is only in memory, with its history, driven by places on the plane. */
export function drawing(start: Partial<Diagram> = {}) {
  let diagram: Diagram = { ...newDiagram(), ...start };
  const [done, undone]: [Diagram[], Diagram[]] = [[], []];
  const labels: string[] = [];
  const host: Host = {
    read: () => diagram,
    write: (label, change) => {
      done.push(diagram);
      undone.length = 0;
      labels.push(label);
      diagram = { ...diagram, ...change };
    },
    look: (view) => { diagram = { ...diagram, view }; },
    undo: () => {
      const last = done.pop();
      if (!last) return;
      undone.push(diagram);
      diagram = last;
    },
    redo: () => {
      const next = undone.pop();
      if (!next) return;
      done.push(diagram);
      diagram = next;
    },
  };
  const editor = new Editor(host);
  const press = ([x, y]: Pt, more: Partial<Press> = {}): Press => ({ at: [x * diagram.view.scale, -y * diagram.view.scale], pointer: "mouse", ...more });
  const click = (p: Pt, more: Partial<Press> = {}) => {
    editor.move(press(p, more));
    editor.down(press(p, more));
    editor.up(press(p, more));
  };
  const drag = (from: Pt, to: Pt, more: Partial<Press> = {}) => {
    editor.move(press(from, more));
    editor.down(press(from, more));
    for (let i = 1; i <= 8; i += 1) editor.move(press([from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8], more));
    editor.up(press(to, more));
  };
  const ink = (path: readonly Pt[]) => {
    editor.use("pen");
    editor.down(press(path[0]!));
    for (const p of path.slice(1)) editor.move(press(p));
    editor.up(press(path.at(-1)!));
  };
  return {
    editor, click, drag, ink, press, labels,
    get diagram() { return diagram; },
    get kinds() { return diagram.objects.filter((o) => o.kind !== "point").map((o) => o.kind); },
    last: <K extends DiagramObject["kind"]>(kind: K) => diagram.objects.findLast((o): o is Extract<DiagramObject, { kind: K }> => o.kind === kind)!,
    named: (name: string) => diagram.objects.find((o) => o.name === name)!,
  };
}

/** A hand's wavering line through some corners. The waver is the same every time. */
export function shaky(path: readonly Pt[], waver = 0.04, step = 0.12): Pt[] {
  const dots: Pt[] = [];
  let n = 0;
  path.slice(1).forEach((b, i) => {
    const a = path[i]!;
    const count = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < count; k += 1) {
      const t = k / count;
      n += 1;
      dots.push([a[0] + (b[0] - a[0]) * t + waver * Math.sin(n * 0.7) * Math.cos(n * 0.31), a[1] + (b[1] - a[1]) * t + waver * Math.sin(n * 0.53 + 1)]);
    }
  });
  dots.push(path.at(-1)!);
  return dots;
}
export const round = (c: Pt, rx: number, ry = rx, from = 0, by = 2 * Math.PI, count = 60): Pt[] => Array.from({ length: count + 1 }, (_, i) => [c[0] + rx * Math.cos(from + (by * i) / count), c[1] + ry * Math.sin(from + (by * i) / count)]);
