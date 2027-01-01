import { describe, expect, it } from "vitest";
import { Engine } from "@/lib/grapher/engine/engine";
import { drawnInSpace, throughBox, type Box, type Mesh } from "@/lib/grapher/sampling/space";

const box: Box = { x: [-6, 6], y: [-6, 6], z: [-6, 6] };
function draw(latex: string, at = box, fields = {}) {
  const engine = new Engine();
  engine.update([{ id: "a", kind: "line", latex, fields }], { dimension: 3, degrees: false, complex: false, seed: 1 });
  const statement = engine.statement("a")!;
  expect(statement.problem).toBeNull();
  return drawnInSpace(statement, at, false);
}
const points = ({ positions, indices }: Mesh): [number, number, number][] => [...indices].map((i) => [positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!]);
function area(mesh: Mesh): number {
  const p = points(mesh);
  let sum = 0;
  for (let i = 0; i < p.length; i += 3) {
    const [a, b, c] = [p[i]!, p[i + 1]!, p[i + 2]!];
    const [u, v] = [b.map((x, k) => x - a[k]!), c.map((x, k) => x - a[k]!)];
    sum += Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
  }
  return sum;
}

describe("surfaces z = f(x, y)", () => {
  it("lie where the function says, cut off at the top of the box", () => {
    const { meshes: [mesh] } = draw("z=x^2+y^2");
    for (const [x, y, z] of points(mesh!)) {
      expect(z).toBeLessThanOrEqual(6.0001);
      expect(Math.abs(z - x * x - y * y)).toBeLessThan(0.03);
    }
    // The area of a paraboloid up to a height h is π/6 ((4h + 1)^1.5 − 1).
    expect(area(mesh!)).toBeCloseTo((Math.PI / 6) * (25 ** 1.5 - 1), 0);
  });
  it("end where the function does", () => {
    const { meshes: [mesh] } = draw("z=\\sqrt{25-x^2-y^2}");
    const flat = Math.min(...points(mesh!).map((p) => p[2]));
    expect(flat).toBeLessThan(0.05);
    expect(Math.abs(area(mesh!) - 2 * Math.PI * 25)).toBeLessThan(1.5);
  });
  it("are left open where they jump", () => {
    const { meshes: [mesh] } = draw("z=\\frac{1}{x}");
    const p = points(mesh!);
    for (let i = 0; i < p.length; i += 3) {
      const heights = [p[i]![2], p[i + 1]![2], p[i + 2]![2]];
      expect(Math.min(...heights) < -0.1 && Math.max(...heights) > 0.1).toBe(false);
    }
  });
});

describe("surfaces given by an equation", () => {
  it("draws a sphere with every corner on it", () => {
    const { meshes: [mesh] } = draw("x^2+y^2+z^2=25");
    for (const p of points(mesh!)) expect(Math.abs(Math.hypot(...p) - 5)).toBeLessThan(1e-3);
    expect(Math.abs(area(mesh!) / (100 * Math.PI) - 1)).toBeLessThan(0.01);
  });
  it("draws a cylinder and a cone, cut cleanly by the box", () => {
    const cylinder = draw("x^2+y^2=4").meshes[0]!;
    expect(Math.abs(area(cylinder) / (4 * Math.PI * 12) - 1)).toBeLessThan(0.01);
    expect(Math.max(...points(cylinder).map((p) => p[2]))).toBeCloseTo(6, 4);
    const cone = draw("x^2+y^2=z^2").meshes[0]!;
    expect(Math.abs(area(cone) / (2 * Math.PI * 36 * Math.SQRT2) - 1)).toBeLessThan(0.02);
  });
  it("draws a plane", () => {
    const plane = draw("x+y+z=0", { x: [-1, 1], y: [-1, 1], z: [-1, 1] }).meshes[0]!;
    // A regular hexagon across a cube of side 2.
    expect(area(plane)).toBeCloseTo(3 * Math.sqrt(3), 2);
  });
});

describe("solids", () => {
  it("draws half a ball with a sharp rim", () => {
    const meshes = draw("x^2+y^2+z^2\\le25\\left\\{z\\ge0\\right\\}").meshes;
    const whole = meshes.reduce((sum, m) => sum + area(m), 0);
    expect(Math.abs(whole / (75 * Math.PI) - 1)).toBeLessThan(0.02);
  });
  it("fills in the faces where the box cuts it", () => {
    const meshes = draw("z\\le0", { x: [-1, 1], y: [-1, 1], z: [-1, 1] }).meshes;
    // Five faces of half a cube, and its lid.
    expect(meshes.reduce((sum, m) => sum + area(m), 0)).toBeCloseTo(4 + 4 + 8, 1);
  });
});

describe("curves and surfaces with letters", () => {
  it("draws a helix", () => {
    const { curves } = draw("\\left(\\cos t,\\sin t,\\frac{t}{5}\\right)", box, { from: "0", to: "4\\pi" });
    expect(curves).toHaveLength(1);
    const [c] = curves;
    expect([c![0], c![1], c![2]]).toEqual([1, 0, 0]);
    expect(c!.at(-1)).toBeCloseTo((4 * Math.PI) / 5, 5);
    for (let i = 0; i < c!.length; i += 3) expect(Math.hypot(c![i]!, c![i + 1]!)).toBeCloseTo(1, 5);
  });
  it("draws a torus", () => {
    const { meshes: [torus] } = draw("\\left(\\left(3+\\cos v\\right)\\cos u,\\left(3+\\cos v\\right)\\sin u,\\sin v\\right)", box, { from: "0", to: "2\\pi", from2: "0", to2: "2\\pi" });
    expect(Math.abs(area(torus!) / (4 * Math.PI ** 2 * 3) - 1)).toBeLessThan(0.01);
  });
});

it("cuts a straight line at the sides of the box", () => {
  expect(throughBox([0, 0, 0], [1, 1, 0], box, -Infinity, Infinity)).toEqual([[-6, -6, 0], [6, 6, 0]]);
  expect(throughBox([0, 0, 9], [1, 1, 9], box, -Infinity, Infinity)).toBeNull();
});
