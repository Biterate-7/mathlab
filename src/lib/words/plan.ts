import { argsOf, headOf, RELATIONS } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { formulaOf } from "@/lib/notebook/figure-definitions";
import type { Origin } from "@/lib/notebook/origin";
import type { Calculate } from "@/lib/visualisation/worked";
import type { Scene } from "./context";
import { applyEdit, flatten, type Edit } from "./edits";
import { variablesIn, type Reading } from "./grammar";
import type { Action, SideOperation, Target } from "./interpret";
import { planFigure, planFigureChange } from "./plan-figures";
import { planBetween, planComparison, planGraph, planMatrix, planSteps, planTable, planTangent } from "./plan-results";
import {
  answered, attempt, byEngine, compact, fail, fromOf, hasRelation, operate, rawOf, requireReadable, subjectsOf, write, type Option, type Plan, type PlanContext, type Step, type Subject,
} from "./planning";

/**
 * Works out what an instruction would put on the page, without putting it
 * there. The mathematics is done by MathLab's own engine. Where the words
 * could mean several things, each becomes an option with its own result.
 */

// -------------------------------------------------------------- expressions

/**
 * Something to write down. When it can be read in several ways, what came
 * before may settle it: after x² + 5x + 6 = 0, "x plus two times x plus three"
 * is (x + 2)(x + 3).
 */
export async function planExpression(readings: Reading[], { math, scene }: PlanContext): Promise<Plan> {
  const weights = readings.map((r) => r.weight);
  const before = scene.current === null ? undefined : scene.entries[scene.current];
  if (readings.length > 1 && before) {
    const candidates = readings.map((r) => r.latex);
    let same = await math("equivalent", { latex: before.operand, candidates });
    const left = /^([^=]+)=[^=]+$/.exec(before.operand)?.[1];
    if (!same.includes(true) && left) same = await math("equivalent", { latex: left, candidates });
    const k = same.filter(Boolean).length;
    if (k > 0 && k < readings.length) same.forEach((is, i) => (weights[i] = is ? 0.95 / k : 0.05 / (readings.length - k)));
  }
  const options = await attempt(readings.map((reading, i) => ({ reading, weight: weights[i]! })), async ({ reading, weight }) => {
    await requireReadable(reading.latex, math);
    return [{ latex: reading.latex, label: null, note: null, weight, choices: reading.choices, step: { kind: "equation", latex: reading.latex, origin: null, from: [] } }];
  });
  return { summary: "Add this", options };
}

// ------------------------------------------------------------- instructions

const entryOf = (target: Target, scene: Scene): Subject[] => subjectsOf(target.ref === "math" ? { ref: "current" } : target, scene);
const INTO = { simplified: "Simplify", expanded: "Expand", factorised: "Factorise", "completed-square": "Complete the square" } as const;
const UNCHANGED = { simplified: "This is already as simple as MathLab can make it.", expanded: "There’s nothing to expand here.", factorised: "MathLab can’t factorise this any further.", "completed-square": "Its square is already complete." } as const;

export async function planAction(action: Action, context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  switch (action.do) {
    case "transform":
      return {
        summary: INTO[action.into],
        options: await attempt(subjectsOf(action.target, scene), async (s) => {
          const value = await operate({ op: "transform", expression: s.latex, into: action.into }, math);
          if (compact(value.latex) === compact(s.latex)) fail(UNCHANGED[action.into]);
          return [answered(value, "transform_expression", fromOf(s), s.weight, s.choices)];
        }),
      };

    case "differentiate": {
      const isGiven = action.target.ref === "math";
      return {
        summary: action.order === 2 ? "Differentiate twice" : action.order > 2 ? `Differentiate ${action.order} times` : "Differentiate",
        options: await attempt(subjectsOf(action.target, scene), async (s) => {
          const [latex, order] = higherDerivative(s, action.order, scene);
          const at = action.at?.[0]?.latex ?? null;
          const value = await operate({ op: "differentiate", expression: latex, variable: action.variable ?? context.variable, order, at }, math);
          const answer = answered(value, "differentiate", fromOf(s), s.weight * (isGiven ? 0.85 : 1), s.choices);
          const asked = value.latex.split("=")[0]!;
          // Someone writing may only want the notation.
          return isGiven && at === null && /^\\frac\{d/.test(asked)
            ? [answer, { ...answer, latex: asked, label: "Without the answer", note: null, weight: s.weight * 0.15, step: { kind: "equation", latex: asked, origin: null, from: [] } }]
            : [answer];
        }),
      };
    }

    case "integrate": {
      if ((action.from === null) !== (action.to === null)) fail("A definite integral needs both limits.");
      const [from, to] = [action.from, action.to].map((x) => (x === null ? null : write(x))) as [string | null, string | null];
      return {
        summary: "Integrate",
        options: await attempt(subjectsOf(action.target, scene), async (s) => [
          answered(await operate({ op: "integrate", expression: s.latex, variable: action.variable ?? context.variable, from, to }, math), "integrate", fromOf(s), s.weight, s.choices),
        ]),
      };
    }

    case "limit":
      return {
        summary: "Find the limit",
        options: await attempt(subjectsOf(action.target, scene), async (s) => [
          answered(await operate({ op: "limit", expression: s.latex, variable: action.variable, approaches: write(action.approaches), side: "both" }, math), "find_limit", fromOf(s), s.weight, s.choices),
        ]),
      };

    case "solve": {
      const subjects = subjectsOf(action.target, scene);
      const variables = action.variables.length > 0 ? action.variables : context.variable ? [context.variable] : [];
      const value = action.equals == null ? null : write(action.equals);
      const solve = async (equations: string[], from: string[], weight: number, choices: Reading["choices"]) => {
        const latex = equations.map((e) => (value !== null ? `${formulaOf(e)}=${value}` : hasRelation(e) ? e : `${e}=0`));
        return [answered(await operate({ op: "solve", equations: latex, variables }, math), "solve", from, weight, choices)];
      };
      const summary = action.variables.length > 0 ? `Solve for ${action.variables.join(" and ")}` : "Solve";
      if (action.target.ref === "all") return { summary, options: await solve(subjects.map((s) => s.latex), subjects.flatMap(fromOf), 1, []) };
      return { summary, options: await attempt(subjects, (s) => solve([s.latex], fromOf(s), s.weight, s.choices)) };
    }

    case "substitute": return planSubstitution(action, context);
    case "both-sides": return planBothSides(action.operation, action.value, action.target, context);
    case "move": return planMove(action.term, action.target, context);

    case "evaluate":
      return { summary: "Evaluate", options: await attempt(subjectsOf(action.target, scene), async (s) => [await evaluate(s, context)]) };

    case "analyse":
      return {
        summary: `Find the ${action.aspect.replace("_", " ")}`,
        options: await attempt(subjectsOf(action.target, scene), async (s) => [
          answered(await operate({ op: "analyse", expression: s.latex, variable: action.target.ref === "math" ? null : context.variable, aspect: action.aspect }, math), "analyse_function", fromOf(s), s.weight, s.choices),
        ]),
        // "These repeat every π" is half of the answer.
        isTold: true,
      };

    case "graph": return planGraph(action, context);
    case "table": return planTable(action, context);
    case "steps": return planSteps(action, context);
    case "compare": return planComparison(action, context);
    case "matrix": return planMatrix(action, context);
    case "tangent": return planTangent(action, context);
    case "between": return planBetween(action, context);
    case "change-figure": {
      // "Change the function to x cubed" is about the line being worked on, unless that is a picture.
      const { expression, ...others } = action.change;
      const isPicture = context.blocks.some((b) => b.id === context.selected?.id && b.type === "visualisation");
      if (expression === undefined || Object.keys(others).length > 0 || isPicture || scene.current === null) return planFigureChange(action.change, context);
      return planCorrection([{ kind: "similar", to: expression }], [{ json: expression, latex: write(expression), weight: 1, choices: [] }], context);
    }
    case "solid": case "area": case "revolve": case "surface": case "picture": case "play": return planFigure(action, context, (graph) => planGraph(graph, context));

    case "name":
      return { summary: `Call this (${action.name})`, options: about(entryOf(action.target, scene), (id) => ({ kind: "name", id, name: action.name })) };
    case "remove":
      if (action.target.ref === "current" && context.selected && !scene.entries.some((e) => e.id === context.selected!.id)) {
        const { id, preview } = context.selected;
        return { summary: "Remove this", options: [{ latex: null, label: preview, note: null, weight: 1, choices: [], step: { kind: "remove", id } }] };
      }
      return { summary: "Remove this", options: about(entryOf(action.target, scene), (id) => ({ kind: "remove", id })) };
    case "select":
      return { summary: "Work on this", options: about(entryOf(action.target, scene), (id) => ({ kind: "select", id })) };
    case "same-variable": return fail("Say what to do next, and the same variable will be used.");
  }
}

const about = (subjects: Subject[], step: (id: string) => Step): Option[] =>
  subjects.map((s) => ({ latex: s.entry!.latex, label: null, note: null, weight: s.weight, choices: [], step: step(s.entry!.id) }));

/** After d/dx(x³) = 3x², "the second derivative" is that of x³, not of 3x². */
function higherDerivative(subject: Subject, order: number, scene: Scene): [string, number] {
  const { entry } = subject;
  if (order < 2 || entry?.origin?.operation !== "differentiate") return [subject.latex, order];
  const source = scene.entries.find((e) => entry.from.includes(e.id));
  return source ? [source.operand, order] : [subject.latex, order - 1];
}

async function evaluate(s: Subject, { math, angleUnit }: PlanContext): Promise<Option> {
  if (!hasRelation(s.latex)) {
    const result = await math("evaluate", { latex: s.latex, angleUnit });
    if (result.status === "value") {
      const { exact, decimal, note } = result.value;
      const shown = exact ?? decimal?.latex ?? "";
      const latex = `${s.latex}${exact === null && decimal?.relation === "≈" ? "\\approx " : "="}${shown}`;
      const origin = { author: "engine", operation: "evaluate", check: { status: "computed", how: "Worked out by the maths engine." }, operand: shown } as const;
      return { latex, label: null, note, weight: s.weight, choices: s.choices, step: { kind: "equation", latex, origin, from: fromOf(s) } };
    }
    if (result.status === "issue" && result.issue.code !== "undefined-symbol") fail(result.issue.message);
  }
  // With letters in it there is no one value, but it may still come down to something shorter.
  const value = await operate({ op: "transform", expression: s.latex, into: "simplified" }, math);
  if (compact(value.latex) === compact(s.latex)) fail("Its letters have no values yet, so there’s nothing to work out. Say what to substitute.");
  return answered(value, "transform_expression", fromOf(s), s.weight, s.choices);
}

async function planSubstitution(action: Extract<Action, { do: "substitute" }>, context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  let given: { latex: string; symbol: string | null; from: string[]; weight: number; choices: Reading["choices"] }[];
  let avoid: string | null = null;
  if (action.from) {
    const source = entryOf(action.from, scene)[0]!;
    avoid = source.entry!.id;
    const parts = /^([a-zA-Z](?:_\{?\w+\}?)?)=([^=]+)$/.exec(compact(source.latex) === source.latex.replace(/\s/g, "") ? source.latex : source.latex.trim());
    if (!parts) return fail("To substitute an equation, it has to give one letter, such as $y=2x$. Solve it for a letter first.");
    given = [{ latex: parts[2]!, symbol: parts[1]!, from: [avoid], weight: 1, choices: [] }];
  } else {
    given = action.value.map((r) => ({ latex: r.latex, symbol: action.symbol, from: [], weight: r.weight, choices: r.choices }));
  }
  const subjects = subjectsOf(action.target, scene).filter((s) => s.entry === null || s.entry.id !== avoid);
  if (subjects.length === 0) {
    // "Substitute this into it" can only mean the one before.
    const index = scene.entries.findIndex((e) => e.id === avoid);
    const before = scene.entries[index - 1] ?? fail("There’s nothing else on this page to substitute it into.");
    subjects.push({ latex: before.operand, entry: before, weight: 1, choices: [] });
  }
  const ways = subjects.flatMap((s) => given.map((g) => ({ s, g })));
  return {
    summary: "Substitute",
    options: await attempt(ways, async ({ s, g }) => {
      const letters = variablesIn(await rawOf(s.latex, math));
      const wanted = g.symbol ?? context.variable;
      if (wanted !== null && !letters.includes(wanted)) fail(`There’s no $${wanted}$ in $${s.latex}$.`);
      const symbols = wanted !== null ? [wanted] : letters;
      if (symbols.length === 0) fail("There’s no letter here to substitute for.");
      return Promise.all(symbols.map(async (symbol) => {
        const value = await operate({ op: "substitute", expression: s.latex, values: [{ symbol, value: g.latex }] }, math);
        return { ...answered(value, "substitute", [...fromOf(s), ...g.from], (s.weight * g.weight) / symbols.length, [...s.choices, ...g.choices]), label: symbols.length > 1 ? `$${symbol}=${g.latex}$` : null };
      }));
    }),
  };
}

// ------------------------------------------------------------ rearrangement

const SIDES: Record<SideOperation, string> = {
  add: "Add to both sides", subtract: "Subtract from both sides", multiply: "Multiply both sides", divide: "Divide both sides",
  square: "Square both sides", cube: "Cube both sides", "square root": "Take square roots", ln: "Take logarithms",
};
const FLIPPED: Record<string, string> = { Less: "Greater", Greater: "Less", LessEqual: "GreaterEqual", GreaterEqual: "LessEqual" };

async function equationOf(s: Subject, math: Calculate): Promise<{ head: string; left: MathJson; right: MathJson }> {
  const json = flatten(await rawOf(s.latex, math));
  const [left, right, more] = argsOf(json);
  if (!RELATIONS.has(headOf(json) ?? "") || right === undefined || more !== undefined) return fail(`$${s.latex}$ isn’t an equation with two sides.`);
  return { head: headOf(json)!, left: left!, right };
}

/** The engine tidies equations. Inequalities it can't, so those are left as they come. */
async function tidied(head: string, left: MathJson, right: MathJson, math: Calculate): Promise<{ latex: string; origin: Omit<Origin, "fingerprint"> }> {
  const latex = write([head, left, right]);
  const how = "Done to both sides by MathLab.";
  if (head === "Equal") {
    const result = await math("operate", { op: "transform", expression: latex, into: "simplified" });
    if (result.status === "done") return { latex: result.value.latex, origin: byEngine({ ...result.value, check: { status: "computed", how } }, "both_sides") };
  }
  await requireReadable(latex, math);
  return { latex, origin: { author: "engine", operation: "both_sides", check: { status: "computed", how }, operand: null } };
}

async function planBothSides(operation: SideOperation, values: Reading[] | null, target: Target, { math, scene }: PlanContext): Promise<Plan> {
  const given: (Reading | null)[] = values ?? [null];
  const ways = subjectsOf(target, scene).flatMap((s) => given.map((v) => ({ s, v })));
  return {
    summary: SIDES[operation],
    options: await attempt(ways, async ({ s, v }) => {
      const { head, left, right } = await equationOf(s, math);
      const value = v?.json ?? 0;
      const letters = v ? variablesIn(value) : [];
      const isStrict = head !== "Equal" && head !== "NotEqual";
      let [relation, note]: [string, string | null] = [head, null];
      if (operation === "multiply" || operation === "divide") {
        if (value === 0) fail(operation === "divide" ? "Both sides can’t be divided by 0." : "Multiplying both sides by 0 would lose the equation.");
        if (letters.length > 0) {
          if (isStrict) fail(`Whether the sign turns round depends on $${v!.latex}$, so MathLab can’t do this.`);
          note = `This assumes $${v!.latex}$ isn’t 0.`;
        } else if (isStrict && (headOf(value) === "Negate" || (typeof value === "number" && value < 0))) relation = FLIPPED[head] ?? head;
      } else if (operation === "square") {
        if (isStrict) fail("Squaring both sides of an inequality isn’t always valid, so MathLab won’t do it.");
        note = "Squaring can add solutions, so check them in the original equation.";
      } else if ((operation === "square root" || operation === "ln") && isStrict) fail("MathLab only does this to equations.");
      const apply = (side: MathJson): MathJson => {
        switch (operation) {
          case "add": return ["Add", side, value];
          case "subtract": return ["Add", side, ["Negate", value]];
          case "multiply": return ["Multiply", value, side];
          case "divide": return ["Divide", side, value];
          case "square": return ["Power", side, 2];
          case "cube": return ["Power", side, 3];
          case "square root": return ["Sqrt", side];
          case "ln": return ["Ln", side];
        }
      };
      const { latex, origin } = await tidied(relation, apply(left), apply(right), math);
      return [{ latex, label: null, note, weight: s.weight * (v?.weight ?? 1), choices: [...s.choices, ...(v?.choices ?? [])], step: { kind: "equation", latex, origin, from: fromOf(s) } }];
    }),
  };
}

const text = (json: MathJson) => JSON.stringify(flatten(json));
const negated = (json: MathJson): MathJson => (headOf(json) === "Negate" ? argsOf(json)[0]! : typeof json === "number" ? -json : ["Negate", json]);
const positive = (json: MathJson): MathJson => (headOf(json) === "Negate" ? argsOf(json)[0]! : typeof json === "number" ? Math.abs(json) : json);

/** Moves a term across, changing its sign, or a factor of a whole side, by dividing. */
async function planMove(terms: Reading[], target: Target, { math, scene }: PlanContext): Promise<Plan> {
  const ways = subjectsOf(target, scene).flatMap((s) => terms.map((term) => ({ s, term })));
  return {
    summary: "Move to the other side",
    options: await attempt(ways, async ({ s, term }) => {
      const { head, left, right } = await equationOf(s, math);
      const wanted = text(positive(flatten(term.json)));
      const sides = [left, right] as const;
      const moves = await Promise.all(sides.flatMap((side, i) => {
        const other = sides[1 - i]!;
        const parts = headOf(side) === "Add" ? argsOf(side) : [side];
        return parts.flatMap((part, k) => {
          if (text(positive(part)) !== wanted || part === 0) return [];
          const rest = parts.filter((_, j) => j !== k);
          const kept: MathJson = rest.length === 0 ? 0 : rest.length === 1 ? rest[0]! : ["Add", ...rest];
          const joined: MathJson = ["Add", ...(other === 0 ? [] : headOf(other) === "Add" ? argsOf(other) : [other]), negated(part)];
          const crossed = argsOf(joined).length === 1 ? argsOf(joined)[0]! : joined;
          return [tidied(head, i === 0 ? kept : crossed, i === 0 ? crossed : kept, math)];
        });
      }));
      if (moves.length === 0) {
        const factor = sides.findIndex((side) => headOf(side) === "InvisibleOperator" && argsOf(side).some((f) => text(f) === wanted));
        if (factor < 0) return fail(`$${term.latex}$ isn’t a term of $${s.latex}$.`);
        return (await planBothSides("divide", [term], s.entry ? { ref: "current" } : target, { math, angleUnit: "radians", variable: null, selected: null, blocks: [], scene: s.entry ? { ...scene, current: scene.entries.indexOf(s.entry) } : scene })).options;
      }
      return moves.map(({ latex, origin }) => ({
        latex, label: null, note: null, weight: (s.weight * term.weight) / moves.length, choices: term.choices, step: { kind: "equation", latex, origin, from: fromOf(s) } as const,
      }));
    }),
  };
}

// --------------------------------------------------------------- corrections

const summaryOf = (edit: Edit): string => {
  switch (edit.kind) {
    case "replace": return `Change $${write(edit.from)}$ to $${write(edit.to)}$`;
    case "function": return `Change to ${edit.to === "Ln" ? "ln" : edit.to.toLowerCase()}`;
    case "slot": return `Change the ${edit.slot}`;
    case "sign": return `Change to a ${edit.to} sign`;
    case "similar": return `Change to $${write(edit.to)}$`;
    case "remove": return `Remove $${write(edit.what)}$`;
    case "unbracket": return edit.which === "all" ? "Remove the brackets" : `Remove the ${edit.which} pair of brackets`;
    case "bracket": return `Put brackets around $${write(edit.what)}$`;
  }
};
const missing = (edit: Edit, latex: string): string => {
  switch (edit.kind) {
    case "replace": return `There’s no $${write(edit.from)}$ in $${latex}$.`;
    case "function": return edit.from ? `There’s no ${edit.from.toLowerCase()} in $${latex}$.` : `There’s no function to change in $${latex}$.`;
    case "slot": return `$${latex}$ has no ${edit.slot} to change.`;
    case "remove": return `There’s no $${write(edit.what)}$ to remove from $${latex}$.`;
    case "unbracket": return `There are no brackets in $${latex}$.`;
    case "sign": case "similar": case "bracket": return `It isn’t clear what to change in $${latex}$.`;
  }
};

/** Changes only what was named, in what is being worked on. */
export async function planCorrection(edits: Edit[], whole: Reading[] | null, context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  const [edit] = edits;
  // A figure's limits are changed on the figure.
  if (edit?.kind === "slot" && /limit$/.test(edit.slot) && context.blocks.some((b) => b.id === context.selected?.id && b.type === "visualisation")) {
    return planFigureChange(edit.slot === "lower limit" ? { from: edit.to } : { to: edit.to }, context);
  }
  const subjects = entryOf({ ref: "current" }, scene);
  const summary = summaryOf(edits[0]!);
  const options = await attempt(subjects, async (s) => {
    const { id, latex: before } = s.entry!;
    const json = await rawOf(before, math);
    // The engine reads these as d and as decimals, so writing them again would change them.
    if (/\\partial|\\%/.test(before)) fail("MathLab can’t change this one in words without altering its notation. Edit it directly.");
    const found: Option[] = [];
    for (const [k, edit] of edits.entries()) {
      const results = applyEdit(json, edit);
      for (const { json: next, place } of results) {
        const latex = write(next);
        if (compact(latex) === compact(before)) continue;
        await requireReadable(latex, math);
        found.push({
          latex, label: place === "everywhere" ? "Everywhere" : null, note: null, weight: s.weight / results.length / edits.length, choices: whole?.[k]?.choices ?? [], step: { kind: "change", id, latex },
        });
      }
    }
    if (found.length > 0) return found;
    // "I meant x cubed" may be the whole of it over again.
    if (whole) return whole.map((r) => ({ latex: r.latex, label: null, note: null, weight: s.weight * r.weight * 0.7, choices: r.choices, step: { kind: "change", id, latex: r.latex } as const }));
    return fail(missing(edits[0]!, before));
  });
  return { summary, options };
}
