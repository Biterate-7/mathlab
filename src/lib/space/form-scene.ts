import { build, placeIn, type Built } from "@/lib/form/build";
import type { FormPath } from "@/lib/form/read";
import type { Form, Vector } from "@/lib/notebook/figures";
import { PALETTE } from "@/lib/visualisation/scene";
import type { Mesh } from "./geometry";
import { edgesOf, surroundings, type SpaceScene } from "./space-scene";

/** A drawn shape with the paths it is made from. Null if the paths don’t suit what is to be made of them. */
export function formScene(figure: Form, paths: FormPath[]): { scene: SpaceScene; built: Built } {
  const built = build(figure, paths);
  const { mesh, lines } = built;
  const drawn: Mesh = mesh ?? { points: lines.flat(), triangles: [], wires: [] };
  const around = surroundings(figure, drawn, { turnedUp: figure.made === "revolve", placement: figure.placement });
  const scene: SpaceScene = { bodies: mesh ? [{ id: "form", mesh, color: PALETTE.blue, opacity: figure.made === "tube" ? 1 : 0.86 }] : [], ...around, lines: [...around.lines], whole: drawn, placement: figure.placement };
  if (mesh) scene.lines.push(...edgesOf(mesh, figure.showEdges, PALETTE.edge));
  // Drawn over the shape, since they are what it is made from.
  if (figure.made !== "tube") scene.lines.push(...lines.map((points) => ({ points, color: PALETTE.green, width: 3, onTop: true })));
  if (figure.made === "revolve") scene.lines.push({ points: axisOf(figure, paths), color: PALETTE.green, width: 1.4 });
  return { scene, built };
}

/** The part of the axis beside the profile. */
function axisOf(figure: Form, paths: FormPath[]): Vector[] {
  const { lines } = build({ ...figure, made: "revolve", angle: 0 }, paths);
  const along = lines.flat().map((p) => (figure.axis === "y" ? p[2] : p[0]));
  const place = placeIn(figure, 0, 1);
  return [Math.min(...along), Math.max(...along)].map((v) => place(figure.axis === "y" ? [0, v] : [v, 0]));
}
