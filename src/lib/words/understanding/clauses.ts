import { matchAt, stem, type Concept } from "./lexicon";

/**
 * Finds the separate requests in what was written. "Expand this, simplify it
 * and then differentiate the result" is three of them, in that order. "After
 * expanding it, simplify" is two, and so is "simplify it after expanding", the
 * other way round from how it reads.
 */

/** Ideas that can begin a request of their own. */
const OPENING: ReadonlySet<Concept> = new Set<Concept>([
  "find", "show", "mark", "make", "simplify", "expand", "factorise", "square", "solve", "rearrange", "substitute", "evaluate", "divide", "derivative", "integral", "plot", "draw", "shade", "revolve", "compare", "zoom", "zoomin", "zoomout", "hide", "reveal",
  "add", "round", "shift", "reflect", "stretch", "table", "colour", "change", "bothsides", "partial", "fit", "summary", "transpose", "inverse", "extend", "steps",
]);
/** Words that open a request though the idea they stand for is only a noun, and those that never do. */
const VERBS = /^(?:where|when|how|what|which|who|is|are|does|do|then|now|also|please|replace|remove|delete|multiply|subtract|take|square|double|halve|call|name|rename|swap|switch|set|use|let|move|cut|slice|play|pause|animate|undo|sketch|work|tell|give|increase|decrease|highlight|label|tabulate|say|see|look|state|write|determine|identify)$/i;
const NEVER = /^(?:graph|table|curve|area|answer|result|root|solution|step|stat|summar|value|the|a|an|its|it|this|that|of|by|to|step|working|interval|zero|one|two|mean|more|less|with)s?$/i;

/** Whether words begin by asking for something. */
export function opensRequest(text: string): boolean {
  const words = text.trim().toLowerCase().match(/[a-z]+(?:'[a-z]+)?|\d+|[^\sa-z\d]/g) ?? [];
  const [first] = words;
  if (!first || !/^[a-z]{2,}/.test(first)) return false;
  if (VERBS.test(first)) return true;
  // "For which values of x is this true"
  if (/^(?:for|at|on|in|over|by) (?:what|which|how)\b/i.test(text.trim())) return true;
  if (NEVER.test(first)) return first === "graph" || first === "table" ? /^(?:it|this|that|the|them|both|these|x|y|\d)/.test(words[1] ?? "") : false;
  const match = matchAt(words.map(stem), 0);
  return match !== null && match.concepts.some((c) => OPENING.has(c)) && !/^(?:derivative|integral|gradient|rate|simplest|solution|expansion|factor|quotient|division|inverse|partial|comparison|fraction)s?$/.test(first);
}

/** Where one request can end and the next begin, strongest first. */
const BREAKS = [
  /\s*[.;?!]+\s+(?=[a-z])/gi,
  /[\s,]*\b(?:and )?(?:after (?:that|this|which)|afterwards|once (?:that|this|you have done that|that is done)|following that|when (?:that is|you are) (?:done|finished)|next)\b[\s,]+/gi,
  /[\s,]*\b(?:and|but|or)? ?(?:then|finally|lastly)\b[\s,]*(?:also |finally |lastly )?/gi,
  /[\s,]*\b(?:followed by|as well as|along with|and also|but also|plus also|also)\b[\s,]+/gi,
  /\s*,\s*(?:and|but)?\s*/gi,
  /\s+(?:and|&|so (?:that )?(?:i|we) can(?: also)?)\s+/gi,
];

/** The parts of a sentence that are one phrase, such as "closer and closer to". They aren't cut in two. */
function phrasesIn(text: string): { at: number; end: number }[] {
  const words = [...text.matchAll(/[a-z]+(?:'[a-z]+)?|\d+|[^\sa-z\d]/gi)];
  const stems = words.map((w) => stem(w[0]));
  return words.flatMap((word, i) => {
    const length = matchAt(stems, i)?.length ?? 0;
    const last = words[i + length - 1];
    return length > 2 && last ? [{ at: word.index, end: last.index + last[0].length }] : [];
  });
}

const CONDITION = /^(?:at|when|where|if|for|as|say) (?:the point )?(?:where )?[a-z] ?(?:=|is|equals|is equal to|goes to|tends to|approaches) ?-?[\w.]+$/i;
/** Cuts text wherever one of the breaks is followed by something that asks. */
function cut(text: string): string[] {
  const points: { at: number; end: number; isHard: boolean }[] = [];
  const whole = phrasesIn(text);
  for (const [i, pattern] of BREAKS.entries()) {
    for (const m of text.matchAll(pattern)) {
      const end = m.index + m[0].length;
      if (m.index === 0 || end >= text.length || m[0].trim() === "") continue;
      if (points.some((p) => m.index < p.end && end > p.at) || whole.some((p) => p.at < m.index && p.end > end)) continue;
      const rest = text.slice(end);
      const isHard = i === 0;
      if (!isHard && !opensRequest(rest)) continue;
      // "Where x is 1, what is the tangent" is one question, and its first part says where.
      if (!isHard && CONDITION.test(text.slice(0, m.index))) continue;
      // "1.5" and "e.g. this" aren't the ends of sentences.
      if (isHard && /\b(?:e\.g|i\.e|vs|approx|no|fig|eq)\s*$/i.test(text.slice(0, m.index))) continue;
      points.push({ at: m.index, end, isHard });
    }
  }
  points.sort((a, b) => a.at - b.at);
  const pieces: string[] = [];
  let from = 0;
  for (const { at, end } of points) {
    pieces.push(text.slice(from, at));
    from = end;
  }
  return [...pieces, text.slice(from)].map((p) => p.trim()).filter(Boolean);
}

const DOING = "(?:[a-z]+ing|you|we|i|having)";
/** Puts what is said to come first, first. */
function inOrder(piece: string): string[] {
  const clean = (words: string) => words.trim().replace(/^(?:you|we|i)(?: have| do)? /i, "").replace(/^(?:having )/i, "").trim();
  let m = new RegExp(`^(?:after|once|having|when) (?=${DOING}\\b)(.+?),\\s*(.+)$`, "i").exec(piece);
  if (m && opensRequest(clean(m[1]!)) && opensRequest(m[2]!)) return [clean(m[1]!), m[2]!];
  m = new RegExp(`^before (?=${DOING}\\b)(.+?),\\s*(.+)$`, "i").exec(piece);
  if (m && opensRequest(clean(m[1]!)) && opensRequest(m[2]!)) return [m[2]!, clean(m[1]!)];
  m = new RegExp(`^(.+?),? (?:but )?(?:after|once)(?: first)? (?=${DOING}\\b)(.+)$`, "i").exec(piece);
  if (m && opensRequest(clean(m[2]!))) return [clean(m[2]!), m[1]!];
  m = new RegExp(`^(.+?),? (?:but )?before (?=${DOING}\\b)(.+)$`, "i").exec(piece);
  if (m && opensRequest(clean(m[2]!)) && opensRequest(m[1]!)) return [m[1]!, clean(m[2]!)];
  // "Before you differentiate it expand it", without a comma to say where one stops.
  m = new RegExp(`^(before|after) (?=${DOING}\\b)(.+)$`, "i").exec(piece);
  if (m) {
    const words = clean(m[2]!).split(" ");
    for (let i = words.length - 1; i > 1; i -= 1) {
      const [one, two] = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      if (opensRequest(two) && opensRequest(one)) return /^before/i.test(m[1]!) ? [two, one] : [one, two];
    }
  }
  m = /^(.+?),? but (?:first|1st) (.+)$/i.exec(piece);
  if (m && opensRequest(m[2]!)) return [m[2]!, m[1]!];
  return [piece];
}

export function clausesOf(text: string): string[] {
  // Order is worked out before the commas are taken for breaks.
  const whole = inOrder(text);
  return whole.flatMap((part) => cut(part)).flatMap(inOrder);
}

/**
 * "For x squared plus 5 x plus 6, find the roots" gives what the rest is about
 * before asking for anything.
 */
export function givenIn(text: string): { given: string; rest: string } | null {
  const m = /^(?:for|given(?: that)?|let|consider|with|take|using|suppose|if(?: we have)?|we have|i have|start with|starting with|look at|here is)(?: the)?(?: function| curve| equation| expression| graph)?\s+(.+?)\s*(?:[,:;]|\band\b|\.\s)\s*(.+)$/i.exec(text);
  return m && opensRequest(m[2]!) ? { given: m[1]!, rest: m[2]! } : null;
}
