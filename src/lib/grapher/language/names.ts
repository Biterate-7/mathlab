/** Every function the graphing workspace knows, with what to say about it while someone is typing. */
export type FunctionGroup =
  | "Trigonometry" | "Hyperbolic" | "Exponentials and logarithms" | "Numbers" | "Lists and statistics" | "Distributions"
  | "Geometry" | "Transformations" | "Matrices" | "Complex numbers" | "Calculus";

export interface FunctionInfo {
  name: string;
  group: FunctionGroup;
  /** What goes in the brackets, for people to read. */
  takes: string;
  does: string;
}

const table: [FunctionGroup, [string, string, string][]][] = [
  ["Trigonometry", [
    ["sin", "x", "Sine"], ["cos", "x", "Cosine"], ["tan", "x", "Tangent"], ["sec", "x", "Secant, 1 / cos"], ["csc", "x", "Cosecant, 1 / sin"], ["cot", "x", "Cotangent, 1 / tan"],
    ["arcsin", "x", "Inverse sine"], ["arccos", "x", "Inverse cosine"], ["arctan", "x", "Inverse tangent. With y, x it is the angle of that point"], ["arcsec", "x", "Inverse secant"], ["arccsc", "x", "Inverse cosecant"], ["arccot", "x", "Inverse cotangent"],
  ]],
  ["Hyperbolic", [
    ["sinh", "x", "Hyperbolic sine"], ["cosh", "x", "Hyperbolic cosine"], ["tanh", "x", "Hyperbolic tangent"], ["sech", "x", "Hyperbolic secant"], ["csch", "x", "Hyperbolic cosecant"], ["coth", "x", "Hyperbolic cotangent"],
    ["arsinh", "x", "Inverse hyperbolic sine"], ["arcosh", "x", "Inverse hyperbolic cosine"], ["artanh", "x", "Inverse hyperbolic tangent"],
  ]],
  ["Exponentials and logarithms", [["exp", "x", "e to the power x"], ["ln", "x", "Natural logarithm"], ["log", "x", "Logarithm to base 10, or to the base written as a subscript"]]],
  ["Numbers", [
    ["sqrt", "x", "Square root"], ["nthroot", "x, n", "The nth root"], ["abs", "x", "Distance from zero"], ["sign", "x", "−1, 0 or 1"], ["floor", "x", "Rounded down"], ["ceil", "x", "Rounded up"], ["round", "x, places", "Rounded to the nearest whole number, or to some decimal places"],
    ["mod", "a, b", "What is left after dividing a by b"], ["gcd", "a, b", "Highest common factor"], ["lcm", "a, b", "Lowest common multiple"], ["factorial", "n", "n!"], ["gamma", "x", "The gamma function, (x − 1)!"], ["erf", "x", "The error function"], ["ncr", "n, r", "Ways to choose r from n"], ["npr", "n, r", "Ways to arrange r from n"], ["random", "", "A random number from 0 to 1, or a list of n of them"],
  ]],
  ["Lists and statistics", [
    ["mean", "list", "Mean"], ["median", "list", "Median"], ["mode", "list", "The most common values"], ["min", "list", "Smallest"], ["max", "list", "Largest"], ["total", "list", "Sum of a list"], ["count", "list", "How many there are"], ["span", "list", "Range: largest minus smallest"],
    ["var", "list", "Sample variance"], ["varp", "list", "Population variance"], ["stdev", "list", "Sample standard deviation"], ["stdevp", "list", "Population standard deviation"], ["quantile", "list, p", "The value a share p of the list lies below"], ["quartile", "list, n", "Quartile n, from 0 to 4"], ["iqr", "list", "Interquartile range"], ["mad", "list", "Mean absolute deviation"],
    ["cov", "list, list", "Sample covariance"], ["corr", "list, list", "Pearson’s correlation coefficient"], ["spearman", "list, list", "Spearman’s rank correlation"], ["sort", "list", "In increasing order"], ["unique", "list", "Each value once"], ["reverse", "list", "Back to front"], ["join", "list, list", "One list after another"], ["repeat", "list, n", "A list n times over"], ["shuffle", "list", "In a random order"], ["cumsum", "list", "Running totals"], ["differences", "list", "Each value minus the one before"],
  ]],
  ["Distributions", [
    ["normalpdf", "x, μ, σ", "Height of the normal curve"], ["normalcdf", "a, b, μ, σ", "Chance of a normal value from a to b"], ["invnorm", "p, μ, σ", "The value a normal variable is below with chance p"],
    ["tpdf", "x, ν", "Height of Student’s t curve"], ["tcdf", "a, b, ν", "Chance of a t value from a to b"], ["invt", "p, ν", "The value a t variable is below with chance p"], ["chisqpdf", "x, ν", "Height of the chi-square curve"], ["chisqcdf", "a, b, ν", "Chance of a chi-square value from a to b"],
    ["binompdf", "n, p, k", "Chance of exactly k successes"], ["binomcdf", "n, p, a, b", "Chance of a to b successes"], ["poissonpdf", "λ, k", "Chance of exactly k events"], ["poissoncdf", "λ, a, b", "Chance of a to b events"], ["exppdf", "x, λ", "Height of the exponential curve"], ["uniformpdf", "x, a, b", "Height of the uniform distribution"],
  ]],
  ["Geometry", [
    ["segment", "A, B", "The line from A to B"], ["line", "A, B", "The line through A and B"], ["ray", "A, B", "From A through B and on"], ["vector", "A, B", "An arrow from A to B"], ["polygon", "A, B, C, …", "A filled shape with these corners"], ["circle", "C, r", "Centre and radius, or centre and a point on it"], ["arc", "A, B, C", "The arc from A through B to C"], ["sphere", "C, r", "A sphere in 3D"],
    ["angle", "A, B, C", "The angle at B"], ["distance", "A, B", "How far apart two points are"], ["midpoint", "A, B", "Half way between"], ["length", "segment", "Length of a segment, or of a list"], ["area", "shape", "Area enclosed"], ["perimeter", "shape", "Length round the outside"], ["center", "circle", "Centre of a circle"], ["radius", "circle", "Radius of a circle"], ["centroid", "polygon", "Centre of mass"], ["slope", "line", "Gradient of a line"],
    ["intersection", "a, b, n", "Where two lines, circles or segments cross"], ["perpendicular", "line, P", "Through P at right angles to a line"], ["parallel", "line, P", "Through P, parallel to a line"], ["perpbisector", "A, B", "Perpendicular bisector"], ["bisector", "A, B, C", "Halves the angle at B"], ["foot", "P, line", "The nearest point of a line"], ["touching", "circle, P", "The tangents to a circle from P"], ["circumcircle", "A, B, C", "The circle through three points"], ["incircle", "A, B, C", "The circle that touches three sides"], ["vertices", "polygon", "The corners, as a list"],
    ["norm", "v", "Length of a vector"], ["unit", "v", "The vector of length 1 in the same direction"], ["dot", "u, v", "Scalar product"], ["cross", "u, v", "Vector product"], ["polar", "r, θ", "The point at that distance and angle"],
  ]],
  ["Transformations", [["translate", "shape, v", "Moved by a vector"], ["rotate", "shape, angle, C", "Turned anticlockwise about C"], ["reflect", "shape, line", "Mirrored in a line"], ["dilate", "shape, k, C", "Enlarged from C by a factor k"]]],
  ["Matrices", [["det", "M", "Determinant"], ["inverse", "M", "Inverse matrix"], ["transpose", "M", "Rows become columns"], ["trace", "M", "Sum of the diagonal"], ["rank", "M", "Rank"], ["rref", "M", "Reduced row echelon form"], ["identity", "n", "The n by n identity matrix"], ["eigenvalues", "M", "Eigenvalues of a square matrix"]]],
  ["Complex numbers", [["real", "z", "Real part"], ["imag", "z", "Imaginary part"], ["conj", "z", "Complex conjugate"], ["arg", "z", "Argument, from −π to π"], ["cis", "θ", "cos θ + i sin θ"], ["roots", "z, n", "The n nth roots of z"]]],
  ["Calculus", [["tangent", "f, a", "Tangent to y = f(x) at x = a"], ["normal", "f, a", "Normal to y = f(x) at x = a"], ["riemann", "f, a, b, n", "Sum of n strips, using midpoints"], ["trapezium", "f, a, b, n", "Trapezium rule with n strips"]]],
];

export const FUNCTIONS: FunctionInfo[] = table.flatMap(([group, rows]) => rows.map(([name, takes, does]) => ({ name, group, takes, does })));
const known = new Set(FUNCTIONS.map((f) => f.name));

/** Other ways to write the same functions. */
const ALIASES: Record<string, string> = {
  cosec: "csc", tg: "tan", arctg: "arctan", arcsinh: "arsinh", arccosh: "arcosh", arctanh: "artanh", lg: "log", sgn: "sign", ceiling: "ceil", nCr: "ncr", nPr: "npr", choose: "ncr",
  sum: "total", std: "stdev", stddev: "stdev", variance: "var", correlation: "corr", centre: "center", Re: "real", Im: "imag", real: "real", imaginary: "imag", conjugate: "conj", modulus: "abs", argument: "arg",
  rk: "rank", tr: "trace", Residuals: "residuals", normaldist: "normalpdf", perpendicularbisector: "perpbisector", anglebisector: "bisector", enlarge: "dilate", vec: "vector", triangle: "polygon", trapezoid: "trapezium", hypot: "norm",
};
/** The name a function goes by, or null if there is none. */
export const functionNamed = (text: string): string | null => (known.has(text) ? text : (ALIASES[text] ?? null));

/** These may be written without brackets, as in sin 2x. */
export const LOOSE: ReadonlySet<string> = new Set([
  "sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "arcsec", "arccsc", "arccot", "sinh", "cosh", "tanh", "sech", "csch", "coth", "arsinh", "arcosh", "artanh", "ln", "log", "exp",
]);
/** Read as words wherever their letters appear in a row, brackets or not. */
export const BARE_WORDS: ReadonlySet<string> = new Set([...LOOSE, "sqrt", "cosec", "for"]);
export const INVERSE_OF: Record<string, string> = {
  sin: "arcsin", cos: "arccos", tan: "arctan", sec: "arcsec", csc: "arccsc", cot: "arccot", sinh: "arsinh", cosh: "arcosh", tanh: "artanh", ln: "exp",
};

export const GREEK: readonly string[] = (
  "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi rho sigma tau phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega pi"
).split(" ");
const greek = new Set(GREEK);
export const isGreek = (text: string): boolean => greek.has(text);
/** Greek letters that are also recognised when their names are typed out in a row of letters. */
export const TYPED_GREEK: ReadonlySet<string> = new Set(["pi", "theta", "alpha", "beta", "phi", "tau", "omega", "lambda", "sigma"]);

/** Letters that already stand for something, so that they never become sliders. */
export const CONSTANTS: ReadonlyMap<string, number> = new Map([["pi", Math.PI], ["e", Math.E], ["infinity", Infinity]]);
