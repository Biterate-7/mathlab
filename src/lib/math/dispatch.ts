import { readPaths } from "@/lib/form/read";
import { readDrawing } from "@/lib/sketch/propose";
import { exploreArea, exploreRevolution } from "./area";
import { evaluateExpression, parseExpression } from "./evaluate";
import { limited, read } from "./engine";
import { equivalentTo } from "./equivalent";
import { operate } from "./operations";
import { exploreSeries } from "./series";
import { measureSolid } from "./solids";
import type { MathOperation, MathRequests } from "./types";

/** Everything the maths engine can be asked. The app only runs these in a worker. */
export const operations: { [K in MathOperation]: (input: MathRequests[K]["input"]) => MathRequests[K]["output"] } = {
  evaluate: evaluateExpression,
  parse: parseExpression,
  read: ({ latex }) => limited(() => read(latex)),
  operate,
  equivalent: equivalentTo,
  series: exploreSeries,
  area: exploreArea,
  revolution: exploreRevolution,
  solid: measureSolid,
  paths: readPaths,
  reconstruct: readDrawing,
};
