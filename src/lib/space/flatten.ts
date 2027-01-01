import type { Camera, Vector } from "@/lib/notebook/figures";
import type { Lit, Scene, SceneItem, Spot } from "@/lib/visualisation/scene";
import { lightFrom, projector } from "./camera";
import { cross, dot, subtract, unit } from "./geometry";
import { settled, settledLabels, type SpaceScene } from "./space-scene";

/**
 * Draws a three-dimensional scene flat, far things first. Used where WebGL
 * isn't available, for earlier versions, and to put labels on any picture.
 */
export function flatten(scene: SpaceScene, camera: Camera, width: number, height: number, label: string): Scene {
  const space = settled(scene);
  const project = projector(camera, width, height);
  const light = lightFrom(camera);
  const pieces: { depth: number; item: SceneItem }[] = [];
  const spots = (points: Vector[]) => points.map(project);
  for (const { mesh, color, opacity } of space.bodies) {
    const flat = spots(mesh.points);
    for (const [a, b, c] of mesh.triangles) {
      const corners = [flat[a]!, flat[b]!, flat[c]!];
      const lines: Spot[][] = [corners.map(({ x, y }) => [x, y])];
      const normal = unit(cross(subtract(mesh.points[b]!, mesh.points[a]!), subtract(mesh.points[c]!, mesh.points[a]!)));
      const lit = litBy(color, Math.abs(dot(normal, light)));
      const fill = shade(lit);
      const depth = (corners[0]!.depth + corners[1]!.depth + corners[2]!.depth) / 3;
      pieces.push({ depth, item: { kind: "path", lines, closed: true, fill, lit, fillOpacity: opacity, ...(opacity === 1 ? { stroke: fill, strokeWidth: 0.6 } : {}) } });
    }
  }
  // Nudged forward, so an edge shows on the faces it belongs to but not through the ones in front.
  const nudge = space.bounds.radius * 0.03;
  for (const { points, color, width: strokeWidth, onTop } of space.lines) {
    const flat = spots(points);
    for (let i = 0; i + 1 < flat.length; i += 1) {
      const [p, q] = [flat[i]!, flat[i + 1]!];
      // Long lines are split, so that each part is hidden or not by itself.
      const parts = points.length > 2 ? 1 : 16;
      for (let k = 0; k < parts; k += 1) {
        const at = (t: number): Spot => [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t];
        const depth = p.depth + (q.depth - p.depth) * ((k + 0.5) / parts);
        pieces.push({ depth: onTop ? 0 : depth - nudge, item: { kind: "path", lines: [[at(k / parts), at((k + 1) / parts)]], stroke: color, strokeWidth } });
      }
    }
  }
  const items = pieces.sort((a, b) => b.depth - a.depth).map((piece) => piece.item);
  return { width, height, label, items: [...items, ...labelItems(space, camera, width, height)] };
}

export function labelItems(space: SpaceScene, camera: Camera, width: number, height: number): SceneItem[] {
  const project = projector(camera, width, height);
  return settledLabels(space).flatMap(({ at, text, color }): SceneItem[] => {
    const { x, y } = project(at);
    // Left out if it would be cut off at the edge.
    return x < 0 || y < 12 || x + 6 + text.length * 6 > width || y > height ? [] : [{ kind: "text", x: x + 4, y: y - 4, text, size: 11, color, halo: true }];
  });
}

/** Between a dark and a light tint of a colour, by how squarely it faces the light. */
function litBy(color: string, facing: number): Lit {
  const amount = 0.5 + 0.62 * facing;
  return amount <= 1 ? { color, mix: "black", share: 1 - amount } : { color, mix: "white", share: Math.min(1, (amount - 1) * 1.6) };
}

export function shade({ color, mix, share }: Lit): string {
  const target = mix === "black" ? 0 : 255;
  return `#${[1, 3, 5].map((i) => {
    const channel = parseInt(color.slice(i, i + 2), 16);
    return Math.round(channel + (target - channel) * share).toString(16).padStart(2, "0");
  }).join("")}`;
}
