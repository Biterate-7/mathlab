import type { Scene } from "@/lib/visualisation/scene";
import { clearWays, drawGrid, drawObject, labelItem, labelsOf, marksOf, windowOf } from "./draw";
import { describeDiagram, seenIn } from "./describe";
import { boundsOfAll } from "./edit";
import type { Diagram } from "./model";
import { resolve } from "./resolve";

/** A diagram as it is on paper and in earlier versions: as it was last looked at, or further out if part of it was out of view. */
export function diagramScene(diagram: Diagram, width: number, height: number): Scene {
  const resolved = resolve(diagram.objects);
  const objects = seenIn(diagram.objects);
  const { view, settings } = diagram;
  // It was last seen on a page that is wider than the drawing is here.
  const usual = view.scale * 0.8;
  let [{ x, y }, scale] = [view, usual];
  const box = boundsOfAll(resolved, objects.filter((object) => object.kind !== "curve").map((object) => object.id));
  if (box) {
    const seen = windowOf({ x, y, scale }, width - 48, height - 48);
    if (box.left < seen.left || box.right > seen.right || box.bottom < seen.bottom || box.top > seen.top) {
      scale = Math.min(usual, (width - 64) / Math.max(1e-9, box.right - box.left), (height - 64) / Math.max(1e-9, box.top - box.bottom));
      [x, y] = [(box.left + box.right) / 2, (box.bottom + box.top) / 2];
    }
  }
  const reach = windowOf({ x, y, scale }, width, height);
  const setting = { scale, settings, parts: diagram, resolved, marks: marksOf(diagram), reach };
  const ways = clearWays(diagram, resolved);
  const points = objects.filter((object) => object.kind === "point");
  const others = objects.filter((object) => object.kind !== "point");
  const items = [
    ...drawGrid(reach, scale, settings),
    ...[...others, ...points].flatMap((object) => drawObject(object, setting)),
    ...objects.flatMap((object) => labelsOf(object, setting, ways).map(labelItem)),
  ];
  const [dx, dy] = [width / 2 - x * scale, height / 2 + y * scale];
  return {
    width, height, label: describeDiagram(diagram),
    items: items.map((item) => (item.kind === "path" ? { ...item, lines: item.lines.map((line) => line.map(([a, b]): [number, number] => [a + dx, b + dy])) } : { ...item, x: item.x + dx, y: item.y + dy })),
  };
}
