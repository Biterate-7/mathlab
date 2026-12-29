import { headOf } from "@/lib/math/mathjson";
import { readDiagram } from "./diagram-words";
import { interpret, type InterpretOptions } from "./interpret";
import { read } from "./phrases";
import { slips } from "./spelling";
import { isMaths, tidy, tokenise } from "./tokens";

/** What to offer when something isn't understood. Everything offered is something MathLab would do if it were written. */

/** What there is on the page to work on. */
export interface Surroundings {
  expressions: number;
  hasFigure: boolean;
  hasDiagram?: boolean;
}
const MOST = 3;
export { slips };

// --------------------------------------------------------------- spelling

const WORDS = (
  "differentiate derivative integrate integral factorise factorize expand simplify solve substitute evaluate rearrange compare calculate gradient tangent normal matrix matrices determinant inverse transpose eigenvalues " +
  "table values steps working graph sketch plot draw create visualise visualize animate pause rotate revolve sphere cylinder cuboid cube cone plane radius diameter height width length rectangles trapezium trapeziums strips riemann " +
  "surface volume solid intercepts asymptotes symmetry domain range stationary turning points maximum minimum function functions curve curves equation equations expression limit limits infinity complete square between under about axis " +
  "triangle triangles circle circles isosceles equilateral rectangle parallelogram rhombus trapezium pentagon hexagon octagon polygon perpendicular parallel bisector midpoint diagonal diagonals perimeter circumference reflect enlarge translate diagram " +
  "degrees double halve remove change increase decrease extend squared cubed plus minus times divided equals logarithm cosine sine tangent"
).split(" ");
/** Ordinary words that are a slip away from one of those. */
const ORDINARY = "with within width this that then there their where what when which while since sing single make take give from into have does show some same than them time times line lines point value degree place plant plate trace phone alone gone bone came game shape volume stable able cable fable label weight right light eight night draws drew grape carve serve nerve verse reverse converse limited sold solved solves tangents turned turns burning above other could would should area form more cute fine mine nine wine side size plots pilot blot slot plane planes cones cubes unit units".split(" ");
const KNOWN = new Set([...WORDS, ...ORDINARY]);

/** The same words with those that look like slips put right. Null when there are none. */
export function respelled(text: string): string | null {
  const fixed = text.replace(/[a-z]{4,}/gi, (word) => {
    const lower = word.toLowerCase();
    if (KNOWN.has(lower)) return word;
    const allowed = lower.length >= 8 ? 2 : 1;
    const [best] = WORDS.map((w) => ({ w, off: Math.abs(w.length - lower.length) > allowed ? 9 : slips(lower, w) })).sort((a, b) => a.off - b.off);
    return best && best.off <= allowed ? best.w : word;
  });
  return fixed === text ? null : fixed;
}

// ------------------------------------------------------------------ ideas

interface Idea {
  about: RegExp;
  say(subject: string): string;
  /** Needs something of its own on the page. */
  needs?: "figure" | "two" | "diagram";
  /** Isn't about any expression. */
  isAlone?: boolean;
}
const IDEAS: Idea[] = [
  { about: /\b(?:triang|pythag|hypoten)/i, say: () => "draw a right-angled triangle", isAlone: true },
  { about: /\b(?:angles?)\b/i, say: () => "show all the angles", needs: "diagram", isAlone: true },
  { about: /\b(?:rectangle|oblong|quadrilateral|parallelogram)s?\b(?!.*\b(?:strip|under|area)\b)/i, say: () => "draw a rectangle 6 by 4", isAlone: true },
  { about: /\b(?:polygon|hexagon|pentagon|octagon)s?\b/i, say: () => "draw a regular hexagon", isAlone: true },
  { about: /\bcircles?\b/i, say: () => "draw a circle with radius 3", isAlone: true },
  { about: /\b(?:venn|sets?)\b/i, say: () => "draw a Venn diagram", isAlone: true },
  { about: /\b(?:bar model|fractions?|ratio)\b/i, say: () => "draw a bar model with 4 parts", isAlone: true },
  { about: /\bnumber line\b/i, say: () => "draw a number line from 0 to 10", isAlone: true },
  { about: /\b(?:steps?|working|why|how|explain|show)\b.*\b(?:deriv|differen|gradient|slope)|\b(?:deriv|differen)\w*.*\b(?:steps?|working|why|how)\b/i, say: (s) => `show the steps for differentiating ${s}` },
  { about: /\b(?:tangent|normal|touch)/i, say: (s) => `find the tangent to ${s} at x equals 1` },
  { about: /\b(?:deriv|differen|gradient|slope|rate|steep|fast|chang)/i, say: (s) => `differentiate ${s}` },
  { about: /\b(?:rectang|strip|riemann|trapez)/i, say: () => "use 20 rectangles", needs: "figure", isAlone: true },
  { about: /\b(?:rectang|strip|riemann|trapez)/i, say: (s) => `show the area under ${s} from 0 to 2 with 10 rectangles` },
  { about: /\b(?:area|under|shade|region)/i, say: (s) => `show the area under ${s} from 0 to 2` },
  { about: /\b(?:area|under|region)/i, say: (s) => `find the area under ${s} from 0 to 2` },
  { about: /\b(?:integr|anti-?deriv|area)/i, say: (s) => `integrate ${s}` },
  { about: /\b(?:rotat|revol|spin|volume|turn)/i, say: (s) => `rotate ${s} about the x axis` },
  { about: /\b(?:sphere|ball|globe|round)/i, say: () => "draw a sphere with radius 2", isAlone: true },
  { about: /\b(?:cylinder|tube|pipe|can)\b/i, say: () => "draw a cylinder with radius 2 and height 5", isAlone: true },
  { about: /\bcone/i, say: () => "draw a cone with radius 2 and height 5", isAlone: true },
  { about: /\b(?:cubes?|dice)\b/i, say: () => "draw a cube with side 3", isAlone: true },
  { about: /\b(?:cuboid|box|prism)/i, say: () => "draw a cuboid 3 by 4 by 5", isAlone: true },
  { about: /\b(?:radius|height|width|size|bigger|smaller)/i, say: () => "make it bigger", needs: "figure", isAlone: true },
  { about: /\b(?:table|values|list)\b/i, say: (s) => `make a table of ${s} from 0 to 5` },
  { about: /\b(?:compar|same|versus|both|alike|equivalent)/i, say: () => "compare these two", needs: "two", isAlone: true },
  { about: /\b(?:meet|intersect|cross)/i, say: () => "find where these meet", needs: "two", isAlone: true },
  { about: /\b(?:max|min|peak|high|low|turning|stationary|flat|top|bottom|vertex)/i, say: (s) => `find the turning points of ${s}` },
  { about: /\b(?:intercept|cross|axis|axes)/i, say: (s) => `find the intercepts of ${s}` },
  { about: /\b(?:solve|solution|root|zero|equal)/i, say: (s) => `solve ${s}` },
  { about: /\b(?:complet|square(?!d)|vertex)/i, say: (s) => `complete the square for ${s}` },
  { about: /\b(?:factor|product|common)/i, say: (s) => `factorise ${s}` },
  { about: /\b(?:expand|bracket|multipl)/i, say: (s) => `expand ${s}` },
  { about: /\b(?:simpl|tidy|neat|reduc|short|cancel)/i, say: (s) => `simplify ${s}` },
  { about: /\b(?:limit|approach|infinity|tend|forever)/i, say: (s) => `find the limit as x tends to infinity of ${s}` },
  { about: /\b(?:domain|defined|input|allowed)/i, say: (s) => `find the domain of ${s}` },
  { about: /\b(?:range|output)\b/i, say: (s) => `find the range of ${s}` },
  { about: /\b(?:asymptot|blow)/i, say: (s) => `find the asymptotes of ${s}` },
  { about: /\b(?:symmetr|even|odd|mirror)/i, say: (s) => `find the symmetry of ${s}` },
  { about: /\b(?:inverse|invert)/i, say: () => "find the inverse of the matrix 1 2 3 4", isAlone: true },
  { about: /\b(?:matrix|matrices|determinant)/i, say: () => "find the determinant of the matrix 1 2 3 4", isAlone: true },
  { about: /\b(?:sum|series|add up|sigma|terms)\b/i, say: () => "visualise the sum of k squared from 1 to 10", isAlone: true },
  { about: /\b(?:graph|plot|draw|sketch|curve|picture|look|visuali|show|see)/i, say: (s) => `plot ${s}` },
];

/** Every stretch of words is tried, which would hold up the page for an essay. */
const LONGEST = 200;

/** The longest piece of mathematics in the words, as it was written. What something "is" isn't what is being asked about. */
function subjectIn(written: string, options: InterpretOptions): string | null {
  const text = tidy(written);
  if (text.length > LONGEST) return null;
  const tokens = tokenise(text);
  let longest = "";
  for (const [i, first] of tokens.entries()) {
    if (!isMaths(first) || /\b(?:is|are|be|equals|gives|to|from|at)\s*$/i.test(text.slice(0, first.at))) continue;
    for (let j = tokens.length - 1; j > i; j -= 1) {
      const words = text.slice(first.at, tokens[j]!.end);
      if (words.length <= longest.length) break;
      const [best] = tokens.slice(i, j + 1).some((t) => t.kind === "word" || t.kind === "pause") ? [] : (read(words, options) ?? []);
      if (best && Array.isArray(best.json) && headOf(best.json) !== "Negate" && /[a-z]/.test(best.latex.replace(/\\[a-zA-Z]+/g, ""))) longest = words;
    }
  }
  return longest || null;
}

const isDone = (words: string, options: InterpretOptions): boolean => {
  if (readDiagram(words)) return true;
  const { intent, confidence } = interpret(words, options);
  return intent === "instruction" && confidence >= 0.8;
};
const capital = (words: string) => words[0]!.toUpperCase() + words.slice(1);

/** Up to three things to try in place of something that wasn't understood, likeliest first. */
export function suggestionsFor(text: string, { expressions, hasFigure, hasDiagram = false }: Surroundings, options: InterpretOptions = {}): string[] {
  const words = respelled(text) ?? text;
  const found = new Set<string>();
  if (words !== text) {
    const { intent, confidence } = interpret(words, options);
    if (["expression", "reference", "correction"].includes(intent) && confidence >= 0.8) found.add(capital(words.trim()));
  }
  const written = subjectIn(words, options);
  const subject = expressions > 0 && (!written || /\b(?:this|it|that|these)\b/i.test(words)) ? "this" : written;
  for (const { about, say, needs, isAlone } of IDEAS) {
    if (found.size >= MOST) break;
    if (!about.test(words) || (needs === "figure" && !hasFigure) || (needs === "diagram" && !hasDiagram) || (needs === "two" && expressions < 2) || (!isAlone && !subject)) continue;
    const idea = say(subject ?? "");
    if (isDone(idea, options)) found.add(capital(idea));
  }
  return [...found].slice(0, MOST);
}

/** Things to try, for someone who asks what they can write. */
export function examplesFor({ expressions, hasFigure, hasDiagram = false }: Surroundings): string[] {
  return [
    ...(hasDiagram ? ["Show all the angles", "Calculate the area"] : []),
    ...(hasFigure ? ["Make it bigger"] : []),
    ...(expressions > 0 ? ["Differentiate this", "Make a table of this from 0 to 5", "Where does it cross the x axis"] : []),
    "Plot x squared and x cubed", "Show the steps for differentiating x squared times sine x", "Draw a right-angled triangle", "Draw a sphere with radius 4", "Rotate x squared about the x axis from 0 to 2",
  ].slice(0, 5);
}
