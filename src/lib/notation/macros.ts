/**
 * Commands the typesetters lack, defined once for MathLive, which draws the page,
 * and once for MathJax, which draws the PDF.
 */
interface Macro {
  def: string;
  args: number;
  /** False keeps the command itself in what is copied and saved. */
  expand: boolean;
  /** Takes the caret as one piece. */
  captureSelection: boolean;
}
const whole = (def: string): Macro => ({ def, args: 0, expand: false, captureSelection: true });

/**
 * The integral signs with rings and arrows, drawn from MathLab's own symbol font
 * (`src/app/fonts`), where each stands at E0C0 in the size for a line of text and
 * at E0D0 in the larger one. The invisible sign gives the limits their places.
 */
const ring = (like: string, n: number) =>
  whole(`\\mathop{\\vphantom{${like}}\\mathchoice{\\char"E0D${n}}{\\char"E0C${n}}{\\char"E0C${n}}{\\char"E0C${n}}}\\nolimits`);

const named = (...names: string[]) => Object.fromEntries(names.map((name) => [name, whole(`\\operatorname{${name}}`)]));

export const MATHLIVE_MACROS: Record<string, Macro> = {
  oiint: ring("\\iint", 0),
  oiiint: ring("\\iiint", 1),
  intclockwise: ring("\\int", 2),
  varointclockwise: ring("\\oint", 3),
  ointclockwise: ring("\\oint", 3),
  ointctrclockwise: ring("\\oint", 4),
  intctrclockwise: ring("\\int", 5),
  fint: ring("\\int", 6),
  iiiint: whole("\\mathop{\\int\\mkern-9mu\\int\\mkern-9mu\\int\\mkern-9mu\\int}\\nolimits"),
  idotsint: whole("\\mathop{\\int\\cdots\\int}\\nolimits"),
  copyright: whole("\\text{©}"),
  P: whole("\\text{¶}"),
  ...named("sech", "csch", "arccot", "arcsec", "arccsc", "arsinh", "arcosh", "artanh", "sgn", "lcm", "erf"),
};

const SPELLED = new RegExp(`\\\\(${Object.keys(MATHLIVE_MACROS).join("|")})(?![a-zA-Z])`, "g");
/**
 * The same expression with the commands above spelled out, for maths that is only
 * shown: there, MathLive forgets the macros it brings once it is given others.
 */
export const spelledOut = (latex: string): string => latex.replace(SPELLED, (_, name: string) => MATHLIVE_MACROS[name]!.def);

const operators = (...names: string[]) => Object.fromEntries(names.map((name) => [name, `\\operatorname{${name}}`]));
/** One sign, set as the kind of sign it is. */
const set = (kind: "mathrel" | "mathop" | "mathord" | "text", signs: Record<string, string>) => Object.fromEntries(Object.entries(signs).map(([name, sign]) => [name, `\\${kind}{${sign}}`]));
const integral = (signs: Record<string, string>) => Object.fromEntries(Object.entries(signs).map(([name, sign]) => [name, `\\mmlToken{mo}{${sign}}`]));

/** What MathLive writes that isn't standard LaTeX, and what MathJax doesn't know. */
export const PDF_MACROS: Record<string, string | [string, number]> = {
  differentialD: "\\mathrm{d}", exponentialE: "\\mathrm{e}", imaginaryI: "\\mathrm{i}", imaginaryJ: "\\mathrm{j}", capitalDifferentialD: "\\mathrm{D}",
  mleft: "\\left", mright: "\\right", degree: "^{\\circ}", placeholder: ["\\square", 1],
  R: "\\mathbb{R}", N: "\\mathbb{N}", Z: "\\mathbb{Z}", Q: "\\mathbb{Q}", C: "\\mathbb{C}",
  ...operators("arccot", "arcsec", "arccsc", "sech", "csch", "arsinh", "arcosh", "artanh", "sgn", "lcm", "erf"),
  ...integral({ oiint: "∯", oiiint: "∰", intclockwise: "∱", varointclockwise: "∲", ointclockwise: "∲", ointctrclockwise: "∳", intctrclockwise: "⨑", fint: "⨍" }),
  ...set("mathrel", { nsubset: "⊄", nsupset: "⊅", questeq: "≟", coloneq: "≔" }),
  ...set("text", { copyright: "©", P: "¶", pounds: "£" }),
  ...Object.fromEntries("Alpha:A Beta:B Epsilon:E Zeta:Z Eta:H Iota:I Kappa:K Mu:M Nu:N Omicron:O Rho:P Tau:T Chi:X".split(" ").map((pair) => pair.split(":")).map(([name, letter]) => [name, `\\mathrm{${letter}}`])),
  doubleprime: "\\prime\\prime",
  llbracket: "\\mathopen{⟦}", rrbracket: "\\mathclose{⟧}",
};
