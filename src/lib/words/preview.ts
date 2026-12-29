import { resolveTarget, type Scene } from "./context";
import { headlineOf } from "./describe";
import { CLEAR, type Reading } from "./grammar";
import { CONFIDENCE, type Action, type InterpretOptions, type Target } from "./interpret";
import { understand } from "./understanding/understand";

/**
 * How what is being typed would be taken, shown while there is still time to
 * put it another way. Nothing is worked out and nothing is changed.
 */
export interface Preview {
  steps: { label: string; latex: string | null }[];
  /** The ways it could be read, when it will have to ask. */
  choices: string[];
  /** Parts that make no sense so far. */
  missed: string[];
}

const LONGEST_SHOWN = 120;
const shown = (latex: string): string | null => (latex.length <= LONGEST_SHOWN ? latex : null);

function subjectOf(target: Target, scene: Scene): string | null {
  if (target.ref === "math") return shown(target.readings[0]!.latex);
  const resolved = resolveTarget(target, scene);
  return "found" in resolved && !resolved.isUnsure && resolved.found.length === 1 ? shown(resolved.found[0]!.operand) : null;
}
const lineOf = ({ line, entries }: Scene) => (line === null ? undefined : entries[line]);
/** What the words say to work on, or what is being worked on when they don't. */
function latexOf(action: Action, scene: Scene): string | null {
  // An answer is written another way as it stands, rather than what it was about.
  if (action.do === "present" && action.target.ref === "current") return shown(lineOf(scene)?.latex ?? "") || null;
  const targets = "targets" in action ? action.targets : "target" in action ? [action.target, ..."others" in action ? action.others : []] : [];
  const parts = targets.map((t) => subjectOf(t, scene));
  return parts.length > 0 && parts.length <= 2 && parts.every((p) => p !== null) ? shown(parts.join(",\\ ")) : null;
}
const readingsIn = (action: Action): Reading[] => ("target" in action && action.target.ref === "math" ? action.target.readings : []);

export function previewFor(text: string, scene: Scene, options: InterpretOptions = {}): Preview | null {
  if (!text.trim() || /\\[a-zA-Z]/.test(text)) return null;
  const { operations, missed, problem } = understand(text, options);
  if (problem) return null;
  let choices: string[] = [];
  const unsure = (readings: Reading[]) => {
    if (choices.length === 0 && readings.length > 1 && readings[0]!.weight < CLEAR) choices = readings.slice(0, 3).map((r) => r.latex);
  };
  const steps = operations.map(({ meaning }, i) => {
    if (meaning.confidence < CONFIDENCE.ask) return null;
    switch (meaning.intent) {
      case "expression": unsure(meaning.readings); return { label: "", latex: shown(meaning.readings[0]!.latex) };
      case "correction": return { label: "Change this", latex: null };
      case "instruction": case "reference": {
        const { action } = meaning;
        // "The normal", just after a tangent, is the one at the same place.
        const isThere = action.do === "tangent" && !action.at && lineOf(scene)?.origin?.at !== undefined;
        const label = isThere ? `Find the ${action.isNormal ? "normal" : "tangent"}` : headlineOf(action);
        unsure(readingsIn(action));
        // Later steps work on what the earlier ones make, which isn't there yet.
        return label === null ? null : { label, latex: i === 0 || readingsIn(action).length > 0 ? latexOf(action, scene) : null };
      }
      default: return null;
    }
  });
  const known = steps.filter((s) => s !== null);
  return known.length < steps.length || known.length === 0 ? null : { steps: known, choices, missed };
}
