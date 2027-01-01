import { CannotTest, goodnessOfFit, independence, meanT, meanZ, meansT, meansZ, proportion, proportions, sampleOf, type Outcome, type Sample, type Tail } from "../analysis/inference";
import { MeaningProblem } from "../engine/values";
import { SyntaxProblem } from "../language/tokens";
import { TooSlow, withLimit } from "../engine/guard";
import type { Session } from "../runtime/session";
import type { ItemOf, TestKind } from "./model";

export type TestItem = ItemOf<"test">;
interface Field {
  key: string;
  label: string;
  start: string;
  /** Holds a list of values, or the name of one. */
  isList?: boolean;
}
export interface TestInfo {
  kind: TestKind;
  label: string;
  /** What is asked for with the data to hand, and with only its mean and spread. */
  data: readonly Field[] | null;
  summary: readonly Field[] | null;
  /** The quantity in the hypotheses, and what it is compared with. */
  symbol: string;
  against: Field | null;
  hasTail: boolean;
}
const list = (key: string, label: string): Field => ({ key, label, start: "", isList: true });
const sample = (k: string, suffix = ""): Field[] => [{ key: `m${k}`, label: `Sample mean${suffix}`, start: "" }, { key: `s${k}`, label: `Std deviation s${suffix}`, start: "" }, { key: `n${k}`, label: `Size n${suffix}`, start: "" }];
const known = (k: string, suffix = ""): Field => ({ key: `sigma${k}`, label: `Population σ${suffix}`, start: "" });
const noGap: Field = { key: "against", label: "Difference if H₀ is true", start: "0" };

export const TESTS: readonly TestInfo[] = [
  { kind: "mean-t", label: "One mean, t-test", data: [list("a", "Data")], summary: sample("1"), symbol: "\\mu", against: { key: "against", label: "Mean if H₀ is true", start: "0" }, hasTail: true },
  { kind: "mean-z", label: "One mean, z-test", data: [list("a", "Data"), known("1")], summary: [sample("1")[0]!, sample("1")[2]!, known("1")], symbol: "\\mu", against: { key: "against", label: "Mean if H₀ is true", start: "0" }, hasTail: true },
  { kind: "means-t", label: "Two means, t-test", data: [list("a", "First data"), list("b", "Second data")], summary: [...sample("1", "₁"), ...sample("2", "₂")], symbol: "\\mu_{1}-\\mu_{2}", against: noGap, hasTail: true },
  { kind: "means-z", label: "Two means, z-test", data: [list("a", "First data"), list("b", "Second data"), known("1", "₁"), known("2", "₂")], summary: [sample("1", "₁")[0]!, sample("1", "₁")[2]!, known("1", "₁"), sample("2", "₂")[0]!, sample("2", "₂")[2]!, known("2", "₂")], symbol: "\\mu_{1}-\\mu_{2}", against: noGap, hasTail: true },
  { kind: "paired-t", label: "Paired data, t-test", data: [list("a", "Before"), list("b", "After")], summary: [{ key: "m1", label: "Mean difference", start: "" }, { key: "s1", label: "Std deviation of differences", start: "" }, { key: "n1", label: "Pairs", start: "" }], symbol: "\\mu_{d}", against: noGap, hasTail: true },
  { kind: "proportion", label: "One proportion", data: null, summary: [{ key: "x1", label: "Successes", start: "" }, { key: "n1", label: "Trials", start: "" }], symbol: "p", against: { key: "against", label: "Proportion if H₀ is true", start: "0.5" }, hasTail: true },
  { kind: "proportions", label: "Two proportions", data: null, summary: [{ key: "x1", label: "Successes, first", start: "" }, { key: "n1", label: "Trials, first", start: "" }, { key: "x2", label: "Successes, second", start: "" }, { key: "n2", label: "Trials, second", start: "" }], symbol: "p_{1}-p_{2}", against: null, hasTail: true },
  { kind: "fit", label: "Chi-squared, goodness of fit", data: [list("a", "Observed counts"), { ...list("b", "Expected counts or ratios"), start: "all equal" }, { key: "fitted", label: "Estimated from the data", start: "0" }], summary: null, symbol: "", against: null, hasTail: false },
  { kind: "independence", label: "Chi-squared, independence", data: [], summary: null, symbol: "", against: null, hasTail: false },
];
export const testInfo = (kind: TestKind): TestInfo => TESTS.find((t) => t.kind === kind)!;
/** Which of its two ways of being filled in a test is using. */
export const sourceOf = (item: TestItem): "data" | "summary" => {
  const info = testInfo(item.test);
  return item.source === "data" && info.data ? "data" : info.summary ? "summary" : "data";
};
export const fieldsOf = (item: TestItem): readonly Field[] => {
  const info = testInfo(item.test);
  return [...(info[sourceOf(item)] ?? []), ...(info.against ? [info.against] : [])];
};

/** Names of lists that could be tested, such as the columns of a table. */
export const listNames = (session: Session): string[] => session.engine.names.variables.filter((n) => session.engine.valueOf(n)?.list && session.engine.valueOf(n)?.kind === "num");

export type Result = { outcome: Outcome; alpha: number; samples: Sample[] } | { problem: string; isUnfinished: boolean };

/** Carries out a test on what its fields come to now, so that sliders and tables can drive it. */
/** For all the values of a test together. */
const PATIENCE = 1000;
export const resultOf = (session: Session, item: TestItem): Result => withLimit(PATIENCE, () => worked(session, item));
function worked(session: Session, item: TestItem): Result {
  const info = testInfo(item.test);
  const source = sourceOf(item);
  const labels = new Map(fieldsOf(item).map((f) => [f.key, f]));
  const missing: string[] = [];
  const written = (key: string): string => {
    const text = (item.fields[key] ?? "").trim();
    return /^[a-zA-Z]\d+$/.test(text) && session.engine.ownerOf(`${text[0]}_${text.slice(1)}`) ? `${text[0]}_{${text.slice(1)}}` : text;
  };
  const number = (key: string, or?: number): number => {
    const text = written(key);
    if (text === "") {
      if (or === undefined) missing.push(labels.get(key)?.label ?? key);
      return or ?? NaN;
    }
    const program = session.engine.calculate(text);
    if (program.kind !== "num" || program.list) throw new CannotTest(`${labels.get(key)?.label ?? key} has to be a single number.`);
    return program.run() as number;
  };
  const values = (key: string): number[] => {
    const text = written(key);
    if (text === "") {
      missing.push(labels.get(key)?.label ?? key);
      return [];
    }
    const program = session.engine.calculate(text);
    if (program.kind !== "num" || !program.list) throw new CannotTest(`${labels.get(key)?.label ?? key} has to be a list, such as [1, 2, 3], or a column of a table.`);
    return (program.run() as unknown as number[]).filter((v) => !Number.isNaN(v));
  };
  const done = <T>(run: () => T): T => {
    if (missing.length > 0) throw new Unfinished();
    return run();
  };
  const tail: Tail = item.tail;
  try {
    const alpha = number("alpha", 0.05);
    const against = info.against ? number("against", Number(info.against.start)) : 0;
    const samples: Sample[] = [];
    const given = (k: "1" | "2", hasSd: boolean): Sample => {
      const found = source === "data" ? sampleOf(values(k === "1" ? "a" : "b")) : { mean: number(`m${k}`), sd: hasSd ? number(`s${k}`) : 0, n: number(`n${k}`) };
      samples.push(found);
      return found;
    };
    const outcome = ((): Outcome => {
      switch (item.test) {
        case "mean-t": {
          const a = given("1", true);
          return done(() => meanT(a, against, tail, alpha));
        }
        case "mean-z": {
          const [a, sigma] = [given("1", false), number("sigma1")];
          return done(() => meanZ(a, sigma, against, tail, alpha));
        }
        case "means-t": {
          const [a, b] = [given("1", true), given("2", true)];
          return done(() => meansT(a, b, item.fields.pooled === "yes", against, tail, alpha));
        }
        case "means-z": {
          const [a, b, s1, s2] = [given("1", false), given("2", false), number("sigma1"), number("sigma2")];
          return done(() => meansZ(a, b, s1, s2, against, tail, alpha));
        }
        case "paired-t": {
          if (source === "summary") {
            const d = given("1", true);
            return done(() => meanT(d, against, tail, alpha));
          }
          const [a, b] = [values("a"), values("b")];
          return done(() => {
            if (a.length !== b.length) throw new CannotTest(`There are ${a.length} values before and ${b.length} after. Paired data needs the same number of each.`);
            const d = sampleOf(a.map((v, i) => b[i]! - v));
            samples.push(d);
            return meanT(d, against, tail, alpha);
          });
        }
        case "proportion": {
          const [x, n] = [number("x1"), number("n1")];
          return done(() => proportion(x, n, against, tail, alpha));
        }
        case "proportions": {
          const [x1, n1, x2, n2] = [number("x1"), number("n1"), number("x2"), number("n2")];
          return done(() => proportions(x1, n1, x2, n2, tail, alpha));
        }
        case "fit": {
          const observed = values("a");
          const expected = written("b") === "" ? null : values("b");
          const fitted = number("fitted", 0);
          return done(() => goodnessOfFit(observed, expected, fitted, alpha));
        }
        case "independence": {
          const table = item.rows.map((row) => row.map((cell) => {
            if (cell.trim() === "") missing.push("");
            return cell.trim() === "" ? NaN : (session.engine.calculate(cell).run() as number);
          }));
          return done(() => independence(table, alpha));
        }
      }
    })();
    return { outcome, alpha, samples };
  } catch (error) {
    if (error instanceof Unfinished) {
      const names = missing.filter(Boolean);
      return { problem: names.length > 0 ? `Still to fill in: ${names.join(", ")}.` : "Fill in every count.", isUnfinished: true };
    }
    if (error instanceof CannotTest || error instanceof SyntaxProblem || error instanceof TooSlow || error instanceof MeaningProblem) return { problem: error.message, isUnfinished: false };
    throw error;
  }
}
class Unfinished extends Error {}
