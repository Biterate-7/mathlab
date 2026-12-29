import { figureIn, graphIn, isOnGraph, isTold, type Row } from "./run";

/**
 * The last set to be written, in the words a student might use. What it got
 * right the first time is in PROJECT_STATUS.md. It has been learnt from since,
 * so another set would be needed to measure that again.
 */
const QUADRATIC = ["x squared minus 6x plus 8"];
const PAIR = ["x squared", "2x plus 3"];
const GRAPH = ["plot x squared minus 9 from -5 to 5"];
const DATA = ["3, 5, 5, 8, 9"];

export const STUDENT: Row[] = [
  { id: "simplify", given: ["7x minus 2x plus 4"], means: { do: "transform", into: "simplified" }, gives: "5x+4", say: `make this expression as short as you can
      can this be made any simpler
      tidy up the like terms please` },
  { id: "expand", given: ["(x + 1)(x + 4)"], means: { do: "transform", into: "expanded" }, gives: "x^2+5x+4", say: `open up the brackets
      multiply it all out for me
      what is this when it's expanded` },
  { id: "factorise", given: ["x squared plus 7x plus 12"], means: { do: "transform", into: "factorised" }, gives: "\\left(x+3\\right)\\left(x+4\\right)", say: `put this quadratic into two brackets
      could you factor that for me
      what does this factorise to` },
  { id: "complete the square", given: ["x squared plus 4x plus 1"], means: { do: "transform", into: "completed-square" }, gives: "\\left(x+2\\right)^2-3", say: `write this in completed square form
      do the completing the square thing` },
  { id: "solve", given: ["x squared minus 6x plus 8 equals 0"], means: { do: "solve" }, gives: ["x=2", "x=4"], say: `what are the two answers for x
      work out what x has to be
      get the solutions of this
      which values of x make this true` },
  { id: "solve in one go", means: { do: "solve" }, gives: "x=4", say: `solve 3x minus 5 equals 7
      find x if 3x - 5 = 7
      what is x when 3x minus 5 is 7` },
  { id: "inequality", means: { do: "solve" }, gives: "x>3", say: `solve 2x plus 1 is greater than 7
      for what values of x is 2x + 1 bigger than 7
      when is 2x + 1 > 7` },
  { id: "simultaneous", given: ["x + y = 7", "x - y = 1"], means: { do: "solve" }, gives: ["x=4", "y=3"], say: `solve both equations together
      what x and y satisfy both of these
      solve these as a pair` },
  { id: "rearrange", given: ["v = u + at"], means: { do: "solve", variables: ["t"] }, gives: "t=", say: `rearrange to make t the subject
      get t on its own
      write t in terms of the others` },
  { id: "substitute", given: QUADRATIC, means: [{ do: "substitute" }, { do: "evaluate" }], gives: "3", say: `put x = 5 into this
      what do you get if x is 5
      what's the value of this at x = 5` },
  { id: "partial fractions", given: ["1/((x+1)(x+3))"], means: { do: "polynomial", operation: "partial-fractions" }, gives: "\\frac{1}{2", say: `break this up into partial fractions
      write it as partial fractions` },
  { id: "plot", means: { do: "graph" }, gives: isOnGraph("\\sin x"), say: `draw the graph of sine x
      what does the graph of sin x look like
      i'd like to see sin x plotted
      graph sin(x) for me` },
  { id: "roots", given: QUADRATIC, means: [{ do: "analyse" }, { do: "solve" }], gives: ["2", "4"], say: `where are the zeros of this
      where does it hit the x axis
      when is this function zero` },
  { id: "turning point", given: QUADRATIC, means: { do: "analyse", aspect: "stationary_points" }, gives: "\\left(3,-1\\right)", say: `where's the vertex
      find the bottom of this curve
      what is the stationary point
      where does this curve turn round` },
  { id: "y intercept", given: QUADRATIC, means: { do: "analyse" }, gives: "8", say: `where does it cross the y axis
      what's the y intercept of this` },
  { id: "domain and range", given: ["square root of (x - 2)"], means: { do: "analyse", aspect: "domain" }, gives: "2", say: `which x values are allowed
      what is the domain of this function
      where is this function defined` },
  { id: "asymptotes", given: ["1/(x - 4)"], means: { do: "analyse", aspect: "asymptotes" }, gives: "x=4", say: `does this have any asymptotes
      find the asymptotes of the curve` },
  { id: "increasing", given: QUADRATIC, means: { do: "analyse", aspect: "monotonicity" }, gives: "3", say: `where is the function going up
      for which x is it increasing` },
  { id: "intersections", given: PAIR, means: { do: "compare", wants: "meeting" }, gives: ["-1", "3"], say: `where do the two graphs cross
      at which points do these two meet
      find where they are equal` },
  { id: "move", given: ["x squared"], means: { do: "move-curve" }, gives: "x^2+3", say: `move it up by 3
      shift the graph 3 units upwards
      translate this up 3` },
  { id: "differentiate", given: ["x cubed plus 2x"], means: { do: "differentiate" }, gives: "3x^2+2", say: `what's the derivative
      differentiate this with respect to x
      find the gradient function
      how fast does this change
      get dy/dx` },
  { id: "gradient at a point", given: ["x cubed"], means: { do: "differentiate" }, gives: "12", say: `how steep is it at x = 2
      find the gradient when x is 2
      what's the slope at the point where x equals 2` },
  { id: "second derivative", given: ["x cubed plus 2x"], means: { do: "differentiate", order: 2 }, gives: "6x", say: `differentiate it twice
      find the second derivative of this` },
  { id: "tangent", given: ["x squared"], means: { do: "tangent" }, gives: "4x-4", say: `give me the equation of the tangent at x = 2
      what line touches this at x = 2
      find the tangent to the curve when x equals 2` },
  { id: "integrate", given: ["3x squared"], means: { do: "integrate" }, gives: "x^3+C", say: `integrate that
      what's the antiderivative of this
      find the indefinite integral` },
  { id: "definite integral", given: ["3x squared"], means: { do: "integrate" }, gives: "=8", say: `integrate this from 0 to 2
      work out the integral between 0 and 2
      evaluate the integral with limits 0 and 2` },
  { id: "show an area", given: ["x squared"], means: { do: "area" }, gives: (page) => figureIn(page)?.kind === "area", say: `show the area under the curve from 0 to 2
      shade underneath it between 0 and 2` },
  { id: "area between", given: PAIR, means: { do: "between" }, gives: "\\frac{32}{3}", say: `what's the area between these curves
      how big is the region enclosed by the two graphs` },
  { id: "limit", means: { do: "limit" }, gives: "1", say: `what does sin x over x tend to as x tends to 0
      find the limit of sin(x)/x as x approaches 0
      work out the limit as x goes to 0 of sin(x)/x` },
  { id: "steps", given: ["x squared times sin x"], means: { do: "steps" }, gives: (page) => page.only("text").length > 0, say: `show me how to differentiate this
      go through the differentiation step by step` },
  { id: "statistics", given: DATA, means: { do: "statistics", measure: "mean" }, gives: "6", say: `what's the average of these
      find the mean of the data
      work out the mean` },
  { id: "median", given: DATA, means: { do: "statistics", measure: "median" }, gives: "5", say: `what's the middle value
      find the median of these numbers` },
  { id: "binomial", means: { do: "probability" }, gives: "0.117", say: `what's the probability of getting 3 heads in 10 coin tosses
      if i flip a coin 10 times what is the chance of exactly 3 heads
      X ~ B(10, 0.5), P(X = 3)` },
  { id: "combinations", means: [{ do: "count", ways: "combinations" }, { do: "evaluate" }], gives: "=10", say: `how many ways can you pick 2 from 5
      work out 5 choose 2
      how many different pairs can be made from 5 people` },
  { id: "matrix", given: ["matrix 3, 1; 2, 4"], means: { do: "matrix", operation: "determinant" }, gives: "10", say: `what's the determinant of this matrix
      work out the determinant
      find det of this` },
  { id: "eigenvalues", given: ["matrix 2, 1; 1, 2"], means: { do: "matrix", operation: "eigenvalues" }, gives: ["1", "3"], say: `find the eigenvalues of the matrix
      what are its eigenvalues` },
  { id: "vectors", given: ["(3, 4)"], means: { do: "vector", operation: "magnitude" }, gives: "5", say: `how long is this vector
      find the magnitude of the vector
      what's its length` },
  { id: "complex", given: ["3 + 4i"], means: { do: "complex", operation: "modulus" }, gives: "5", say: `find the modulus of this complex number
      what is its modulus
      how far is it from the origin` },
  { id: "solids", given: ["draw a sphere with radius 3"], means: { do: "measure" }, gives: "36\\pi", say: `what volume does this sphere have
      work out how much it can hold
      calculate its volume for me` },
  { id: "zoom", given: GRAPH, means: { do: "change-graph" }, gives: (page) => { const view = graphIn(page)!.viewport; return view.xMax - view.xMin < 10; }, say: `zoom in a bit
      can you zoom in on the graph` },
  { id: "grid", given: GRAPH, means: { do: "change-graph" }, gives: (page) => graphIn(page)?.settings.showGrid === false, say: `take away the grid lines
      get rid of the grid
      hide the grid please` },
  { id: "mark", given: GRAPH, means: { do: "mark" }, gives: (page) => graphIn(page)!.expressions.some((e) => e.isMarked), say: `mark where it crosses the x axis
      put dots on the roots
      label the turning point` },
  { id: "table", given: ["x squared"], means: { do: "table" }, gives: (page) => page.only("table").length === 1, say: `make me a table of values from 0 to 5
      tabulate this for x from 0 to 5` },
  { id: "present", given: ["2/3"], means: { do: "present" }, gives: "0.67", say: `round this to 2 decimal places
      give it to 2 dp
      write that correct to two decimal places` },
  { id: "change", given: ["3x squared plus 2x"], means: { intent: "correction" }, gives: "5x^2+2x", say: `change the 3 to a 5
      make the 3 a 5 instead
      the 3 should have been 5` },
  { id: "unsupported", means: { do: "unsupported" }, gives: isTold(/can’t|doesn’t|knows/), say: `solve the differential equation dy/dx = y
      find the maclaurin series of e^x
      carry out a hypothesis test` },
];
