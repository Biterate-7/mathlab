import { headOf, argsOf } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import type { Reading } from "../grammar";
import type { Action, ChanceModel, ChanceRange } from "../interpret";
import { numberOf, read } from "../phrases";

/**
 * Reads what a question about chance describes: how the values are spread, and
 * which of them are wanted. "Exactly 3 heads in 10 tosses" and "P(X = 3) where
 * X ~ B(10, 0.5)" say the same thing.
 */
const NUMBER = "((?:-|minus |negative )?(?:\\d+(?:\\.\\d+)?(?:\\s*/\\s*\\d+)?%?|(?:zero|nought|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|point|half|third|quarter|fifth|sixth|tenth|a(?= (?:half|third|quarter|fifth|sixth|tenth|hundred)))(?:[ -](?:one|two|three|four|five|six|seven|eight|nine|zero|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|half|third|thirds|quarter|quarters|fifth|fifths|sixth|sixths|tenth|tenths|hundred|point))*(?: percent| per cent)?))";

const valueOf = (written: string | undefined): Reading | null => {
  if (written === undefined) return null;
  const percent = /^(.+?)\s*(?:%|percent|per cent)$/i.exec(written.trim());
  const [reading] = read(percent ? percent[1]! : written.trim(), {}) ?? [];
  const value = reading ? numberOf(reading.json) : null;
  if (!reading || value === null) return null;
  return percent ? { ...reading, json: ["Divide", reading.json, 100], latex: `\\frac{${reading.latex}}{100}` } : reading;
};
const plain = (json: MathJson, latex: string): Reading => ({ json, latex, weight: 1, choices: [] });
const find = (text: string, ...patterns: string[]): Reading | null => {
  for (const pattern of patterns) {
    const m = new RegExp(pattern.replaceAll("#", NUMBER), "i").exec(text);
    const value = valueOf(m?.[1]);
    if (value) return value;
  }
  return null;
};
const isWhole = (reading: Reading): boolean => Number.isInteger(numberOf(reading.json));

const RELATIONS: [RegExp, "=" | "<" | "<=" | ">" | ">="][] = [
  [/(?:at least|no (?:less|fewer) than|not (?:less|fewer) than|a minimum of|greater than or equal to|more than or equal to|>=|≥|\bgeq\b)$/i, ">="],
  [/(?:at most|no more than|not more than|up to|a maximum of|less than or equal to|fewer than or equal to|<=|≤|\bleq\b)$/i, "<="],
  [/(?:more than|greater than|over|above|exceeds?|exceeding|bigger than|larger than|higher than|taller than|heavier than|longer than|older than|>)$/i, ">"],
  [/(?:less than|fewer than|under|below|smaller than|lower than|shorter than|lighter than|younger than|<)$/i, "<"],
  [/(?:exactly|precisely|equals?|equal to|is|getting|get|gets|of|obtaining|rolling|throwing|scoring|having|seeing|be|=)$/i, "="],
];
const THINGS = "(?:success(?:es)?|heads?|tails?|times?|sixe?s?|ones?|wins?|goals?|hits?|people|correct|defective|defects?|failures?|of them)";

/** Which values are asked about. */
function rangeIn(text: string): ChanceRange | null {
  const between = new RegExp(`(?:between|from) ${NUMBER} (?:and|to) ${NUMBER}`, "i").exec(text) ?? new RegExp(`${NUMBER}\\s*(?:<=?|≤)\\s*[a-z]\\s*(?:<=?|≤)\\s*${NUMBER}`, "i").exec(text);
  if (between) {
    const [a, b] = [valueOf(between[1]), valueOf(between[2])];
    if (a && b) return { between: numberOf(a.json)! <= numberOf(b.json)! ? [a, b] : [b, a] };
  }
  const orMore = new RegExp(`${NUMBER} (?:${THINGS} )?or (more|greater|over|above|less|fewer|under|below)`, "i").exec(text);
  if (orMore) {
    const value = valueOf(orMore[1]);
    if (value) return { relation: /^(?:m|g|o|a)/i.test(orMore[2]!) ? ">=" : "<=", value };
  }
  for (const m of text.matchAll(new RegExp(NUMBER, "gi"))) {
    const before = text.slice(0, m.index).replace(/\b(?:a|an|the|only|just)\s*$/i, "").trimEnd();
    // Details of the distribution aren't what is asked about.
    if (/\b(?:probability|chance|mean|average|deviation|sd|sigma|variance|mu|p|n)(?: of(?: success)?| is| being| equal to| equals)?\s*=?$/i.test(before) && !new RegExp(`^\\s*${THINGS}`, "i").test(text.slice(m.index + m[0].length))) continue;
    const relation = RELATIONS.find(([pattern]) => pattern.test(before))?.[1];
    const value = valueOf(m[0]);
    if (value && relation && (relation !== "=" || new RegExp(`^\\s*${THINGS}`, "i").test(text.slice(m.index + m[0].length)) || /(?:exactly|precisely|equals?|equal to|=|\bis)$/i.test(before))) return { relation, value };
  }
  const plainly = find(text, `# ${THINGS}`);
  if (/\bno (?:success|head|tail|six|win|goal)/i.test(text)) return { relation: "=", value: plain(0, "0") };
  if (/\ball (?:success|head|tail|six|win|goal)|\bevery (?:one|time)\b/i.test(text)) return null;
  return plainly ? { relation: "=", value: plainly } : null;
}

function modelIn(text: string): ChanceModel | null {
  // X ~ B(10, 0.4) and N(100, 15^2)
  const symbol = /\b(?:bin(?:omial)?|b)\s*\(\s*([^,()]+)\s*,\s*([^()]+?)\s*\)/i.exec(text);
  if (symbol) {
    const [trials, chance] = [valueOf(symbol[1]), valueOf(symbol[2])];
    if (trials && chance) return { kind: "binomial", trials, chance };
  }
  const bell = /\b(?:normal|n)\s*\(\s*([^,()]+)\s*,\s*([^()]+?)\s*\)/i.exec(text);
  if (bell) {
    const [mean, spread] = [read(bell[1]!, {})?.[0], read(bell[2]!, {})?.[0]];
    if (mean && spread && numberOf(mean.json) !== null && numberOf(spread.json) !== null) {
      // N(μ, σ²) gives the variance.
      const isSquare = headOf(spread.json) === "Power" && argsOf(spread.json)[1] === 2;
      return { kind: "normal", mean, deviation: isSquare ? plain(argsOf(spread.json)[0]!, spread.latex.replace(/\^(?:2|\{2\})$/, "")) : { ...spread, json: ["Sqrt", spread.json], latex: `\\sqrt{${spread.latex}}` } };
    }
  }
  const isBell = /\bnormal(?:ly)?\b|\bgaussian\b|\bbell curve\b|\bstandard deviation\b|\bs\.?d\.?\b|\bsigma\b|\bz\b/i.test(text);
  if (isBell) {
    const variance = find(text, "variance (?:of |is |equals |= ?)?#");
    const deviation = find(text, "(?:standard deviation|std dev|s\\.?d\\.?|sigma|deviation) ?(?:of |is |equals |= ?)?#") ?? (variance && { ...variance, json: ["Sqrt", variance.json] as MathJson, latex: `\\sqrt{${variance.latex}}` });
    const mean = find(text, "(?:mean|average|mu|centred (?:at|on)) ?(?:of |is |equals |= ?)?#");
    const isStandard = /\bstandard normal\b|\bz\b/i.test(text);
    if (deviation && mean) return { kind: "normal", mean, deviation };
    if (isStandard && !deviation && !mean) return { kind: "normal", mean: plain(0, "0"), deviation: plain(1, "1") };
    if (/\bnormal|\bgaussian|\bbell/i.test(text)) return null;
  }
  const trials = find(text, "\\bn ?(?:=|is|equals) ?#", "# (?:independent |fair |coin )?(?:trials?|attempts?|toss(?:es)?|flips?|throws?|rolls?|goes|tries|shots?|questions?|games?|items?|coins?|dice|children|spins?)\\b", "(?:toss(?:ed|ing)?|flip(?:ped|ping)?|roll(?:ed|ing)?|throw(?:n|ing)?|repeated|tried)(?: a| the)?(?: fair)?(?: coin| dice?| it)? # times", "(?:out of|from|in) #(?! ?(?:and|to)\\b)", `of #(?! ?(?:and\\b|to\\b|${THINGS}))`);
  if (!trials || !isWhole(trials)) return null;
  const chance = find(text, "\\bp ?(?:=|is|equals) ?#", "(?:probability|chance|likelihood)(?: of (?:a )?(?:success|winning|a win|a hit|each|one))?(?: is| of| being| equals| =)? #(?! (?:success|head|tail|time|six|win|goal|or more|or fewer|or less))", "(?:success|with|each)(?: rate| probability| chance)?(?: of| is)? #(?= (?:probability|chance)|$|\\s*%)", "# (?:probability|chance) (?:of success|each|of winning)", "(?:each|every)\\b.*?\\b(?:probability|chance) #");
  if (chance && numberOf(chance.json)! <= 1) return { kind: "binomial", trials, chance };
  if (/\bheads?\b|\btails?\b|\bcoins?\b/i.test(text)) return { kind: "binomial", trials, chance: plain(["Rational", 1, 2], "\\frac{1}{2}") };
  if (/\b(?:sixe?s?|fives?|fours?|threes?|twos?|ones?)\b/i.test(text) && /\b(?:die|dice|roll|rolls|rolled|throws?|thrown)\b/i.test(text)) return { kind: "binomial", trials, chance: plain(["Rational", 1, 6], "\\frac{1}{6}") };
  return null;
}

export function chanceIn(written: string): { distribution: ChanceModel; range: ChanceRange } | null {
  const text = written.replace(/[?.!]+$/, "").replace(/\s+/g, " ");
  const distribution = modelIn(text);
  if (!distribution) return null;
  // What describes the distribution would otherwise be taken for the question.
  const asked = text
    .replace(/\b(?:bin(?:omial)?|normal|b|n)\s*\([^()]*\)/gi, " ")
    .replace(new RegExp(`(?:,|with|and|where|if|given)? ?(?:a |an |the )?(?:mean|average|standard deviation|std dev|sd|s\\.d\\.|sigma|mu|variance) ?(?:of |is |equals |= ?)?${NUMBER}`, "gi"), " ")
    .replace(new RegExp(`\\b[np] ?(?:=|is|equals) ?${NUMBER}`, "gi"), " ")
    .replace(new RegExp(`(?:in|out of|from|of) ${NUMBER} (?:independent |fair |coin )?(?:trials?|attempts?|toss(?:es)?|flips?|throws?|rolls?|goes|tries|shots?|questions?|games?|items?|coins?|dice|children|spins?)`, "gi"), " ");
  const range = rangeIn(asked);
  return range && { distribution, range };
}

const MOMENTS: [RegExp, Moment["of"]][] = [
  [/\b(?:standard deviation|std dev|s\.?d\.?)\b/i, "standard-deviation"], [/\bvariance\b|\bvar ?\(/i, "variance"], [/\b(?:expected value|expectation|expected number|mean|average|would you expect|do you expect)\b|\be ?\( ?x ?\)/i, "mean"],
];
type Moment = Extract<Action, { do: "moment" }>;
/** "The expected value of B(10, 0.3)", and of values that are listed with their probabilities. */
export function momentIn(written: string): Moment | null {
  const text = written.replace(/[?.!]+$/, "").replace(/\s+/g, " ");
  // The question usually comes first. "With mean 5" only describes the values.
  const [question] = text.split(/\b(?:with|where|given|if|when)\b/i);
  const undescribed = text.replace(new RegExp(`\\b(?:mean|average|variance|standard deviation|sd)(?: of| is| =|=)? ?${NUMBER}`, "gi"), " ");
  const of = (MOMENTS.find(([pattern]) => pattern.test(question!)) ?? MOMENTS.find(([pattern]) => pattern.test(undescribed)))?.[1];
  if (!of) return null;
  const listed = /^(.*?)\b(?:with|and|having|have|has) (?:the )?(?:probabilit(?:y|ies)|chances?) (?:of )?(.+)$/i.exec(text);
  if (listed) {
    const [values, chances] = [listed[1]!, listed[2]!].map((part) => [...part.matchAll(new RegExp(NUMBER, "gi"))].map((m) => valueOf(m[0])).filter((r) => r !== null));
    if (values!.length > 1 && chances!.length > 1) return { do: "moment", of, distribution: { kind: "listed", values: values!, chances: chances! } };
  }
  const distribution = modelIn(text);
  return distribution && { do: "moment", of, distribution };
}
