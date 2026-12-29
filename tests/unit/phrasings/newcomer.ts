import { figureIn, graphIn, isOnGraph, isTold, type Row } from "./run";

/**
 * A set written after the vocabulary was finished, as someone new to MathLab
 * might put things. What it got right the first time is in PROJECT_STATUS.md.
 * It has been learnt from since.
 */
const QUADRATIC = ["x squared minus 4x plus 3"];
const PAIR = ["x squared", "x plus 2"];
const GRAPH = ["plot x squared minus 4 from -5 to 5"];
const TABLE = ["make a table of x squared from 0 to 5"];
const DATA = ["2, 4, 4, 7, 8"];

export const NEWCOMER: Row[] = [
  { id: "simplify", given: ["3x plus 5x minus 2"], means: { do: "transform", into: "simplified" }, gives: "8x-2", say: `simplify the expression above
      what's the simplest way of writing this
      put the like terms together` },
  { id: "expand", given: ["(x + 2)(x + 3)"], means: [{ do: "transform", into: "expanded" }, { intent: "correction" }], gives: "x^2+5x+6", say: `can you expand the brackets
      multiply these brackets out
      write this without brackets` },
  { id: "factorise", given: ["x squared plus 5x plus 6"], means: { do: "transform", into: "factorised" }, gives: "\\left(x+2\\right)\\left(x+3\\right)", say: `how does this factorise
      find the factors of this quadratic
      turn this back into brackets` },
  { id: "solve", given: ["x squared minus 5x plus 6 equals 0"], means: { do: "solve" }, gives: ["x=2", "x=3"], say: `solve the equation
      which x solves this
      tell me x` },
  { id: "rearrange", given: ["y = 3x + 2"], means: { do: "solve", variables: ["x"] }, gives: "x=", say: `make x the subject of this formula
      solve this for x
      get x alone on one side` },
  { id: "substitute", given: ["x squared plus 3x minus 4"], means: { do: "substitute" }, gives: "6", say: `work this out for x = 2
      plug 2 into this
      what does it come to if x equals 2` },
  { id: "inequality", means: { do: "solve" }, gives: isTold(/x>3|3<x/), say: `which values of x make 2x plus 1 greater than 7
      solve the inequality 2x + 1 > 7
      where is 2x plus 1 above 7` },
  { id: "plot", given: QUADRATIC, means: [{ do: "graph" }, { do: "picture" }], gives: isOnGraph("x^2-4x+3"), say: `plot this function please
      i want to see the graph
      make a graph out of this` },
  { id: "roots", given: QUADRATIC, means: [{ do: "solve" }, { do: "analyse", aspect: "intercepts" }], gives: ["1", "3"], say: `work out the roots
      when does this hit zero
      can you work out what happens when this reaches zero` },
  { id: "x intercepts", given: QUADRATIC, means: [{ do: "analyse", aspect: "intercepts" }, { do: "solve" }], gives: ["(1,0)", "(3,0)"], say: `find where it crosses the x axis
      where does the curve go through the x axis
      which points on the x axis is it on` },
  { id: "turning points", given: QUADRATIC, means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,-1)", say: `show me where the curve turns
      find any maximum or minimum points
      where is the gradient zero` },
  { id: "domain", given: ["square root of (x minus 2)"], means: { do: "analyse", aspect: "domain" }, gives: "[2,\\infty)", say: `what's the domain
      what can x be here
      for which x is this defined` },
  { id: "range", given: ["x squared plus 1"], means: { do: "analyse", aspect: "range" }, gives: "[1,\\infty)", say: `what's the range of this function
      what values can y be
      what are all the possible outputs` },
  { id: "asymptotes", given: ["1/(x - 2)"], means: { do: "analyse", aspect: "asymptotes" }, gives: ["x=2", "y=0"], say: `find the vertical and horizontal asymptotes
      where does this shoot off to infinity
      what are its asymptotes` },
  { id: "increasing", given: QUADRATIC, means: { do: "analyse", aspect: "monotonicity" }, gives: "increasing on", say: `where is this function increasing
      which bit of the curve slopes upwards
      find the interval where it goes up` },
  { id: "intersections", given: PAIR, means: { do: "compare", wants: "meeting" }, gives: ["(-1,1)", "(2,4)"], say: `find where they intersect
      where do these two functions have the same value
      which points are on both curves` },
  { id: "reflect", given: ["x squared plus 1"], means: { do: "move-curve" }, gives: "-x^2-1", say: `reflect this in the x axis
      turn the graph upside down
      flip it vertically` },
  { id: "stretch", given: ["x squared plus 1"], means: [{ do: "move-curve" }, { do: "change-figure" }], gives: "2(x^2+1)", say: `stretch this vertically by a factor of 2
      make it twice as tall
      stretch it by scale factor 2 in the y direction` },
  { id: "differentiate", given: ["x cubed minus 2x"], means: { do: "differentiate", order: 1 }, gives: "3x^2-2", say: `work out the rate of change
      find dy by dx
      how quickly is this function changing
      now differentiate it` },
  { id: "second derivative", given: ["x cubed minus 2x"], means: { do: "differentiate", order: 2 }, gives: "6x", say: `differentiate this twice
      find the second differential
      what's d squared y by dx squared` },
  { id: "gradient at a point", given: ["x cubed minus 2x"], means: { do: "differentiate" }, gives: "10", say: `find the slope at x equals 2
      gradient when x is 2
      how fast is this going up at x = 2` },
  { id: "tangent", given: ["x squared"], means: { do: "tangent", isNormal: false }, gives: "y=2x-1", say: `show the tangent at x equals one
      find the tangent to the curve at the point where x is 1
      what's the tangent line there when x = 1` },
  { id: "integrate", given: ["3x squared plus 2"], means: { do: "integrate", from: null }, gives: "x^3+2x+C", say: `integrate this with respect to x
      find the indefinite integral
      what's the antiderivative of this` },
  { id: "definite integral", given: ["x squared"], means: [{ do: "integrate" }, { do: "between" }], gives: "9", say: `integrate this function between zero and three
      find the area under this from 0 to 3
      work out the integral with limits 0 and 3` },
  { id: "show an area", given: ["x squared"], means: [{ do: "area" }, { do: "between" }], gives: (page) => figureIn(page)?.kind === "area", say: `shade the area from 0 to 3
      show the area under the curve between 0 and 3
      draw the area between the curve and the x axis from 0 to 3` },
  { id: "volume of revolution", given: ["square root of x"], means: { do: "revolve" }, gives: (page) => figureIn(page)?.kind === "revolution", say: `rotate this around the x axis from 0 to 4
      find the volume when this is rotated about the x axis between 0 and 4
      make a solid by spinning this round the x axis from 0 to 4` },
  { id: "limit", given: ["sin(x)/x"], means: { do: "limit" }, gives: "=1", say: `find the limit as x approaches 0
      what does this tend to as x tends to 0
      what value does this get closer to as x gets closer to 0` },
  { id: "steps", given: ["differentiate x squared times sin x"], means: { do: "steps" }, gives: isTold(/Product rule/), say: `show the working
      how do you get that answer
      show me how this was worked out` },
  { id: "mean", given: DATA, means: { do: "statistics", measure: "mean" }, gives: "\\bar{x}=5", say: `find the mean
      what's their average
      calculate the mean of these numbers` },
  { id: "variance", given: DATA, means: { do: "statistics", measure: "variance" }, gives: "\\frac{24}{5}", say: `find the variance
      what's the variance of this data
      work out the variance for these numbers` },
  { id: "combinations", means: [{ do: "count", ways: "combinations" }, { do: "evaluate" }], gives: "120", say: `how many ways are there to choose 3 from 10
      10 choose 3, what's that
      in how many ways can 3 be picked from 10` },
  { id: "normal distribution", means: { do: "probability", distribution: { kind: "normal" } }, gives: "0.90879", say: `X is normally distributed with mean 100 and standard deviation 15, find the probability that X is less than 120
      normal distribution with mean 100 and sd 15, what's the chance of being below 120
      find P(X < 120) for a normal distribution with mean 100 and standard deviation 15` },
  { id: "dot product", given: ["a = (1, 2, 3)", "b = (4, 5, 6)"], means: { do: "vector", operation: "dot" }, gives: "=32", say: `find a dot b
      what's the dot product of these vectors
      calculate the scalar product of a and b` },
  { id: "midpoint", given: ["(1, 2)", "(4, 6)"], means: { do: "vector", operation: "midpoint" }, gives: "\\frac{5}{2}", say: `find the midpoint
      what's halfway between these points
      which point is exactly in the middle of these two` },
  { id: "inverse matrix", given: ["matrix 2, 1; 1, 2"], means: { do: "matrix", operation: "inverse" }, gives: "\\frac{2}{3}", say: `find the inverse
      invert this matrix
      what's the inverse of this` },
  { id: "zoom in", given: GRAPH, means: { do: "change-graph" }, gives: (page) => { const v = graphIn(page)?.viewport; return !!v && v.xMax - v.xMin < 9; }, say: `zoom in a bit
      zoom in around the turning point
      look more closely at the middle` },
  { id: "bigger", given: GRAPH, means: [{ do: "change-graph" }, { do: "change-figure" }], gives: (page) => (graphIn(page)?.settings.height ?? 0) > 380, say: `make the graph bigger
      make the graph easier to understand
      the graph needs to be larger` },
  { id: "hide the grid", given: GRAPH, means: { do: "change-graph" }, gives: (page) => graphIn(page)?.settings.showGrid === false, say: `hide the grid
      i don't want to see the grid
      can we lose the grid lines` },
  { id: "mark the roots", given: GRAPH, means: { do: "mark" }, gives: (page) => (graphIn(page)?.expressions.filter((e) => e.isMarked).length ?? 0) >= 2, say: `add labels to the intercepts
      mark where it crosses the x axis
      show the roots on the graph please` },
  { id: "extend a table", given: TABLE, means: [{ do: "change-table" }, { do: "change-figure" }], gives: (page) => page.only("table").at(-1)?.content.rows.at(-1)?.[0] === "10", say: `make the table go up to ten
      extend the table to 10
      keep the table going until 10` },
  { id: "decimal places", given: ["solve 3x equals 2"], means: { do: "present" }, gives: "0.67", say: `give the answer to 2 decimal places
      round the answer to 2dp
      2 decimal places` },
  { id: "as a fraction", given: ["1/3 + 1/4", "evaluate it", "to 3 decimal places"], means: { do: "present" }, gives: "\\frac{7}{12}", say: `display the answer as a fraction
      put it back as a fraction
      what is that as an exact fraction` },
  { id: "change the limits", given: ["integrate x squared from 0 to 3"], means: [{ do: "change-limits" }, { do: "change-figure" }, { do: "change-table" }, { intent: "correction" }], gives: "\\frac{125}{3}", say: `change the integration limits to zero and five
      make it go up to 5 instead of 3
      use limits of 0 and 5` },
  { id: "replace a term", given: ["x squared plus 3x"], means: { intent: "correction" }, gives: (page) => page.page().length === 1 && (page.page()[0] ?? "").includes("x^3"), say: `replace x squared with x cubed
      change the x squared to x cubed
      actually it's x cubed not x squared` },
];
