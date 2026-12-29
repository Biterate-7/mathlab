import { idIn, isModel, needs, sideIn, type Branch, type Constraint, type Diagram, type DiagramObject, type Model, type Parts } from "./model";
import { rounded } from "./numbers";

/** What things on a diagram are called. It needs nothing else, since it is loaded with every page. */

export const findIn = (parts: Pick<Parts, "objects">, id: string): DiagramObject | undefined => parts.objects.find((object) => object.id === id);

/** The objects that can be seen. The corners of a hidden shape go with it, unless something else that is there uses them. */
export function seenIn(objects: readonly DiagramObject[]): readonly DiagramObject[] {
  if (!objects.some((object) => object.isHidden)) return objects;
  const others = objects.filter((object) => object.kind !== "point");
  const used = new Set(others.filter((object) => !object.isHidden).flatMap(needs));
  const left = new Set(others.filter((object) => object.isHidden).flatMap(needs).filter((id) => !used.has(id)));
  return objects.filter((object) => !object.isHidden && !(object.kind === "point" && !object.isDot && left.has(object.id)));
}

/** What an object is called in words: "triangle ABC", "segment AB", "circle c". */
export function titleOf(parts: Pick<Parts, "objects">, object: DiagramObject): string {
  const names = (ids: readonly string[]) => ids.map((id) => findIn(parts, id)?.name ?? "").join("");
  if (object.name) return object.kind === "point" ? `point ${object.name}` : `${kindName(parts, object)} ${object.name}`;
  switch (object.kind) {
    case "polygon": return `${kindName(parts, object)} ${names(object.points)}`.trim();
    case "arc": return `${kindName(parts, object)} ${names(object.of)}`.trim();
    case "line": return `${kindName(parts, object)} ${object.course.by === "points" ? names(object.course.of) : ""}`.trim();
    case "circle": return `circle ${names([object.centre])}`.trim();
    case "angle": return `angle ${names(object.of)}`.trim();
    case "image": case "partition": {
      const of = findIn(parts, object.of);
      if (!of) return kindName(parts, object);
      // A second image, and the image of an image, are known by their letters: A′B′C′.
      if (object.kind === "image" && object.primes > 1) return `image ${imageNames(parts, object).join("")}`.trim();
      const letters = of.kind === "image" ? imageNames(parts, of).join("") : "";
      return `${object.kind === "image" ? "image" : "parts"} of ${letters || titleOf(parts, of)}`;
    }
    default: return kindName(parts, object);
  }
}
const KIND_NAMES: Partial<Record<DiagramObject["kind"], string>> = {
  stroke: "drawing", "area-model": "area model", "number-line": "number line", venn: "Venn diagram", "two-way-table": "two-way table", bars: "bar model", tree: "probability tree", curve: "graph", region: "shaded region", partition: "parts",
};
const SIDED = ["triangle", "quadrilateral", "pentagon", "hexagon", "heptagon", "octagon"];
export function kindName(parts: Pick<Parts, "objects"> & Partial<Parts>, object: DiagramObject): string {
  if (object.kind === "polygon") {
    const shape = parts.constraints?.find((c) => c.kind === "shape" && c.of === object.id);
    if (shape?.kind === "shape" && shape.shape !== "regular") return shape.shape;
    return `${shape && object.points.length > 3 ? "regular " : ""}${SIDED[object.points.length - 3] ?? `${object.points.length}-sided shape`}`;
  }
  if (object.kind === "line") return object.extent;
  if (object.kind === "arc") return object.form;
  return KIND_NAMES[object.kind] ?? object.kind;
}

/** What the corners of an image are called: A′ where the corner it came from is A. */
export function imageNames(parts: Pick<Parts, "objects">, image: DiagramObject): string[] {
  if (image.kind !== "image") return [];
  const of = findIn(parts, image.of);
  const names = !of ? [] : of.kind === "polygon" ? of.points : of.kind === "point" ? [of.id] : of.kind === "line" && of.course.by === "points" ? of.course.of : of.kind === "circle" ? [of.centre] : [];
  const before = of?.kind === "image" ? imageNames(parts, of) : names.map((id) => findIn(parts, id)?.name ?? "");
  return before.map((name) => (name && name + "′".repeat(image.primes)));
}

/** What a side or a line is called for short: AB. */
export function shortName(parts: Pick<Parts, "objects">, ref: string): string {
  const object = findIn(parts, idIn(ref));
  if (!object) return "";
  const letters = (ids: readonly string[]) => ids.map((id) => findIn(parts, id)?.name ?? "").join("");
  const n = sideIn(ref);
  if (n !== null && object.kind === "polygon") return letters([object.points[n]!, object.points[(n + 1) % object.points.length]!]) || `side ${n + 1}`;
  if (n !== null) {
    const names = imageNames(parts, object);
    return `${names[n] ?? ""}${names[(n + 1) % Math.max(1, names.length)] ?? ""}` || `side ${n + 1}`;
  }
  if (object.kind === "line" && object.course.by === "points") return letters(object.course.of) || titleOf(parts, object);
  return titleOf(parts, object);
}

const SHAPED: Record<string, string> = { parallelogram: "Stays a parallelogram", rectangle: "Stays a rectangle", rhombus: "Stays a rhombus", square: "Stays a square", regular: "Stays regular" };
/** Something that has to stay true, in a few letters: AB = CD. */
export function relationText(parts: Parts, constraint: Constraint): string {
  const name = (ref: string) => shortName(parts, ref);
  const value = "value" in constraint ? rounded(constraint.value, 4) : "";
  switch (constraint.kind) {
    case "shape": return SHAPED[constraint.shape]!;
    case "equal": return `${name(constraint.of[0])} = ${name(constraint.of[1])}`;
    case "parallel": return `${name(constraint.of[0])} is parallel to ${name(constraint.of[1])}`;
    case "perpendicular": return `${name(constraint.of[0])} is perpendicular to ${name(constraint.of[1])}`;
    case "horizontal": case "vertical": return `${name(constraint.of)} is ${constraint.kind}`;
    case "length": return `${name(constraint.of)} = ${value}`;
    case "radius": return `Radius = ${value}`;
    case "angle": return `∠${constraint.of.map((id) => findIn(parts, id)?.name ?? "").join("")} = ${value}°`;
  }
}

/** Every way through a probability tree, by the names of its outcomes. */
const pathsOf = (branches: readonly Branch[], before: readonly string[] = []): string[] =>
  branches.flatMap((branch) => (branch.next.length > 0 ? pathsOf(branch.next, [...before, branch.text]) : [[...before, branch.text].filter(Boolean).join(" then ")]));

/** What a model says, for someone who can’t see it. */
function describeModel(model: Model): string {
  switch (model.kind) {
    case "bars": return `bar model of ${model.rows.map((row, i) => `${row.label || `bar ${i + 1}`} with ${row.parts.length === 1 ? "one part" : `${row.parts.length} parts`}`).join(", ")}`;
    case "area-model": return `area model with sides ${model.columns.map((c) => c.text).filter(Boolean).join(" + ") || model.columns.length} and ${model.rows.map((r) => r.text).filter(Boolean).join(" + ") || model.rows.length}`;
    case "number-line": return `number line from ${rounded(model.from, 4)} to ${rounded(model.to, 4)}`;
    case "venn": return `Venn diagram of ${model.sets.filter(Boolean).join(", ")}`;
    case "two-way-table": return `two-way table of ${model.rows.length} rows and ${model.columns.length} columns`;
    case "tree": return `probability tree with ${pathsOf(model.branches).join("; ")}`;
  }
}

/** What a diagram shows, for someone who can’t see it. */
export function describeDiagram(diagram: Pick<Diagram, "objects" | "constraints" | "title">): string {
  const shown = seenIn(diagram.objects).filter((object) => object.kind !== "point" || object.isDot);
  const named = shown.slice(0, 8).map((object) => (isModel(object) ? describeModel(object) : object.kind === "text" ? `“${object.text.slice(0, 60)}”` : titleOf(diagram, object)));
  const more = shown.length > 8 ? ` and ${shown.length - 8} more` : "";
  return `${diagram.title || "Diagram"}${named.length > 0 ? `: ${named.join(", ")}${more}` : ", empty"}`;
}

/** How many of each thing there are, for the list of what changed: "2 triangles and a circle". */
export function countOf(diagram: Pick<Diagram, "objects" | "constraints">): Map<string, number> {
  const counts = new Map<string, number>();
  for (const object of diagram.objects) {
    if (object.kind === "point" && !object.isDot) continue;
    const name = kindName(diagram, object);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}
