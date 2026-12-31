/** Where grid lines go and what is written beside them. */
export interface Ticks {
  major: number[];
  minor: number[];
  label(v: number): string;
  step: number;
}
export interface TickWish {
  /** Set by hand, or null to choose one. */
  step: number | null;
  /** Finer lines between numbered ones, or 0 to choose. */
  divisions: number;
  isPi: boolean;
}

/** Numbered lines stand about this far apart. */
const APART = 78;
const MOST_LINES = 400;

export function ticksFor([low, high]: readonly [number, number], length: number, wish: TickWish, apart = APART): Ticks {
  const perUnit = length / (high - low);
  let step = wish.step !== null && wish.step > 0 && Number.isFinite(wish.step) ? wish.step : null;
  // Lines closer than this would run together, whatever was asked for.
  if (step !== null) while (step * perUnit < 14) step *= step * perUnit < 3 ? 10 : 2;
  const least = apart / perUnit;
  let parts = 5;
  if (step === null && wish.isPi) [step, parts] = piStep(least);
  else if (step === null) [step, parts] = roundStep(least);
  else parts = 4;
  if (wish.divisions > 0) parts = wish.divisions;
  const inPi = asPi(step);
  const small = step / parts;
  const major: number[] = [];
  const minor: number[] = [];
  const first = Math.ceil(low / step - 1e-9);
  for (let k = first; k * step <= high + step * 1e-9 && major.length < MOST_LINES; k += 1) major.push(k * step);
  if (small * perUnit >= 5) for (let k = Math.ceil(low / small - 1e-9); k * small <= high && minor.length < MOST_LINES * 4; k += 1) if (k % parts !== 0) minor.push(k * small);
  const at = step;
  return { major, minor, step, label: inPi ? (v) => piLabel(Math.round(v / at) * inPi[0], inPi[1]) : (v) => tickLabel(v, at) };
}

function roundStep(least: number): [number, number] {
  const power = 10 ** Math.floor(Math.log10(least));
  const lead = least / power;
  const [step, parts] = lead <= 1 ? [1, 5] : lead <= 2 ? [2, 4] : lead <= 5 ? [5, 5] : [10, 5];
  return [Number((step * power).toPrecision(12)), parts];
}
function piStep(least: number): [number, number] {
  const turns = least / Math.PI;
  for (const [part, parts] of [[1 / 24, 2], [1 / 12, 3], [1 / 6, 2], [1 / 4, 3], [1 / 2, 6], [1, 4], [2, 4]] as const) if (part >= turns && part < turns * 3) return [part * Math.PI, parts];
  const [step, parts] = roundStep(turns);
  return step >= 1 ? [step * Math.PI, parts] : roundStep(least);
}

/** A step as p/q of π, if it is one. */
function asPi(step: number): [number, number] | null {
  for (let q = 1; q <= 48; q += 1) {
    const p = (step * q) / Math.PI;
    if (p > 0.5 && Math.abs(p - Math.round(p)) < 1e-9 * q) return [Math.round(p), q];
  }
  return null;
}
const shared = (a: number, b: number): number => (b === 0 ? Math.abs(a) : shared(b, a % b));
function piLabel(top: number, bottom: number): string {
  if (top === 0) return "0";
  const by = shared(top, bottom);
  const [p, q] = [top / by, bottom / by];
  const size = Math.abs(p) === 1 ? "" : Math.abs(p);
  return `${p < 0 ? "−" : ""}${size}π${q === 1 ? "" : `/${q}`}`;
}

const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
export function tickLabel(v: number, step: number): string {
  if (Math.abs(v) < step * 1e-9) return "0";
  const size = Math.abs(v);
  if (size >= 1e6 || size < 1e-4) {
    const power = Math.floor(Math.log10(size) + 1e-12);
    const lead = Number((v / 10 ** power).toPrecision(Math.max(1, Math.min(12, power - Math.floor(Math.log10(step) + 1e-9) + 1))));
    const raised = `${power < 0 ? "⁻" : ""}${[...String(Math.abs(power))].map((d) => SUPERSCRIPTS[Number(d)]).join("")}`;
    return `${lead === 1 ? "" : lead === -1 ? "−" : `${lead} × `}10${raised}`.replace("-", "−");
  }
  // A step such as 0.25 needs two places, though it is over a tenth.
  let digits = 0;
  while (digits < 12 && Math.abs(step * 10 ** digits - Math.round(step * 10 ** digits)) > 1e-6 * step * 10 ** digits) digits += 1;
  return v.toFixed(digits).replace("-", "−");
}
