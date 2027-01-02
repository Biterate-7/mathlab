import { sign, type Entry, type More } from "../types";

/** The letters graphs make sliders of. Those that look like Latin capitals have no command that every reader knows. */
const GRAPHED = new Set("alpha beta gamma delta zeta eta theta iota kappa lambda mu nu xi rho sigma tau chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega epsilon varepsilon phi varphi vartheta".split(" "));

function letter(char: string, command: string, name: string, means: string, more: More = {}): Entry {
  const does = { reads: `\\${command}+1`, ...(GRAPHED.has(command) ? { graphs: `y=\\${command} x` } : {}), ...more.does };
  return sign(char, command, name, means, { words: command, isValue: true, ...more, also: `greek, ${/^[A-Z]/.test(name) && /^Capital/.test(name) ? "uppercase, " : ""}${more.also ?? ""}`, does });
}

export const greek: Entry[] = [
  letter("α", "alpha", "Alpha", "Often an angle, or a significance level"),
  letter("β", "beta", "Beta", "Often an angle, or a coefficient"),
  letter("γ", "gamma", "Gamma", "Often an angle, or Euler’s constant", { does: { calculates: "2\\gamma" } }),
  letter("δ", "delta", "Delta", "A small change, or the distance in a limit", { also: "small change, variation" }),
  letter("ε", "varepsilon", "Epsilon", "A small positive number", { words: "epsilon varepsilon", also: "small quantity, error" }),
  letter("ϵ", "epsilon", "Epsilon, second form", "Another way to write epsilon", { words: "lunateepsilon", also: "variant epsilon, lunate, epsilon" }),
  letter("ζ", "zeta", "Zeta", "As in the Riemann zeta function"),
  letter("η", "eta", "Eta", "Often an efficiency"),
  letter("θ", "theta", "Theta", "Usually an angle", { also: "angle" }),
  letter("ϑ", "vartheta", "Theta, second form", "Another way to write theta", { also: "variant theta, script theta" }),
  letter("ι", "iota", "Iota", "The ninth letter"),
  letter("κ", "kappa", "Kappa", "Often a curvature", { also: "curvature" }),
  letter("ϰ", "varkappa", "Kappa, second form", "Another way to write kappa", { also: "variant kappa" }),
  letter("λ", "lambda", "Lambda", "A wavelength, an eigenvalue, or a rate", { also: "eigenvalue, wavelength, rate" }),
  letter("μ", "mu", "Mu", "A mean, or one millionth", { also: "mean, micro" }),
  letter("ν", "nu", "Nu", "Often a frequency, or degrees of freedom", { also: "frequency" }),
  letter("ξ", "xi", "Xi", "Often an unknown or a random variable"),
  sign("ο", "omicron", "Omicron", "Looks the same as the letter o", { words: "omicron", isValue: true, also: "greek" }),
  letter("π", "pi", "Pi", "3.14159…, the distance round a circle over the distance across it", { also: "circle constant, 3.14", does: { calculates: "2\\pi" } }),
  letter("ϖ", "varpi", "Pi, second form", "Another way to write pi", { also: "variant pi" }),
  letter("ρ", "rho", "Rho", "A density, or a correlation", { also: "density, correlation" }),
  letter("ϱ", "varrho", "Rho, second form", "Another way to write rho", { also: "variant rho" }),
  letter("σ", "sigma", "Sigma", "A standard deviation", { also: "standard deviation" }),
  letter("ς", "varsigma", "Sigma, final form", "Sigma as written at the end of a Greek word", { also: "variant sigma, final sigma" }),
  letter("τ", "tau", "Tau", "A time constant, or 2π", { also: "torque" }),
  letter("υ", "upsilon", "Upsilon", "The twentieth letter"),
  letter("φ", "varphi", "Phi", "An angle, or the golden ratio, 1.618…", { words: "phi varphi", also: "golden ratio, angle, phase", does: { calculates: "\\varphi+1" } }),
  letter("ϕ", "phi", "Phi, second form", "Another way to write phi", { words: "straightphi", also: "variant phi, stroked phi" }),
  letter("χ", "chi", "Chi", "As in the chi-squared test"),
  letter("ψ", "psi", "Psi", "Often a wave function", { also: "wave function" }),
  letter("ω", "omega", "Omega", "Often an angular speed", { also: "angular velocity, angular frequency" }),
  letter("Α", "Alpha", "Capital alpha", "Looks the same as the letter A"),
  letter("Β", "Beta", "Capital beta", "Looks the same as the letter B"),
  letter("Γ", "Gamma", "Capital gamma", "The gamma function"),
  letter("Δ", "Delta", "Capital delta", "A change in a value, or a discriminant", { also: "change, difference, discriminant, increment" }),
  letter("Ε", "Epsilon", "Capital epsilon", "Looks the same as the letter E"),
  letter("Ζ", "Zeta", "Capital zeta", "Looks the same as the letter Z"),
  letter("Η", "Eta", "Capital eta", "Looks the same as the letter H"),
  letter("Θ", "Theta", "Capital theta", "Grows just as fast as, in asymptotic notation"),
  letter("Ι", "Iota", "Capital iota", "Looks the same as the letter I"),
  letter("Κ", "Kappa", "Capital kappa", "Looks the same as the letter K"),
  letter("Λ", "Lambda", "Capital lambda", "Often a diagonal matrix of eigenvalues"),
  letter("Μ", "Mu", "Capital mu", "Looks the same as the letter M"),
  letter("Ν", "Nu", "Capital nu", "Looks the same as the letter N"),
  letter("Ξ", "Xi", "Capital xi", "The fourteenth letter"),
  sign("Ο", "Omicron", "Capital omicron", "Looks the same as the letter O", { words: "Omicron", isValue: true, also: "greek, uppercase" }),
  letter("Π", "Pi", "Capital pi", "The letter, rather than the product sign ∏"),
  letter("Ρ", "Rho", "Capital rho", "Looks the same as the letter P"),
  letter("Σ", "Sigma", "Capital sigma", "The letter, rather than the sum sign ∑. Often a covariance matrix", { also: "covariance matrix" }),
  letter("Τ", "Tau", "Capital tau", "Looks the same as the letter T"),
  letter("Υ", "Upsilon", "Capital upsilon", "The twentieth letter"),
  letter("Φ", "Phi", "Capital phi", "The area under the standard normal curve, or a flux", { also: "normal distribution, flux" }),
  letter("Χ", "Chi", "Capital chi", "Looks the same as the letter X"),
  letter("Ψ", "Psi", "Capital psi", "Often a wave function", { also: "wave function" }),
  letter("Ω", "Omega", "Capital omega", "A sample space, or an ohm", { also: "ohm, sample space" }),
];

const double = (char: string, letterName: string, name: string, means: string, more: More = {}) =>
  sign(char, `mathbb{${letterName}}`, name, means, { id: `bb-${letterName}`, isValue: true, ...more });

/** Number systems, which sets and number theory both use. */
export const numberSets: Entry[] = [
  double("ℕ", "N", "Natural numbers", "1, 2, 3 and so on, sometimes with 0", { words: "NN", also: "naturals, whole numbers, counting numbers, blackboard bold N", does: { reads: "n\\in\\mathbb{N}" } }),
  double("ℤ", "Z", "Integers", "Whole numbers, positive, negative and zero", { words: "ZZ", also: "whole numbers, blackboard bold Z", does: { reads: "n\\in\\mathbb{Z}" } }),
  double("ℚ", "Q", "Rational numbers", "Fractions of whole numbers", { words: "QQ", also: "fractions, blackboard bold Q", does: { reads: "x\\in\\mathbb{Q}" } }),
  double("ℝ", "R", "Real numbers", "Every number on the number line", { words: "RR", also: "blackboard bold R", does: { reads: "x\\in\\mathbb{R}" } }),
  double("ℂ", "C", "Complex numbers", "Numbers with a real and an imaginary part", { words: "CC", also: "blackboard bold C", does: { reads: "z\\in\\mathbb{C}" } }),
  double("ℍ", "H", "Quaternions", "Numbers with four parts", { words: "HH", also: "Hamilton, upper half plane, blackboard bold H" }),
  double("ℙ", "P", "Prime numbers", "Numbers with no divisors but 1 and themselves, or a probability", { words: "PP", also: "projective space, probability, blackboard bold P" }),
  double("𝔽", "F", "Field", "A set with addition, subtraction, multiplication and division", { words: "FF", also: "finite field, Galois field, blackboard bold F" }),
  double("𝕂", "K", "Any field", "The real or the complex numbers, or another field", { words: "KK", also: "scalars, blackboard bold K" }),
  sign("ℝⁿ", "", "n-dimensional space", "Lists of n real numbers", { id: "real-space", insert: "\\mathbb{R}^{#?}", shows: "\\mathbb{R}^{n}", also: "Euclidean space, vector space, plane", does: { reads: "x\\in\\mathbb{R}^{3}" } }),
];
