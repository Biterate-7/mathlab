import type { MathJson } from "@/lib/math/types";
import { writeLatex } from "@/lib/math/write-latex";
import { parseWords, variablesIn, type Reading } from "../grammar";
import { CONFIDENCE, interpret, type Action, type Interpretation, type InterpretOptions, type Target } from "../interpret";
import { annotate, type Annotated } from "./annotate";
import { chanceIn, momentIn } from "./chance";
import { clausesOf, givenIn, opensRequest } from "./clauses";
import { measuresIn, PROPERTIES, Sentence, weigh, type Guess } from "./intents";
import { normalise, withoutManners, type Normalised } from "./normalise";
import { problemWith, recordOf, type Operation } from "./operation";

/**
 * Turns what was written into a plan: one operation or several, in the order
 * they are to be done. The stages are kept apart so that each can be tested and
 * improved alone:
 *
 *   normalise   puts the words into a regular form
 *   annotate    marks the ideas, the mathematics and the details in them
 *   weigh       works out what is being asked for
 *   clausesOf   finds the separate requests, and the order they come in
 *   recordOf    writes out what each one wants, to be checked
 *
 * What "this" refers to is settled later, against the page, when each
 * operation's turn comes.
 */
export interface Understanding {
  operations: Operation[];
  /** Parts of what was written that made no sense, while others did. */
  missed: string[];
  /** Why the plan can't be carried out at all, if it can't. */
  problem: string | null;
}

/** Beyond this, it is an essay rather than a request. */
const LONGEST = 400;
/** How much of a sentence has to be accounted for to act on it, and to suggest it. */
const SURE = 0.85;
const LIKELY = 0.72;

interface Meaning {
  meaning: Interpretation;
  /** The intent that was recognised, by name. Null when the exact rules settled it. */
  intent: string | null;
  words: string;
  /** Whether it names nothing to work on, not even "it". */
  isImplied: boolean;
}

/** Said of the mathematics rather than asked for: "the area under the curve is 4". */
const SAYS = /(?<!^)\b(?:is|are|was|were|has|equals?|means|becomes|gives|shows|follows|did|cannot|will|would|must|because|since|therefore|so that|implies)\b/i;
const WISHES = /\b(?:should|needs? to|has to|ought to|must) be\b|\b(?:is|looks|are) (?:a bit |much |way |far )?too (?:small|big|large|tiny|huge|short|tall|wide|narrow)\b/i;
/** "The remainder when it is divided by x" and "gradient when x is 2" ask, though there is an "is" in them. */
const CONDITION = /(?<!^)\b(?:(?:when|if|where|that|which|once|after)\b.*$|(?:at|from|between|for|to|and) [a-z] (?:is|equals?|=)(?= ))/gi;
/** "If x is 2, what is this" */
const ASKS = /\b(?:what|how much|how many|which)\b.*\b(?:is|are|does|do|am|would|will|can)\b/i;
export const isStatement = (text: string): boolean => !opensRequest(text) && SAYS.test(text.replace(CONDITION, " ")) && !WISHES.test(text) && !ASKS.test(text);
/** Someone writing down what they themselves are doing. */
const NARRATED = /^(?:i|we|you|they|he|she)(?:'m|'re|'ll| am| are| will)?\b/i;

/** "Find dy/dx" wants it worked out, where dy/dx alone is written down. */
const NOTATION = /^\W*(?:please )?(?:find|get|work out|what(?:'s| is)|calculate|determine|compute|evaluate|give me|show me)\b.*(?:\bdy ?(?:\/|by|over) ?dx\b|\bd\^?2 ?y|\bd squared y|\bf ?'|\bf (?:double )?(?:prime|dash)\b)/i;
const targetIn = (action: Action): Target | null => ("target" in action ? action.target : null);
const isCurrent = (action: Action): boolean => targetIn(action)?.ref === "current";
/** Whether it asks for the derivative, or for what the derivative came from. */
const isParticular = (action: Action): boolean => { const target = targetIn(action); return target?.ref === "current" && target.as !== undefined; };
const withTarget = (action: Action, target: Target): Action => ({ ...action, target }) as Action;

const confidenceOf = (score: number, { repairs, guesses }: Normalised): number => {
  const sure = score >= SURE ? 0.92 : 0.45 + (score - LIKELY) * 0.6;
  // A wild guess at the spelling is always checked.
  return Math.min(sure * 0.97 ** (repairs + guesses.length), guesses.some((g) => !g.isPlain) ? 0.6 : 1);
};

/** Two readings that fit equally well, and that would do different things. */
function rivalsOf(guesses: Guess[]): Guess[] {
  const [best] = guesses;
  if (!best) return [];
  const found = [best];
  for (const other of guesses.slice(1)) {
    if (best.score - other.score > 0.02 || other.score < SURE) break;
    if (found.every((g) => JSON.stringify(g.action) !== JSON.stringify(other.action))) found.push(other);
  }
  return found;
}

function whyNotDrawn({ text, why, name }: NonNullable<Annotated["broken"]>): string {
  switch (why) {
    case "unknown-function": return `“${text}” can’t be drawn, because MathLab doesn’t know a function called ${name}.`;
    case "unclosed": return `“${text}” can’t be drawn, because one of its brackets isn’t closed.`;
    case "unopened": return `“${text}” can’t be drawn, because it has a closing bracket too many.`;
    case "unfinished": return `“${text}” can’t be drawn, because it stops part way.`;
    case "misplaced": return `“${text}” can’t be drawn as it is written. Something is missing, or there is a sign too many.`;
  }
}

const LABELS: Record<string, string> = { normal: "The line at right angles to the curve", probability: "The normal distribution", differentiate: "Differentiate it", integrate: "Integrate it" };
const labelOf = ({ intent }: Guess) => LABELS[intent.id] ?? `${intent.id[0]!.toUpperCase()}${intent.id.slice(1).replaceAll("_", " ")}`;

/** Other ways of saying that one thing is to stand where another does. */
function asChange(asked: string, options: InterpretOptions): Interpretation | null {
  const text = asked.replace(/,? instead$/i, "");
  const reads = (part: string) => parseWords(part, options.preferences).status === "read";
  const change = (from: string, to: string): Interpretation | null => {
    if (!reads(from.replace(/^(?:the )?coefficient of /i, "")) || !reads(to)) return null;
    const meaning = interpret(`change ${from} to ${to}`, options);
    return meaning.intent === "correction" ? meaning : null;
  };
  const swapped = /^(?:swap|switch|exchange|trade)(?: out)? (?:an? |the )?(.+?) (?:for|with) (?:an? |the )?(.+)$/i.exec(text);
  if (swapped) return change(swapped[1]!, swapped[2]!);
  const should = /^(?:the |that )?(.+?) (?:should|ought to|needs to|has to|must) (?:be|have been) (?:an? |the )?(.+)$/i.exec(text);
  if (should) return change(should[1]!, should[2]!);
  const said = /^(?:it|that|this) (?:should|ought to|was meant to|is meant to|needs to|must) (?:say|be|read|have) (?:an? |the )?(.+?),? (?:instead of|rather than|and not|not) (?:an? |the )?(.+)$/i.exec(text);
  if (said) return change(said[2]!, said[1]!);
  const altered = /^(?:alter|amend|edit|update|modify|adjust|correct) (?:the |that )?(.+?) (?:to|into|to be) (?:an? |the )?(.+)$/i.exec(text);
  if (altered) return change(altered[1]!, altered[2]!);
  const instead = /^(?:use|put|write|have|make it|i want) (?:an? |the )?(.+?) (?:instead of|rather than|in place of) (?:an? |the )?(.+)$/i.exec(text);
  if (instead) return change(instead[2]!, instead[1]!);
  const coefficient = /^make (?:the )?(coefficient of .+?) (?:equal (?:to )?|be )?(?:an? )?(\S+)$/i.exec(text);
  if (coefficient) return change(coefficient[1]!, coefficient[2]!);
  // "Make the 2 a 5", "make x squared x cubed": there has to be only one place to divide it.
  const make = /^make (?:the |that )?(.+)$/i.exec(text)?.[1]?.split(" ") ?? [];
  const ways = make.flatMap((_, i) => {
    const [from, to] = [make.slice(0, i).join(" "), make.slice(i).join(" ").replace(/^(?:an?|into|be) /i, "")];
    return i > 0 && /^(?:an?|into|be)$/i.test(make[i]!) === make.some((w, k) => k > 0 && /^(?:an?|into|be)$/i.test(w)) && reads(from) && reads(to) && !/^(?:squared|cubed|plus|minus|times|over)\b/i.test(to) ? [[from, to] as const] : [];
  });
  return ways.length === 1 ? change(ways[0]![0], ways[0]![1]) : null;
}

const SIZES: [RegExp, string][] = [
  [/ ?(?:>=|≥) ?/, ">="], [/ ?(?:<=|≤) ?/, "<="], [/ ?> ?/, ">"], [/ ?< ?/, "<"], [/ ?= ?/, "="],
  [/ (?:is |be |are |gets? |become |becomes )?(?:(?:more|greater|bigger|larger|higher) than|above|over) (?!or equal)/i, ">"], [/ (?:is |be |are |gets? |become |becomes )?(?:(?:less|smaller|lower|fewer) than|below|under) (?!or equal)/i, "<"],
  [/ (?:is |be |are )?(?:at least|no less than|greater than or equal to|more than or equal to) /i, ">="], [/ (?:is |be |are )?(?:at most|no more than|less than or equal to) /i, "<="], [/ (?:equals?|(?:is |be )?equal to|is|become|becomes|make|give) /i, "="],
];
/** "When is 2x + 1 more than 7" and "for what x is 2x + 1 equal to 7" ask for the values that make it so. */
function asCondition(text: string, options: InterpretOptions): Interpretation | null {
  // "Find x if 3x − 5 = 7", unless it only says what x is.
  const named = /^(?:(?:find|get|work out|determine|give me|what is|what's|solve for|tell me) )?([a-z])(?: is)?,? (?:if|when|where|given|given that|such that|so that) (.+)$/i.exec(text);
  const m = named && new RegExp(`${named[1]!}`, "i").test(named[2]!) && !new RegExp(`^${named[1]!} ?(?:=|is|equals)`, "i").test(named[2]!) ? ["", named[2]!] : /^(?:when|where|for (?:what|which)(?: values?)?(?: of)?(?: [a-z])?|(?:what|which) (?:values? of )?[a-z] (?:makes?|gives?)) (?:is |does |are |do |will )?(.+)$/i.exec(text);
  if (!m) return null;
  const rest = ` ${m[1]!}`;
  for (const [pattern, sign] of SIZES) {
    const at = pattern.exec(rest);
    if (!at) continue;
    const [left, right] = [rest.slice(0, at.index).trim(), rest.slice(at.index + at[0].length).trim()];
    const [a, b] = [parseWords(left, options.preferences), parseWords(right, options.preferences)];
    if (a.status !== "read" || b.status !== "read" || (!named && !/[a-z\d].*[\s\d^+*/-]/i.test(left)) || variablesIn(a.readings[0]!.json).length === 0) return null;
    const meaning = interpret(`solve ${left} ${sign} ${right}${named && sign === "=" ? ` for ${named[1]!}` : ""}`, options);
    return meaning.intent === "instruction" ? meaning : null;
  }
  return null;
}

/** "2, 4, 4, 7, 8" or "my numbers are 2, 4, 4, 7 and 8": numbers to ask things about, with nothing asked yet. */
function numbersIn({ parts }: Sentence): Reading[][] | null {
  const values = parts.lists.flat();
  const isOnly = parts.unknown.length === 0 && parts.spans.length === values.length && !parts.at && !parts.range && !parts.amount && parts.ideas.every((i) => i.concepts.some((c) => c === "data" || c === "equal" || c === "count" || c === "where"));
  return isOnly && values.length > 2 && parts.lists.length === 1 ? parts.lists : null;
}

function meaningOf(written: string, options: InterpretOptions): Meaning {
  const typed = interpret(written, options);
  const normal = normalise(written);
  const asked = withoutManners(normal.text);
  // With the spelling put right, the exact rules may know it after all.
  const isKnown = typed.confidence >= CONFIDENCE.ask && ["instruction", "reference", "correction", "expression"].includes(typed.intent);
  // "10C3" is a way of writing that only the normaliser knows.
  const isShorthand = /\b\d+ ?[CP] ?\d+\b/.test(written) && normal.text !== written;
  // So may they once "can you" and "for me" are gone.
  const respelt = isShorthand || (!isKnown && asked !== written) ? interpret(asked, options) : null;
  const exact: Interpretation = isShorthand ? respelt! : respelt?.intent === "instruction" || (respelt?.intent === "correction" && respelt.confidence >= CONFIDENCE.ask) ? { ...respelt, confidence: Math.min(respelt.confidence, confidenceOf(1, normal)) } : typed;
  const plainly = (meaning: Interpretation, isImplied = false): Meaning => ({ meaning, intent: null, words: written, isImplied });
  if (exact.intent === "control" || exact.intent === "noise" || written.length > LONGEST) return plainly(exact);

  const sentence = new Sentence(annotate(asked, options), options, asked);
  const guesses = weigh(sentence);
  const [best] = guesses;
  const { isImplied } = sentence;
  // Putting a number in place of a letter is working out a value, not putting a mistake right.
  if (exact.intent === "correction" && exact.edits.length === 1 && exact.edits[0]!.kind === "replace") {
    const { from, to } = exact.edits[0]!;
    if (typeof from === "string" && /^[a-z]$/i.test(from) && variablesIn(to).length === 0) {
      return { meaning: { intent: "instruction", action: { do: "substitute", symbol: from, value: [{ json: to, latex: writeLatex(to), weight: 1, choices: [] }], from: null, target: { ref: "current" } }, confidence: 0.92 }, intent: "substitute", words: written, isImplied };
    }
  }
  const isUnread = exact.confidence < CONFIDENCE.ask || !["instruction", "reference", "correction", "expression"].includes(exact.intent);
  const isPutIn = exact.intent === "instruction" && exact.action.do === "substitute";
  if (isUnread || isPutIn) {
    // "Find t when v = u + at" wants t from the formula. "Find y when x = 3" puts the 3 in.
    const condition = asCondition(asked, options);
    if (condition) return { meaning: { ...condition, confidence: Math.min(condition.confidence, confidenceOf(1, normal)) }, intent: "solve", words: written, isImplied };
    const changed = isPutIn ? null : asChange(asked, options);
    if (changed) return { meaning: { ...changed, confidence: Math.min(changed.confidence, confidenceOf(1, normal)) }, intent: "change", words: written, isImplied };
  }
  // "P(X < 3) where X ~ B(10, 0.4)", and "scores are normal with mean 100 …, find the probability of more than 120"
  const chance = isUnread && (/\bP ?\(|[~∼]/.test(written) || sentence.has("probability")) ? chanceIn(asked) : null;
  if (chance) return { meaning: { intent: "instruction", action: { do: "probability", ...chance }, confidence: confidenceOf(1, normal) }, intent: "probability", words: written, isImplied };
  // E(X) is the expected value of X, and not e times x.
  const isExpectation = /\bE ?\( ?X ?\)/.test(written);
  const moment = (isUnread || isExpectation) && (/\b(?:expect|expected|expectation|binomial|normal|distribution|probabilities)\b|\bE ?\( ?X|[~∼]|\b[BN] ?\(/.test(written)) ? momentIn(asked) : null;
  if (moment) return { meaning: { intent: "instruction", action: moment, confidence: confidenceOf(1, normal) }, intent: "moment", words: written, isImplied };
  if (isExpectation) {
    const action: Action = { do: "incomplete", message: "Say what X can be, and how likely each value is.", instead: ["The expected value of B(10, 0.3)", "The expected value of 1, 2, 3 with probabilities 0.2, 0.5, 0.3"] };
    return { meaning: { intent: "instruction", action, confidence: confidenceOf(1, normal) }, intent: "moment", words: written, isImplied };
  }
  const lists = isUnread ? numbersIn(sentence) : null;
  if (lists) return { meaning: { intent: "instruction", action: { do: "data", lists }, confidence: 0.92 }, intent: "data", words: written, isImplied };
  if (!best) return plainly(exact, isImplied);
  // Part of an equation drawn as if it were the whole would be the wrong graph.
  const { broken } = sentence.parts;
  if (broken && isUnread && best.action.do === "graph" && best.score >= LIKELY) {
    return { meaning: { intent: "instruction", action: { do: "incomplete", message: whyNotDrawn(broken), instead: [] }, confidence: confidenceOf(1, normal) }, intent: best.intent.id, words: written, isImplied };
  }
  const told = (action: Action, score: number, intent: string): Meaning => ({ meaning: { intent: "instruction", action, confidence: confidenceOf(score, normal) }, intent, words: written, isImplied });

  const isOfVectors = best.intent.group === "geometry" && best.score >= 0.95 && best.action.do === "vector";
  // The double integral isn't twice the integral. Written down, or between limits, it is notation like any other.
  const isNotation = (exact.intent === "expression" && exact.readings[0]!.json === "") || (exact.intent === "instruction" && exact.action.do === "evaluate" && exact.action.target.ref === "math" && exact.action.target.readings[0]!.json === "");
  if (best.intent.group === "unsupported" && !isNotation && /\b(?:double|triple|line|surface|multiple|iterated|repeated) integrals?\b/i.test(asked)) return told(best.action, 1, best.intent.id);
  // "|z|" of a complex number that was never given a name is the one being worked on.
  if (exact.intent === "instruction" && exact.action.do === "evaluate" && exact.action.target.ref === "math" && /^(?:\|z\||\\left\|z\\right\|)$/.test(exact.action.target.readings[0]!.latex)) {
    return told({ do: "complex", operation: "modulus", target: { ref: "named", name: "z" } }, 1, "modulus");
  }
  if (exact.intent === "instruction" || exact.intent === "reference") {
    // "Where does it hit zero" asks for its roots, not where it meets the line y = 0.
    const isMeetingZero = exact.action.do === "compare" && best.intent.id === "roots";
    // "Work out x" asks what x is, and there is no sum in it.
    const isForLetter = exact.action.do === "evaluate" && best.action.do === "solve" && targetIn(exact.action)?.ref !== "current" && sentence.letters.length > 0;
    // "What outputs can I get" isn't about the number i.
    const isPronoun = "target" in exact.action && exact.action.target.ref === "math" && exact.action.target.readings[0]!.json === "i" && /\b(?:can|do|should|could|will|if|that|did|am|would|have) i\b/i.test(written);
    const isWider = (exact.action.do === "solve" && (best.intent.id === "domain" || best.intent.id === "range")) || (exact.action.do === "analyse" && exact.action.aspect === "domain" && best.intent.id === "range") || (exact.action.do === "analyse" && best.action.do === "extreme") || (exact.action.do === "between" && best.action.do === "area" && best.score >= 0.95)
      || (exact.action.do === "differentiate" && best.action.do === "differentiate" && best.action.order > exact.action.order) || (exact.action.do === "graph" && best.intent.id === "add_to_graph" && best.score >= 0.95)
      || (exact.action.do === "evaluate" && best.action.do === "differentiate" && NOTATION.test(written))
      // "The limit at 0" is not the value at 0.
      || (exact.action.do === "substitute" && best.action.do === "limit" && sentence.has("limit"))
      // Sigma is a standard deviation to a statistician, and a shorter graph isn't a simpler formula.
      || (exact.action.do === "evaluate" && best.action.do === "statistics" && /\bsigma\b/i.test(asked)) || (exact.action.do === "transform" && best.intent.id === "resize" && best.score >= 0.95);
    if (exact.confidence < CONFIDENCE.ask || isMeetingZero || isForLetter || isPronoun || isWider || (exact.action.do === "evaluate" && isOfVectors)) return told(best.action, best.score, best.intent.id);
    // The rules know the usual wordings exactly. The ideas in the words may still say more: which of the points, and of what.
    const isSame = exact.action.do === best.action.do && isCurrent(exact.action) && isCurrent(best.action) && best.score >= 0.95;
    const isFuller = isSame && ("only" in best.action || isParticular(best.action)) && !isParticular(exact.action);
    return { meaning: isFuller ? { ...exact, action: best.action } : exact, intent: best.action.do === exact.action.do ? best.intent.id : null, words: written, isImplied };
  }
  // "The magnitude of (3, 4)" isn't something that can be written down as it is.
  // Of a complex number, "the modulus of 3 + 4i" has only one sense.
  const isOfComplex = best.action.do === "complex" && best.score >= 0.95 && best.action.target.ref === "math";
  if (exact.intent === "expression" && (isOfVectors || isOfComplex)) return told(best.action, best.score, best.intent.id);
  if (exact.intent === "expression") return plainly(exact);
  if (exact.intent === "correction") return best.intent.group === "workspace" && best.score >= 0.95 ? told(best.action, best.score, best.intent.id) : plainly(exact);

  // Nothing the rules know. A sentence that only says something isn't a request.
  if (isStatement(asked) || (NARRATED.test(asked) && exact.intent === "explanation")) return plainly(exact, isImplied);
  if (best.score < LIKELY) return plainly(exact, isImplied);
  const rivals = rivalsOf(guesses);
  if (rivals.length > 1) return told({ do: "either", ways: rivals.map((g) => ({ label: labelOf(g), action: g.action })) }, best.score, best.intent.id);
  return told(best.action, best.score, best.intent.id);
}

const isUnderstood = ({ meaning }: Meaning): boolean =>
  (meaning.intent === "instruction" || meaning.intent === "reference" || meaning.intent === "correction" || meaning.intent === "expression") && meaning.confidence >= CONFIDENCE.ask;

// ------------------------------------------------- several things at once

const JOIN = /^(?:\s*(?:at|when|where) (?:[a-z] ?(?:=|equals|is) ?)?[\w.-]+)?[\s,&]*(?:and|or|plus|as well as|along with|also|then|both)?[\s,]*(?:(?:the|its|any|all|also|both|their|find|then|equation of|value of|coordinates of|position of)\s+)*$/i;

/** "Find the domain, range and asymptotes of this" asks for three things of one. */
function listOf(written: string, options: InterpretOptions): Meaning[] | null {
  const normal = normalise(written);
  const asked = withoutManners(normal.text);
  const s = new Sentence(annotate(asked, options), options, asked);
  const { ideas, words, unknown } = s.parts;
  if (unknown.length > 0 || s.any("mark", "zoom", "zoomin", "zoomout", "hide", "probability", "steps")) return null;
  const orders = /\b(?:first and (?:the )?second|first,? second and third) derivatives?\b/i.exec(asked);
  const told = (action: Action, intent: string): Meaning => ({ meaning: { intent: "instruction", action, confidence: confidenceOf(1, normal) }, intent, words: written, isImplied: s.isImplied });
  if (orders) {
    const target = s.target({ isDerivative: true });
    return (/third/i.test(orders[0]) ? [1, 2, 3] : [1, 2]).map((order) => told({ do: "differentiate", variable: s.variable, order, at: null, target: order === 1 ? target : { ref: "current" } }, "differentiate"));
  }
  const found: { from: number; to: number; intent: string; action: Action }[] = [];
  const isData = s.subjects.every((x) => variablesIn(x.readings[0]!.json).length === 0) && s.numbers.length > 1;
  for (const idea of ideas) {
    const measure = isData || s.any("data", "table") ? measuresIn(idea.concepts) : null;
    if (measure) {
      const action = measure.act(s);
      found.push({ from: idea.from, to: idea.to, intent: measure.id, action });
      continue;
    }
    const property = isData ? undefined : PROPERTIES.find((p) => idea.concepts.includes(p.concept));
    if (property) found.push({ from: idea.from, to: idea.to, intent: property.concept, action: property.act(s) });
  }
  const isListed = found.every((item, i) => i === 0 || JOIN.test(asked.slice(words[found[i - 1]!.to - 1]!.end, words[item.from]!.at)));
  const distinct = found.filter((item, i) => found.findIndex((other) => JSON.stringify(other.action) === JSON.stringify(item.action)) === i);
  if (distinct.length < 2 || !isListed) return null;
  // The highest and lowest points come from the same piece of work.
  const isTurning = (a: Action) => a.do === "analyse" && a.aspect === "stationary_points";
  const turning = distinct.filter((d) => isTurning(d.action));
  const kept = turning.length > 1 ? distinct.filter((d) => d === turning[0] || !isTurning(d.action)).map((d) => (d === turning[0] && d.action.do === "analyse" ? { ...d, action: { do: "analyse", aspect: d.action.aspect, target: d.action.target } as Action } : d)) : distinct;
  return kept.length < 2 ? null : kept.map((d) => told(d.action, d.intent));
}

/** Algebra, where each step works on what the last one gave. */
const CHAINED: ReadonlySet<Action["do"]> = new Set<Action["do"]>(["transform", "solve", "both-sides", "substitute", "evaluate", "move"]);

/** A graph's ends are plain numbers. One that was written as 2π is put back, so that what is worked out from it is exact. */
function exactly(value: number): MathJson {
  const twelfths = (value / Math.PI) * 12;
  const n = Math.round(twelfths);
  if (n === 0 || Math.abs(twelfths - n) > 1e-9 * Math.abs(n)) return value;
  const common = (a: number, b: number): number => (b === 0 ? Math.abs(a) : common(b, a % b));
  const shared = common(n, 12);
  const [top, bottom] = [n / shared, 12 / shared];
  const whole: MathJson = top === 1 ? "Pi" : ["InvisibleOperator", top, "Pi"];
  return bottom === 1 ? whole : ["Divide", whole, bottom];
}

/**
 * Settles what each step works on when it isn't said. "Expand and simplify
 * (x + 1)²" names it once, at the end, and "integrate it from 0 to 3 and show
 * the area" gives the ends once, at the start.
 */
function linked(steps: Meaning[]): Meaning[] {
  const next = [...steps];
  const actionOf = (m: Meaning | undefined): Action | null => (m && "action" in m.meaning ? m.meaning.action : null);
  const put = (i: number, action: Action) => (next[i] = { ...next[i]!, meaning: { ...next[i]!.meaning, action } as Interpretation });
  const named = next.findIndex((m) => { const a = actionOf(m); return m.meaning.intent === "expression" || (a !== null && "target" in a && a.target.ref === "math"); });
  const [first, holder] = [actionOf(next[0]), actionOf(next[named])];
  if (named > 0 && first && holder && "target" in holder && next.slice(0, named).every((m) => m.isImplied && actionOf(m) !== null && isCurrent(actionOf(m)!))) {
    for (let i = 0; i < named; i += 1) if (i === 0 || !CHAINED.has(actionOf(next[i])!.do)) put(i, withTarget(actionOf(next[i])!, holder.target));
    if (CHAINED.has(first.do) && CHAINED.has(holder.do)) put(named, withTarget(holder, { ref: "current" }));
  }
  let ends: { from: unknown; to: unknown } | null = null;
  for (let i = 0; i < next.length; i += 1) {
    const action = actionOf(next[i]);
    if (!action) continue;
    if ((action.do === "integrate" || action.do === "area" || action.do === "between" || action.do === "revolve") && isCurrent(action.do === "between" ? { ...action, target: action.targets[0]! } as unknown as Action : action)) {
      if (action.from !== null) ends = { from: action.from, to: action.to };
      else if (ends && action.do !== "integrate") put(i, { ...action, ...ends } as Action);
    }
    if (action.do === "graph" && action.range) ends = { from: exactly(action.range[0]), to: exactly(action.range[1]) };
  }
  return next;
}

/** Whether a step uses what came before it in the same request. */
function waitsFor(steps: Meaning[], i: number): number[] {
  const { meaning } = steps[i]!;
  if (i === 0) return [];
  if (meaning.intent === "expression") return [];
  if (!("action" in meaning)) return [i - 1];
  const { action } = meaning;
  const targets = ["target" in action ? action.target : null, ..."targets" in action ? action.targets : []].filter((t) => t !== null);
  if (targets.length > 0 && targets.every((t) => t.ref === "math")) return [];
  // Several questions about one function don't wait for each other's answers, only for whatever wrote it down.
  const isQuestion = (m: Meaning) => "action" in m.meaning && ["analyse", "solve", "tangent", "area", "between", "table", "graph", "mark", "extreme", "compare", "statistics"].includes(m.meaning.action.do);
  if (isQuestion(steps[i]!)) {
    let before = i - 1;
    while (before >= 0 && isQuestion(steps[before]!)) before -= 1;
    return before >= 0 ? [before] : [];
  }
  return [i - 1];
}

function planOf(steps: Meaning[], missed: string[]): Understanding {
  const operations = steps.map(({ meaning, intent, words }, i): Operation => ({ meaning, record: recordOf(meaning, words, i, intent, waitsFor(steps, i).map((k) => `op${k + 1}`)) }));
  return { operations, missed, problem: problemWith(operations) };
}

const NAMED = /^(?:(?:here (?:is|are)|take|use|consider|given|we have|i have|i've got|let's (?:use|take|look at)|the|a|an|my|two|these|some) )*(?:vectors?|points?|functions?|expressions?|equations?|matrix|matrices|curves?|lines?|numbers?|data(?: ?set)?|values?|results?|scores?|marks?|heights?|ages?|weights?|times?):? (?:(?:is|are|was|were) )?(?=.)/i;
function thingsIn(written: string, options: InterpretOptions): Meaning[] | null {
  const text = written.replace(NAMED, "");
  if (text === written) return null;
  const parts = annotate(text, options);
  const { spans, ideas, unknown } = parts;
  const lists = numbersIn(new Sentence(parts, options, text));
  if (lists) return [{ meaning: { intent: "instruction", action: { do: "data", lists }, confidence: 0.92 }, intent: "data", words: written, isImplied: false }];
  if (spans.length === 0 || ideas.length > 0 || unknown.length > 0 || spans.some((s) => s.readings[0]!.json === null)) return null;
  return spans.map((span) => ({ meaning: { intent: "expression", readings: span.readings, confidence: 0.92 }, intent: null, words: span.text, isImplied: false }));
}

export function understand(entry: string, options: InterpretOptions = {}): Understanding {
  const written = entry.replace(/\s+/g, " ").trim();
  const whole = meaningOf(written, options);
  const { meaning } = whole;
  if (meaning.intent === "control" || meaning.intent === "noise" || meaning.intent === "expression" || written.length > LONGEST) return planOf([whole], []);
  // A question about chance often comes in two sentences, and either means little without the other.
  const isChance = "action" in meaning && (meaning.action.do === "probability" || meaning.action.do === "moment");
  const isSettled = whole.intent === null && isUnderstood(whole) || meaning.intent === "reference" || isChance || meaning.intent === "correction";

  // "The vectors (1, 2) and (3, 4)" gives two things to work on.
  if (!isUnderstood(whole)) {
    const things = thingsIn(written, options);
    if (things) return planOf(things, []);
  }
  if (!isSettled) {
    const text = withoutManners(normalise(written).text);
    const start = givenIn(text);
    const pieces = start ? [start.given, ...clausesOf(start.rest)] : clausesOf(text);
    if (pieces.length > 1) {
      // Each may itself ask for several things.
      const read = pieces.flatMap((piece, i): (Meaning & { piece: string })[] => {
        const list = i === 0 && start ? null : listOf(piece, options);
        return (list ?? [meaningOf(piece, options)]).map((m) => ({ ...m, piece }));
      });
      const good = read.filter(isUnderstood);
      const hasRequest = good.some((m) => m.meaning.intent !== "expression");
      // What comes after something that made no sense may depend on it, but what came before doesn't.
      const isFit = good.length === read.length || (good.length * 2 >= read.length && isUnderstood(read[0]!));
      if (hasRequest && isFit) return planOf(linked(good), [...new Set(read.filter((m) => !isUnderstood(m)).map((m) => m.piece))]);
    }
  }
  const list = whole.intent !== null || !isUnderstood(whole) ? (isStatement(withoutManners(normalise(written).text)) ? null : listOf(written, options)) : null;
  // One request that already covers everything asked for is better than several.
  const isPicture = "action" in meaning && ["mark", "change-graph", "compare", "between", "table", "vector"].includes(meaning.action.do) && isUnderstood(whole);
  if (list && !isPicture) return planOf(linked(list), []);
  return planOf([whole], []);
}
