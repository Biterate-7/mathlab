import { argsOf, headOf } from "@/lib/math/mathjson";
import type { MatrixOperation } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import type { Reading } from "./grammar";
import type { Action, InterpretOptions, Target } from "./interpret";
import { aboutOf, count, FIND, MAKE, modifiers, numberIn, numberOf, one, rangeIn, tail, targetsOf } from "./phrases";

/** Tables, worked steps, comparisons, matrices, tangents and areas between curves, asked for in words. */

type Answer = Action | "unclear" | null;
type Ask = (text: string, options: InterpretOptions) => Answer;

const pattern = (source: string) => new RegExp(source, "i");
/** Takes a phrase out of a text, wherever it is, if what it holds makes sense. */
function without(text: string, phrase: RegExp, take: (match: RegExpExecArray) => boolean): string {
  const match = phrase.exec(text);
  return match && take(match) ? `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.trim() : text;
}
const startsWith = (text: string, ...verbs: string[]) => pattern(`^(?:${verbs.join("|")})\\b`).test(text);

// ----------------------------------------------------------------- tables

const TABLE = pattern(`^(?:(?:${MAKE}|${FIND}|write(?: out)?) )?(?:an? |the )?(?:(?:x[ -]?y|value|values) )?(?:table(?: of values)?|list of values)(?: (?:of|for|showing|with|to show))?\\b(.*)$`);
const INTO_TABLE = /^(?:put|turn|make|show|write|set out|lay out|display) (.+?) (?:in|into|as|out in|out as) an? table(?: of values)?\b(.*)$/i;

const table: Ask = (text, options) => {
  const into = INTO_TABLE.exec(text);
  const found = into ?? TABLE.exec(text) ?? /^tabulate\b(.*)$/i.exec(text);
  if (!found) return null;
  let rows: number | null = null;
  let step: number | null = null;
  let rest = found.slice(1).join(" ").trim();
  rest = without(rest, /(?:^|[\s,]+)(?:with|using|in|showing|and) (\S+(?: \S+)?) (?:rows|values|points|entries)\b/i, (m) => (rows = numberIn(m[1]!, options)) !== null);
  rest = without(rest, /(?:^|[\s,]+)(?:(?:in|with|by|using|and)(?: an?)? (?:steps?|intervals?|increments?|jumps?|gaps?)(?: size)?(?: of)?|going up (?:in|by)|step(?: size)?(?: of)?|every) (.+?)(?=[\s,]+(?:from|between|with|for)\b|$)/i, (m) => (step = numberIn(m[1]!, options)) !== null);
  const { rest: about, variable, range } = rangeIn(rest, options);
  const targets = targetsOf(about, options);
  // "The table is wobbly" isn't asking for one.
  return targets ? { do: "table", targets, variable, range, step, rows } : into || startsWith(text, MAKE, "tabulate") ? "unclear" : null;
};

// ------------------------------------------------------------------ steps

const STEPS = "(?:steps?|workings?|method)";
const SHOW_STEPS = pattern(`^(?:(?:show|give|write|list|explain|do|go|take|walk|talk|run)(?: me| us)?(?: through| out| down)?|what (?:are|were)|i (?:want|need)(?: to see)?|let me see|see)(?: all)?(?: of)? (?:the |your |my |its |full |worked |individual |detailed )*${STEPS}(?: out)?(?: (?:for|of|to|in|when|on|behind|used|taken))*\\b(.*)$`);
const HOW = /^(?:how (?:do|would|can|should|did|does|to)(?: (?:i|you|we|one|mathlab))?|(?:show|tell|teach)(?: me| us)? how (?:to|you|i(?:'d| would| can)?)|explain(?: to me)? how (?:to|you|i(?:'d| would| can)?)) (.+)$/i;
const STEP_BY_STEP = pattern(`^(.+?),? (?:step by step|(?:and )?(?:show|showing|give|with)(?: me)? (?:the |your |all |each |full |its )*${STEPS})$`);
const DERIVATIVE = /^(?:(?:to )?differentiat(?:e|ing|ion of)|(?:to )?(?:find|get|work out|finding|getting|working out)(?: the)? (?:derivative|gradient|slope)(?: of)?|(?:the |its )?(?:derivative|differentiation|gradient)(?: of)?)\b/i;
const OTHER_WORK = /^(?:to )?(integrat|solv|factor|expand|simplif|rearrang|evaluat|substitut|multipl|complet)\w*|^(?:the |its )?(integral|solution|limit|inverse|determinant)/i;
const ING: Record<string, string> = { integrat: "integrating", integral: "integrating", solv: "solving", solution: "solving", factor: "factorising", expand: "expanding", simplif: "simplifying", rearrang: "rearranging", evaluat: "evaluating", substitut: "substituting", multipl: "multiplying", complet: "completing the square" };

const steps: Ask = (text, options) => {
  const how = HOW.exec(text);
  const byStep = STEP_BY_STEP.exec(text);
  const rest = (SHOW_STEPS.exec(text)?.[1] ?? how?.[1] ?? byStep?.[1])?.trim();
  if (rest === undefined) return null;
  const isDerivative = DERIVATIVE.test(rest);
  const other = OTHER_WORK.exec(rest);
  if (other) return { do: "steps", of: ING[(other[1] ?? other[2])!.toLowerCase()] ?? `finding ${other[0].toLowerCase()}`, variable: null, target: { ref: "current" } };
  // "How do I get to the station?"
  const isThis = /^(?:how you |you )?(?:do|did|get|got|work(?:ed)? out|find|found) (?:this|that|it)$/i.test(rest);
  if ((how || byStep) && !isDerivative && !isThis) return null;
  const { rest: about, variable } = modifiers(isThis ? "" : rest.replace(DERIVATIVE, "").trim(), options);
  const target = aboutOf(about, options);
  return target ? { do: "steps", of: null, variable, target } : "unclear";
};

// ------------------------------------------------------------- comparisons

const compare: Ask = (text, options) => {
  const wanted = (wants: "difference" | "meeting", words: string, links: string[], otherwise: Answer): Answer => {
    const targets = targetsOf(words, options, links);
    return targets ? { do: "compare", wants, targets } : otherwise;
  };
  let m: RegExpExecArray | null;
  if ((m = /^compare\b(.*)$/i.exec(text))) return wanted("difference", m[1]!, ["with|against|versus|vs", "and", "to"], "unclear");
  if ((m = /^(?:how (?:is|are|does|do) (.+?) (?:different|differ)(?: (?:from|to|than) (.+))?|(?:what is|what's|tell me|show me|find) the difference between (.+))$/i.exec(text))) {
    const targets = targetsOf(m[3] ?? (m[2] ? `${m[1]} and ${m[2]}` : m[1]!), options);
    // The difference between two numbers is a subtraction.
    const isSum = targets?.every((t) => t.ref === "math" && numberOf(t.readings[0]!.json) !== null);
    return targets && !isSum ? { do: "compare", wants: "difference", targets } : null;
  }
  if ((m = /^(?:is|are) (.+?) (?:(?:the same|equal|equivalent|identical)(?: (?:as|to|with))?|equals?) (.+)$/i.exec(text)) || (m = /^does (.+?) (?:equal|match) (.+)$/i.exec(text))) return wanted("difference", `${m[1]} and ${m[2]}`, ["and"], null);
  if ((m = /^(?:is|are|do|does) (.+?) (?:the same(?: thing| function)?|equal|equivalent|identical|match)$/i.exec(text)) && !/^(?:this|that|it)$/i.test(m[1]!)) return wanted("difference", m[1]!, ["and"], null);
  if ((m = /^(?:(?:find |show me )?(?:where|when)|(?:at )?(?:what|which) points?|for (?:what|which) values? of [a-z])(?: do| does| are| is| will)? (.+?) (?:meet|cross|intersect|touch|equal|the same|coincide|cut)(?: each other)?$/i.exec(text))) return wanted("meeting", m[1]!, ["and"], null);
  if ((m = /^(?:do|does|will) (.+?) (?:ever )?(?:meet|cross|intersect|touch)(?: each other)?$/i.exec(text))) return wanted("meeting", m[1]!, ["and"], null);
  // "When is this equal to 4" is an equation to solve.
  if ((m = /^(?:where|when)(?: does| do| is| will) (.+?) (?:meet|cross|intersect|touch|equal(?: to)?|cut|hit) (.+)$/i.exec(text)) && !/\bax[ie]s$/i.test(m[2]!) && !(/ equal(?: to)? /i.test(text) && numberIn(m[2]!, options) !== null)) return wanted("meeting", `${m[1]} and ${m[2]}`, ["and"], null);
  if ((m = pattern(`^(?:${FIND} )?(?:the |all the )?(?:points? of intersection|intersections?(?: points?)?|(?:meeting|crossing) points?)(?: (?:of|between|for))?\\b(.*)$`).exec(text))) return wanted("meeting", m[1]!.trim() || "these", ["and", "with"], startsWith(text, FIND) ? "unclear" : null);
  return null;
};

// --------------------------------------------------------------- matrices

const MATRIX: [RegExp, MatrixOperation][] = [
  [/^(?:inverse|invert)$/i, "inverse"], [/^det(?:erminant)?$/i, "determinant"], [/^transpose$/i, "transpose"], [/^eigen ?values?$/i, "eigenvalues"], [/^trace$/i, "trace"], [/^rank$/i, "rank"],
];
const MATRICES = /^(?:(?:the|these|those|both|my|two|of|them)\s+)*(?:matrices|them|both)?(?: together)?$/i;
/** "The second matrix", "matrix A" or one written out. */
function matrixOf(text: string, options: InterpretOptions): Target | null {
  const rest = tail(text);
  const [, name] = /^(?:the )?matrix ([a-z])$/i.exec(rest) ?? /^([A-Z])$/.exec(rest) ?? [];
  if (name) return { ref: "named", name: name.toUpperCase() };
  const [, place] = /^the (first|second|third|fourth|fifth)(?: one| matrix)?$/i.exec(rest) ?? [];
  return place ? { ref: "nth", n: count(place.toLowerCase())! } : aboutOf(rest, options);
}

const matrix: Ask = (text, options) => {
  let m = pattern(`^(?:${FIND} )?(?:the )?(inverse|determinant|det|transpose|eigen ?values?|trace|rank)(?: (?:of|for)\\b(.*))?$`).exec(text) ?? /^(invert|transpose)\b(?!.* for )(.*)$/i.exec(text);
  if (m) {
    const operation = MATRIX.find(([name]) => name.test(m![1]!))![1];
    const isAsked = startsWith(text, FIND, "invert", "transpose");
    const target = matrixOf(m[2] ?? "", options);
    // "The determinant of this" is asking, but with a matrix written out it is something to write down.
    if (!target || (!isAsked && target.ref !== "current")) return isAsked ? "unclear" : null;
    return { do: "matrix", operation, targets: [target] };
  }
  if ((m = /^square ((?:this|that|the)(?: \w+)? matrix|matrix [a-z])$/i.exec(text))) {
    const target = matrixOf(m[1]!, options);
    return target && { do: "matrix", operation: "multiply", targets: [target, target] };
  }
  if ((m = /^(multiply|add)\b(.*)$/i.exec(text)) && MATRICES.test(m[2]!.trim()) && /matrices/i.test(m[2]!)) return { do: "matrix", operation: m[1]!.toLowerCase() as "multiply" | "add", targets: [] };
  if ((m = /^(multiply|add) (.+?) (?:by|with|and|to) (.+)$/i.exec(text)) && /\bmatri(?:x|ces)\b|\b[A-Z] (?:by|with|and|to) [A-Z]$/.test(text)) {
    const targets = [m[2]!, m[3]!].map((words) => matrixOf(words, options));
    return targets.every((t) => t !== null) ? { do: "matrix", operation: m[1]!.toLowerCase() as "multiply" | "add", targets } : "unclear";
  }
  return null;
};

// ---------------------------------------------------------------- tangents

const TANGENT = pattern(`^(?:(?:${FIND}|${MAKE}) )?(?:the |an? )?(?:(?:equation|formula)(?: of| for) (?:the |a )?)?(tangent|normal)(?: line)? (to|at|when|where)\\b(.*)$`);
/** Of a point such as (1, 1), only how far along it is matters. */
const along = (reading: Reading): Reading | null => {
  const inner: MathJson = headOf(reading.json) === "Delimiter" ? argsOf(reading.json)[0]! : reading.json;
  if (headOf(inner) !== "Sequence") return reading;
  const [x] = argsOf(inner);
  const latex = /^\((.+?),/.exec(reading.latex)?.[1];
  return x !== undefined && latex ? { ...reading, json: x, latex } : null;
};

const tangent: Ask = (text, options) => {
  const m = TANGENT.exec(text);
  if (!m) return null;
  const isAsked = startsWith(text, FIND, MAKE);
  const words = `${m[2] === "to" ? "" : "at "}${m[3]!.trim()}`
    .replace(/\b(?:at|when|where) (?:the )?(?:origin)\b/i, "at 0")
    .replace(/\b(?:at|when|where) (?:the )?point (?:at which |where |when |with )?/i, "at ");
  const { rest, variable, at } = modifiers(words, options);
  const target = aboutOf(rest, options);
  const where = at?.value.map(along).filter((r) => r !== null) ?? null;
  if (!target || (!isAsked && !where?.length)) return isAsked ? "unclear" : null;
  if (variable) return "unclear";
  return { do: "tangent", isNormal: /normal/i.test(m[1]!), at: where?.length ? where : null, target };
};

// ------------------------------------------------------------------- areas

const WORK_OUT = "(?:find|calculate|work out|compute|get|determine|evaluate|what is|what's|give me)";
const BETWEEN = pattern(`^(?:(?:${FIND}|${MAKE}|shade) )?(?:the |an? )?(?:total |exact )?(?:area|region|space)(?: (?:enclosed|bounded|trapped|contained|formed|lying|that lies))?(?: in)? (?:between|by)\\b(.*)$`);
const UNDER = pattern(`^${WORK_OUT} (?:the )?(?:total |exact )?area (?:under(?:neath)?|beneath|below|above)\\b(.*)$`);

const between: Ask = (text, options) => {
  const under = UNDER.exec(text);
  const found = under ?? BETWEEN.exec(text);
  if (!found) return null;
  const { rest, range } = modifiers(found[1]!.trim(), options);
  const [from, to] = range ?? [null, null];
  const action = (targets: Target[], ends: [MathJson | null, MathJson | null] = [from, to]): Action => ({ do: "between", targets, from: ends[0], to: ends[1], isDrawn: targets.length > 1 && startsWith(text, "shade", "draw", "sketch", "visuali[sz]e", "display", "plot") });
  if (under) {
    const target = aboutOf(rest, options);
    return target ? action([target]) : "unclear";
  }
  const curves = rest.replace(/^(?:the )?(?:curves?|graphs?|lines?|functions?)(?: of)? (?=\S)/i, "").replace(/\s*(?:,|\band|\bby)(?: the)? [xy][ -]axis$/i, "");
  const targets = targetsOf(curves, options, ["and", "with"]);
  if (!targets) return startsWith(text, FIND, MAKE) ? "unclear" : null;
  const ends = targets.map((t) => (t.ref === "math" ? t.readings[0]!.json : null));
  // "The area between 0 and 2" gives the ends, not the curves.
  if (targets.length === 2 && ends.every((json) => numberOf(json) !== null)) return action([{ ref: "current" }], [ends[0]!, ends[1]!]);
  return action(targets);
};

// ---------------------------------------------------------- everything else

/** "When is this equal to nine?" */
const equalTo: Ask = (text, options) => {
  const m = /^(?:for )?(?:when|where|what values? of [a-z]|which values? of [a-z])(?: does| do| is| are| will| makes?)? (.+?) (?:equal(?: to)?|=) (.+)$/i.exec(text);
  const [target, equals] = m ? [aboutOf(m[1]!, options), one(m[2]!, options)] : [null, null];
  return target && numberOf(equals) !== null ? { do: "solve", variables: [], target, equals } : null;
};

const square: Ask = (text, options) => {
  const m = /^complete the square(?: (?:of|for|on|in|with))?\b(.*)$/i.exec(text) ?? /^(?:put|write|express|rewrite|convert|turn) (.+?) (?:in|into|to|as|in the|into the) (?:the )?(?:completed[ -]square|vertex) form$/i.exec(text);
  const target = m && aboutOf(m[1]!, options);
  return m && (target ? { do: "transform", into: "completed-square", target } : "unclear");
};

const ON_GRAPH = /^(?:plot|graph|draw|sketch|show(?: me)?|put|add|include)\b(.*?) (on|to|onto|in) (?:the |this |that |my )?(same |existing |current )?(?:graph|axes|axis|plot|set of axes|picture)(?: (?:too|as well|again))?$/i;
const onGraph: Ask = (text, options) => {
  const m = ON_GRAPH.exec(text);
  if (!m) return null;
  const targets = targetsOf(m[1]!.trim(), options);
  if (!targets) return "unclear";
  // Two functions "on the same graph" share a new one.
  return { do: "graph", target: targets[0]!, others: targets.slice(1), range: null, isAdded: !(m[3] && targets.length > 1) };
};

const ASKS: Ask[] = [table, steps, compare, matrix, tangent, between, square, onGraph, equalTo];

/** `null` when the words are none of these, "unclear" when they start like one. */
export function requestOf(text: string, options: InterpretOptions): Answer {
  const t = tail(text);
  for (const ask of ASKS) {
    const answer = ask(t, options);
    if (answer !== null) return answer;
  }
  return null;
}
