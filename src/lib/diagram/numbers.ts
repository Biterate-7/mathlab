/** Numbers as they are written on a diagram. */

/** A number without the last digits that working it out left behind. */
export const cleanNumber = (value: number): number => Number(value.toPrecision(10));

/** The value as a short decimal, or a whole number. */
export function rounded(value: number, decimals: number): string {
  const text = String(Number(value.toFixed(decimals)));
  return text === "-0" ? "0" : text.replace("-", "−");
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** A fraction with a small bottom that the value is, or null. */
export function asFraction(value: number, most = 1000): [number, number] | null {
  if (!Number.isFinite(value) || Math.abs(value) > 1e9) return null;
  const slack = Math.max(1, Math.abs(value)) * 1e-9;
  let [h, k, hBefore, kBefore, rest] = [Math.floor(value), 1, 1, 0, value];
  for (let i = 0; i < 12; i += 1) {
    if (Math.abs(value - h / k) < slack) return [h === 0 ? 0 : h, k];
    const next = 1 / (rest - Math.floor(rest));
    if (!Number.isFinite(next)) return null;
    rest = next;
    const whole = Math.floor(rest);
    [h, hBefore, k, kBefore] = [whole * h + hBefore, h, whole * k + kBefore, k];
    if (k > most) return null;
  }
  return null;
}

const fractionLatex = ([top, bottom]: [number, number]) => (bottom === 1 ? String(top) : `${top < 0 ? "-" : ""}\\frac{${Math.abs(top)}}{${bottom}}`);

/** Short enough to stand in an equation: a whole number, a simple fraction, or a decimal of three places. */
export function tidyNumber(value: number): string {
  const fraction = asFraction(value);
  // Tenths and hundredths are easier to read as decimals.
  const isDecimal = fraction !== null && fraction[1] > 4 && 1000 % fraction[1] === 0;
  if (fraction && fraction[1] <= 20 && !isDecimal) return fractionLatex(fraction);
  return String(fraction ? cleanNumber(value) : Number(value.toFixed(3)));
}

/** The value exactly, in LaTeX, when it is a simple fraction or root. Null when it can only be rounded. */
export function closedForm(value: number, isTimesPi = false): string | null {
  if (isTimesPi) {
    const by = closedForm(value / Math.PI);
    return by === null ? null : by === "1" ? "\\pi" : `${by}\\pi`;
  }
  const fraction = asFraction(value, 100);
  if (fraction) return fractionLatex(fraction);
  const square = asFraction(value * value, 400);
  if (!square || value < 0) return null;
  // √(p/q) is √(pq)/q, with whatever squares divide pq taken out of the root.
  let [inside, outside] = [square[0] * square[1], 1];
  if (inside > 1e7) return null;
  for (let k = Math.floor(Math.sqrt(inside)); k > 1; k -= 1) {
    if (inside % (k * k) !== 0) continue;
    [inside, outside] = [inside / (k * k), k];
    break;
  }
  const common = gcd(outside, square[1]);
  const [top, bottom] = [outside / common, square[1] / common];
  if (inside > 2000 || bottom > 60) return null;
  const root = `${top === 1 ? "" : top}\\sqrt{${inside}}`;
  return bottom === 1 ? root : `\\frac{${root}}{${bottom}}`;
}
