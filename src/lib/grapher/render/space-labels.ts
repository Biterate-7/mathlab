import { GROUNDS } from "../project/colors";
import type { SpaceView } from "../project/model";
import { layersOf } from "../runtime/layers";
import type { Session } from "../runtime/session";
import type { Pen } from "./pen";
import { fontOf, writeOver } from "./plane";
import { project, sightOf, type P3 } from "./space-camera";
import type { SpacePainter } from "./space-painter";
import { boxOf, in3, isInBox } from "./space-scene";

/** The numbers along the axes and the names of things, drawn flat over the 3D picture. */
export function paintLabels(pen: Pen, painter: Pick<SpacePainter, "labels" | "size">, session: Session, view: SpaceView): void {
  const { settings } = session.store.graph;
  const ground = GROUNDS[settings.theme];
  const sight = sightOf(view);
  const box = boxOf(view);
  const toCube = (p: P3): P3 => [box.x, box.y, box.z].map(([a, b], i) => (2 * p[i]! - a - b) / (b - a)) as unknown as P3;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  for (const { at, text, isName } of painter.labels) {
    const p = project(toCube(at), sight, view.isFlat, painter.size);
    if (!p) continue;
    if (isName) writeOver(pen, text, p.x, p.y, ground, 15 * settings.textSize, "600");
    else {
      pen.font = fontOf(11 * settings.textSize);
      pen.strokeStyle = ground.halo;
      pen.lineWidth = 3;
      pen.fillStyle = ground.text;
      pen.strokeText(text, p.x + 9, p.y + 9);
      pen.fillText(text, p.x + 9, p.y + 9);
    }
  }
  pen.textAlign = "left";
  for (const layer of layersOf(session)) {
    if (!layer.label) continue;
    const shape = layer.shapes[0];
    const at = layer.marks[0]?.at ?? (shape && ("c" in shape ? shape.c : "pts" in shape ? shape.pts[0] : shape.b));
    if (!at || !isInBox(in3(at), box)) continue;
    const p = project(toCube(in3(at)), sight, view.isFlat, painter.size);
    if (p) writeOver(pen, layer.label, p.x + 11, p.y - 12, ground, 13 * settings.textSize);
  }
}
