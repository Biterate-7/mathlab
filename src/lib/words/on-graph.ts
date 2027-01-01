import type { Expression, Graph, Item } from "@/lib/grapher/project/model";

/** What is on a graph, told apart by how it is written. */

export const compact = (latex: string): string => latex.replace(/\\(?:left|right|cdot|,)|\s/g, "");
/** The same curve whether or not it is called y. */
export const uncalled = (latex: string): string => compact(latex).replace(/^(?:y|[a-zA-Z]\([a-zA-Z]\))=/, "");
export const sameCurve = (a: string, b: string): boolean => uncalled(a) === uncalled(b);

const lettersIn = (latex: string): string => latex.replace(/\\[a-zA-Z]+/g, "");
const IS_POINT = /^\s*(?:\\left)?\((?:[^=]*),(?:[^=]*)(?:\\right)?\)\s*$/;
const isPoint = (latex: string): boolean => IS_POINT.test(latex) && !/[a-z]/i.test(lettersIn(latex));
/** a = 3 or B = (1, 2), which other lines use. x = 3 is a line, and w = 2x a curve. */
const GIVES = /^\s*(?:\\[a-zA-Z]+|(?![xyrz]\s*=)[a-zA-Z])(?:_(?:\w|\{\w+\}))?\s*=/;
const isGiven = (latex: string): boolean => GIVES.test(latex) && !/[xy]/.test(lettersIn(latex));

/** A point that shows where it is, and has no name of its own. */
export const isMark = (item: Item): boolean => item.type === "expression" && item.hasLabel && item.label.trim() === "" && isPoint(item.latex);
/** The curves on a graph, without points marked on them and letters given a value. */
export const curvesOf = ({ items }: Pick<Graph, "items">): Expression[] =>
  items.filter((item): item is Expression => item.type === "expression" && item.latex.trim() !== "" && !isPoint(item.latex) && !isGiven(item.latex));
/** The line that is waiting to be written, on a graph with one. */
export const blankOn = ({ items }: Pick<Graph, "items">): Expression | undefined => items.find((item): item is Expression => item.type === "expression" && item.latex.trim() === "");
