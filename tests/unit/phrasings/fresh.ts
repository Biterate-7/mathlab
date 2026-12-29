import { graphIn, isOnGraph, isTold, type Row } from "./run";

/**
 * A second set that MathLab hadn't been fitted to, written after the first had
 * been learnt from. Its first score is the fairer measure of the two.
 */
const QUADRATIC = ["x squared minus 4x plus 3"];
const PAIR = ["x squared", "x plus 2"];
const GRAPH = ["plot x squared minus 4 from -5 to 5"];
const DATA = ["2, 4, 4, 7, 8"];

export const FRESH: Row[] = [
  { id: "simplify", given: ["3x plus 5x minus 2"], means: { do: "transform", into: "simplified" }, gives: "8x-2", say: `could this be written in a simpler way
      make this look nicer
      gather up the terms` },
  { id: "expand", given: ["(x + 2)(x + 3)"], means: [{ do: "transform", into: "expanded" }, { intent: "correction" }], gives: "x^2+5x+6", say: `what is this when it's multiplied out
      take it out of brackets
      do the expansion` },
  { id: "factorise", given: ["x squared plus 5x plus 6"], means: { do: "transform", into: "factorised" }, gives: "\\left(x+2\\right)\\left(x+3\\right)", say: `what two brackets multiply to give this
      pull this apart into factors
      i have to factorise this one` },
  { id: "complete the square", given: ["x squared plus 6x plus 1"], means: { do: "transform", into: "completed-square" }, gives: "(x+3)^2-8", say: `change this to completed square form
      show me this with the square completed
      do completing the square on that` },
  { id: "solve", given: ["x squared minus 5x plus 6 equals 0"], means: { do: "solve" }, gives: ["x=2", "x=3"], say: `work out what x is
      what are the possible answers for x
      give me the values of x that make this true` },
  { id: "rearrange", given: ["y = 3x + 2"], means: { do: "solve", variables: ["x"] }, gives: "x=", say: `rearrange for x
      what's x in terms of y
      change the subject of this to x` },
  { id: "substitute", given: ["x squared plus 3x minus 4"], means: { do: "substitute" }, gives: "6", say: `swap x for 2 and work it out
      what's this worth when x is 2
      find the value if x = 2` },
  { id: "inequality", means: { do: "solve" }, gives: isTold(/x>3|3<x/), say: `solve 2x plus 1 is greater than 7
      for what x is 2x plus 1 bigger than 7
      when is 2x plus 1 more than 7` },
  { id: "plot", given: QUADRATIC, means: [{ do: "graph" }, { do: "picture" }], gives: isOnGraph("x^2-4x+3"), say: `what would this look like on a graph
      can you graph that for me
      draw the curve` },
  { id: "roots", given: QUADRATIC, means: [{ do: "solve" }, { do: "analyse", aspect: "intercepts" }], gives: ["1", "3"], say: `where's this function zero
      what makes this zero
      what do i put in to get 0` },
  { id: "turning points", given: QUADRATIC, means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,-1)", say: `where does the graph change direction
      find where it bottoms out
      which point is the vertex at` },
  { id: "domain", given: ["square root of (x minus 2)"], means: { do: "analyse", aspect: "domain" }, gives: "[2,\\infty)", say: `what numbers can go into this
      are there any values x can't be
      where does this function exist` },
  { id: "asymptotes", given: ["1/(x - 2)"], means: { do: "analyse", aspect: "asymptotes" }, gives: ["x=2", "y=0"], say: `where are this graph's asymptotes
      does it have any lines it never crosses
      what lines does it approach` },
  { id: "increasing", given: QUADRATIC, means: { do: "analyse", aspect: "monotonicity" }, gives: "increasing on", say: `where's the graph heading upwards
      when is the function getting bigger
      tell me where it's climbing` },
  { id: "intersections", given: PAIR, means: { do: "compare", wants: "meeting" }, gives: ["(-1,1)", "(2,4)"], say: `what points do they share
      where do the two lines cross over
      find where one curve hits the other` },
  { id: "move", given: ["x squared"], means: { do: "move-curve" }, gives: "x^2+3", say: `nudge it up by 3
      put the curve 3 higher
      raise this graph by three` },
  { id: "differentiate", given: ["x cubed minus 2x"], means: { do: "differentiate", order: 1 }, gives: "3x^2-2", say: `find how fast this is changing
      what is this function's derivative
      work out d by dx of this
      show me how quickly it grows` },
  { id: "gradient at a point", given: ["x cubed minus 2x"], means: { do: "differentiate" }, gives: "10", say: `how steep is the curve at x = 2
      tell me the gradient at 2
      what slope does it have when x is 2` },
  { id: "tangent", given: ["x squared"], means: { do: "tangent", isNormal: false }, gives: "y=2x-1", say: `what line just touches the curve at x = 1
      put a tangent on at x = 1
      equation of the tangent line where x = 1` },
  { id: "integrate", given: ["3x squared plus 2"], means: { do: "integrate", from: null }, gives: "x^3+2x+C", say: `what function has this as its derivative
      do the integral
      reverse the differentiation` },
  { id: "definite integral", given: ["x squared"], means: [{ do: "integrate" }, { do: "between" }], gives: "9", say: `add up the area below this from 0 to 3
      integral from 0 up to 3
      how much area is under it between x = 0 and x = 3` },
  { id: "area between curves", given: PAIR, means: { do: "between" }, gives: "\\frac{9}{2}", say: `what area do they enclose
      find the size of the region between the curves
      how big is the gap between these two graphs` },
  { id: "limit", given: ["sin(x)/x"], means: { do: "limit" }, gives: "=1", say: `what happens to this near x = 0
      as x shrinks to 0 what does this become
      work out the limit at 0` },
  { id: "largest value", given: ["x cubed minus 3x"], means: { do: "extreme" }, gives: "18", say: `what's the most this can be between 0 and 3
      highest value from 0 to 3
      find the maximum of this for x between 0 and 3` },
  { id: "mean", given: DATA, means: { do: "statistics", measure: "mean" }, gives: "\\bar{x}=5", say: `average these numbers
      what's the mean value here
      find the average of that list` },
  { id: "median", given: DATA, means: { do: "statistics", measure: "median" }, gives: "4", say: `which number is in the middle
      median please
      tell me the median value` },
  { id: "standard deviation", given: DATA, means: { do: "statistics", measure: "standard-deviation" }, gives: "\\sqrt{30}", say: `how much do these numbers vary, as a standard deviation
      calculate sigma for this data
      get me the standard deviation` },
  { id: "combinations", means: [{ do: "count", ways: "combinations" }, { do: "evaluate" }], gives: "120", say: `how many ways can i choose 3 things from 10
      choosing 3 from 10, how many ways
      pick 3 out of 10, how many possibilities` },
  { id: "binomial", means: { do: "probability", distribution: { kind: "binomial" } }, gives: isTold(/\\frac\{15\}\{128\}|0\.1171875/), say: `what's the chance of getting 3 heads in 10 flips of a coin
      flip a coin 10 times, what is the probability of exactly 3 heads
      n = 10, p = 0.5, find P(X = 3)` },
  { id: "distance", given: ["(1, 2)", "(4, 6)"], means: { do: "vector", operation: "distance" }, gives: "d=5", say: `how far is one point from the other
      find the length between the two points
      what's the gap between these points` },
  { id: "determinant", given: ["matrix 2, 1; 1, 2"], means: { do: "matrix", operation: "determinant" }, gives: "=3", say: `work out det of this
      calculate the determinant please
      what does the determinant come to` },
  { id: "zoom out", given: GRAPH, means: { do: "change-graph" }, gives: (page) => { const v = graphIn(page)?.viewport; return !!v && v.xMax - v.xMin > 11; }, say: `pull back a bit
      show me more of the graph
      zoom out so i can see everything` },
  { id: "hide the grid", given: GRAPH, means: { do: "change-graph" }, gives: (page) => graphIn(page)?.settings.showGrid === false, say: `remove the lines in the background
      no grid lines please
      turn the gridlines off` },
  { id: "mark the turning point", given: GRAPH, means: { do: "mark" }, gives: (page) => graphIn(page)?.expressions.some((e) => e.isMarked) === true, say: `put a dot on the lowest point
      highlight the turning point
      label the minimum on the graph` },
  { id: "decimal places", given: ["solve 3x equals 2"], means: { do: "present" }, gives: "0.67", say: `round it to two decimal places
      just 2 decimals please
      show that correct to 2 dp` },
  { id: "replace a term", given: ["x squared plus 3x"], means: { intent: "correction" }, gives: (page) => page.page().length === 1 && (page.page()[0] ?? "").includes("x^3"), say: `i meant x cubed, not x squared
      replace the x squared with an x cubed
      it should say x cubed instead of x squared` },
];
