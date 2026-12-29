import { figureIn, graphIn, isOnGraph, isTold, type Page, type Row } from "./run";

/**
 * Phrasings that were written before the words they use were looked for, to
 * tell how well MathLab does with someone it has never met. They were run once
 * as they stood, and that score is the one PROJECT_STATUS.md gives.
 */
const QUADRATIC = ["x squared minus 4x plus 3"];
const PAIR = ["x squared", "x plus 2"];
const GRAPH = ["plot x squared minus 4 from -5 to 5"];
const TABLE = ["make a table of x squared from 0 to 5"];
const DATA = ["2, 4, 4, 7, 8"];
const EQUATION = ["x squared minus 5x plus 6 equals 0"];
const MATRIX = ["matrix 2, 1; 1, 2"];
const width = (page: Page) => { const v = graphIn(page)?.viewport; return v ? v.xMax - v.xMin : NaN; };

export const UNSEEN: Row[] = [
  { id: "simplify", given: ["3x plus 5x minus 2"], means: { do: "transform", into: "simplified" }, gives: "8x-2", say: `can this be made any simpler
      get this into its simplest form
      boil this down
      write this more neatly
      is there a shorter way to write this` },
  { id: "expand", given: ["(x + 2)(x + 3)"], means: [{ do: "transform", into: "expanded" }, { intent: "correction" }], gives: "x^2+5x+6", say: `could you multiply the brackets out for me
      get rid of the brackets
      what do i get if i multiply this out
      foil this
      open up the brackets` },
  { id: "factorise", given: ["x squared plus 5x plus 6"], means: { do: "transform", into: "factorised" }, gives: "\\left(x+2\\right)\\left(x+3\\right)", say: `put this into brackets
      can you break this expression into simpler factors
      write this as a product
      factor it for me
      what does this factorise to` },
  { id: "complete the square", given: ["x squared plus 6x plus 1"], means: { do: "transform", into: "completed-square" }, gives: "(x+3)^2-8", say: `can you complete the square on this
      write it in completed square form
      put this into vertex form
      complete the square for me please
      completing the square` },
  { id: "solve", given: EQUATION, means: [{ do: "solve" }, { do: "analyse", aspect: "domain" }], gives: ["x=2", "x=3"], say: `what does x have to be
      what's x here
      get x
      i need the solutions to this
      can you crack this equation
      which numbers satisfy this` },
  { id: "rearrange", given: ["y = 3x + 2"], means: { do: "solve", variables: ["x"] }, gives: "x=", say: `get x by itself
      i want x on its own
      write this as x equals something
      rewrite it with x as the subject
      isolate x` },
  { id: "substitute", given: ["x squared plus 3x minus 4"], means: { do: "substitute" }, gives: "6", say: `what do you get if x is 2
      say x equals 2, what is it
      put 2 in for x
      what's the value of this at x = 2
      try x = 2` },
  { id: "simultaneous", given: ["x + y = 5", "x - y = 1"], means: { do: "solve" }, gives: ["x=3", "y=2"], say: `solve them both together
      find the x and y that work for both
      solve these two equations
      solve the pair of equations
      solve these at the same time` },
  { id: "divide", given: ["x cubed minus 1"], means: [{ do: "polynomial", operation: "divide" }, { do: "both-sides", operation: "divide" }], gives: "x^2+x+1", say: `divide by x minus 1
      do long division with x minus 1
      how many times does x minus 1 go into this
      divide this through by x minus 1
      find the quotient when you divide by x minus 1` },
  { id: "partial fractions", given: ["1/((x + 1)(x + 2))"], means: { do: "polynomial", operation: "partial-fractions" }, gives: "\\frac{1}{x+1}", say: `can you decompose this into partial fractions
      write it as partial fractions
      split this up into separate fractions
      do the partial fraction decomposition
      express as a sum of simpler fractions` },
  { id: "plot", given: QUADRATIC, means: [{ do: "graph" }, { do: "picture" }], gives: isOnGraph("x^2-4x+3"), say: `can i see this drawn out
      give me a picture of this function
      stick this on some axes
      show me the shape of this curve
      i'd like a sketch of it` },
  { id: "roots", given: QUADRATIC, means: [{ do: "solve" }, { do: "analyse", aspect: "intercepts" }], gives: ["1", "3"], say: `for which x does this come out as zero
      where does this function equal 0
      what are the zeros of this function
      when will this be equal to nothing
      tell me the roots of this quadratic` },
  { id: "x intercepts", given: QUADRATIC, means: [{ do: "analyse", aspect: "intercepts" }, { do: "solve" }], gives: ["(1,0)", "(3,0)"], say: `at which points does the curve cut the horizontal axis
      where does this meet the x axis exactly
      give me the points where it touches the x axis
      where are the x axis intercepts
      where will the graph hit the x axis` },
  { id: "y intercept", given: QUADRATIC, means: { do: "analyse", aspect: "intercepts" }, gives: "(0,3)", say: `where will the graph hit the y axis
      at which point does it cut the vertical axis
      what's the y axis intercept
      where does this start on the y axis
      give me the y intercept of this` },
  { id: "turning points", given: QUADRATIC, means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,-1)", say: `at what point does this curve turn round
      give me the coordinates of the vertex
      are there any stationary points
      where's the turning point of this parabola
      where does the graph stop going down` },
  { id: "maximum", given: ["4x minus x squared"], means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,4)", say: `what is the top value this reaches
      how high does this function get
      where does this reach its highest point
      what's the biggest this can be
      where is this at its largest` },
  { id: "minimum", given: QUADRATIC, means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,-1)", say: `how low can this go
      where does this reach its lowest point
      what's the smallest this can be
      what is the least value of this function
      where is this at its smallest` },
  { id: "domain", given: ["square root of (x minus 2)"], means: { do: "analyse", aspect: "domain" }, gives: "[2,\\infty)", say: `which numbers am i allowed to put in
      where is this function valid
      what x values work here
      state the domain
      which values can x have` },
  { id: "range", given: ["x squared plus 1"], means: { do: "analyse", aspect: "range" }, gives: "[1,\\infty)", say: `what values come out of this function
      state the range
      what can come out of this
      which y values can this give
      what set of values does y take` },
  { id: "asymptotes", given: ["1/(x - 2)"], means: { do: "analyse", aspect: "asymptotes" }, gives: ["x=2", "y=0"], say: `are there any asymptotes here
      give me the equations of any asymptotes
      which lines does this curve get close to but never reach
      asymptotes?
      is there an asymptote` },
  { id: "increasing", given: QUADRATIC, means: { do: "analyse", aspect: "monotonicity" }, gives: "increasing on", say: `for what values does this go up
      over which values of x is this rising
      where's the function going up
      when does this start increasing
      on which interval does it increase` },
  { id: "inflections", given: ["x cubed minus 3x squared"], means: { do: "analyse", aspect: "inflections" }, gives: "(1,-2)", say: `where does the curve switch from bending down to bending up
      has it got a point of inflection
      are there any inflection points
      give me the point of inflection
      at what point does the concavity change` },
  { id: "intersections", given: PAIR, means: { do: "compare", wants: "meeting" }, gives: ["(-1,1)", "(2,4)"], say: `where do the graphs cross each other
      at which points do these meet
      where are both functions equal
      do these ever cross
      give me the points where they intersect` },
  { id: "compare", given: PAIR, means: { do: "compare" }, gives: isTold(/x\+2/), say: `how are these two different
      put these side by side
      what do these two have in common
      tell me the difference between these functions
      do a comparison of these two` },
  { id: "move", given: ["x squared"], means: { do: "move-curve" }, gives: "x^2+3", say: `slide the curve up by 3 units
      take the graph up 3
      shift everything 3 units upwards
      can you move this 3 units up
      translate this vertically by 3` },
  { id: "reflect", given: ["x squared plus 1"], means: { do: "move-curve" }, gives: "-x^2-1", say: `flip this in the x axis
      give me its reflection in the x axis
      what does it look like upside down
      mirror this in the x-axis
      reflect in y = 0` },
  { id: "differentiate", given: ["x cubed minus 2x"], means: { do: "differentiate", order: 1 }, gives: "3x^2-2", say: `what do you get when you differentiate this
      i need the derivative of this
      give me dy/dx
      show me the gradient function
      at what rate does this change
      could you differentiate that for me` },
  { id: "second derivative", given: ["x cubed minus 2x"], means: { do: "differentiate", order: 2 }, gives: "6x", say: `what's the second derivative of this
      differentiate it two times
      give me the 2nd derivative
      i need d2y/dx2
      take two derivatives of this` },
  { id: "gradient at a point", given: ["x cubed minus 2x"], means: { do: "differentiate" }, gives: "10", say: `how steep is this when x equals 2
      what's the gradient of the curve where x is 2
      find the slope of this at the point x = 2
      at x = 2 what is the gradient
      what is the derivative when x = 2` },
  { id: "tangent", given: ["x squared"], means: { do: "tangent", isNormal: false }, gives: "y=2x-1", say: `what's the equation of the tangent at x = 1
      give me the line tangent to this at x = 1
      draw me a tangent at x = 1
      where x is 1, what is the tangent
      i want the tangent line when x = 1` },
  { id: "normal", given: ["x squared"], means: { do: "tangent", isNormal: true }, gives: "y=-\\frac{1}{2}x+\\frac{3}{2}", say: `what's the equation of the normal at x = 1
      give me the normal line at x = 1
      which line is perpendicular to the curve at x = 1
      i want the normal when x = 1
      get the normal where x is 1` },
  { id: "integrate", given: ["3x squared plus 2"], means: { do: "integrate", from: null }, gives: "x^3+2x+C", say: `what do you get if you integrate this
      could you integrate that
      i need the integral of this
      give me an antiderivative
      what's this integrated` },
  { id: "definite integral", given: ["x squared"], means: [{ do: "integrate" }, { do: "between" }], gives: "9", say: `what's the integral of this between 0 and 3
      how big is the area under this between 0 and 3
      evaluate the integral of this from 0 to 3
      integrate that from x = 0 to x = 3
      calculate the area under the curve from 0 to 3` },
  { id: "show an area", given: ["x squared"], means: [{ do: "area" }, { do: "between" }], gives: (page) => figureIn(page)?.kind === "area", say: `can you shade the area under this from 0 to 3
      let me see the area under the curve from 0 to 3
      show what the area from 0 to 3 looks like
      shade in below the curve from 0 to 3
      draw the region under the graph from 0 to 3` },
  { id: "area between curves", given: PAIR, means: { do: "between" }, gives: "\\frac{9}{2}", say: `how much space is there between the two curves
      what's the area enclosed by these
      give me the area between the two graphs
      calculate the enclosed area
      work out the area the curves trap` },
  { id: "volume of revolution", given: ["square root of x"], means: { do: "revolve" }, gives: (page) => figureIn(page)?.kind === "revolution", say: `rotate this about the x axis between 0 and 4
      what solid do you get spinning this around the x axis from 0 to 4
      revolve the region around the x axis from 0 to 4
      spin this about the x axis between x = 0 and x = 4
      find the volume of revolution about the x axis from 0 to 4` },
  { id: "limit", given: ["sin(x)/x"], means: { do: "limit" }, gives: "=1", say: `what's the limit as x goes to zero
      what does this get close to when x is near 0
      where is this heading as x tends to 0
      give me the limit as x approaches 0
      what number does it approach as x goes to 0` },
  { id: "steps", given: ["differentiate x squared times sin x"], means: { do: "steps" }, gives: isTold(/Product rule/), say: `how did you do that
      can you show how you got this
      explain that to me
      i want to see each step
      go through it step by step` },
  { id: "largest value", given: ["x cubed minus 3x"], means: { do: "extreme" }, gives: "18", say: `what's the largest this gets from 0 to 3
      find the greatest value between 0 and 3
      what is the maximum on the interval 0 to 3
      biggest value of this between x = 0 and x = 3
      maximum value from x = 0 to x = 3` },
  { id: "mean", given: DATA, means: { do: "statistics", measure: "mean" }, gives: "\\bar{x}=5", say: `what's the average of my numbers
      give me the mean of the data
      work out the mean for me
      what do these come to on average
      mean average` },
  { id: "median", given: DATA, means: { do: "statistics", measure: "median" }, gives: "4", say: `what's the median here
      which value is the middle one
      give me the median of the data
      i need the median
      what is the middle of the data` },
  { id: "standard deviation", given: DATA, means: { do: "statistics", measure: "standard-deviation" }, gives: "\\sqrt{30}", say: `what's the standard deviation of my data
      give me the sd
      how spread out are my numbers
      i need the standard deviation
      find the std deviation of these` },
  { id: "combinations", means: [{ do: "count", ways: "combinations" }, { do: "evaluate" }], gives: "120", say: `how many ways to choose 3 people out of 10
      in how many ways can i select 3 books from 10
      how many different sets of 3 can you make from 10
      number of ways to pick 3 from 10
      from 10 people how many ways can you choose 3` },
  { id: "binomial", means: { do: "probability", distribution: { kind: "binomial" } }, gives: isTold(/\\frac\{15\}\{128\}|0\.1171875/), say: `if i toss a coin 10 times how likely is 3 heads
      what are the chances of 3 heads from 10 tosses
      probability that i get exactly 3 heads in 10 coin flips
      a coin is flipped 10 times, find the probability of 3 heads
      X ~ B(10, 0.5), find P(X = 3)` },
  { id: "normal distribution", means: { do: "probability", distribution: { kind: "normal" } }, gives: "0.90879", say: `mean 100, standard deviation 15, normal distribution, probability of less than 120
      probability X < 120 when X is normal with mean 100 and standard deviation 15
      heights are normally distributed with mean 100 and sd 15, what's the probability of less than 120
      given a normal distribution with mean 100 and standard deviation 15, find P(X < 120)
      what's the chance a normal variable with mean 100 and sd 15 is under 120` },
  { id: "dot product", given: ["a = (1, 2, 3)", "b = (4, 5, 6)"], means: { do: "vector", operation: "dot" }, gives: "=32", say: `what do you get if you dot these
      give me the dot product of a and b
      dot a with b
      what's the scalar product
      i need the dot product` },
  { id: "distance", given: ["(1, 2)", "(4, 6)"], means: { do: "vector", operation: "distance" }, gives: "d=5", say: `how far is it between the points
      what's the distance from one point to the other
      give me the distance between these points
      how long is the line between them
      how far apart are the two points` },
  { id: "midpoint", given: ["(1, 2)", "(4, 6)"], means: { do: "vector", operation: "midpoint" }, gives: "\\frac{5}{2}", say: `where's the midpoint
      what point is halfway between these two
      give me the midpoint of these points
      find the point in the middle of these
      where is the middle of the line between them` },
  { id: "determinant", given: MATRIX, means: { do: "matrix", operation: "determinant" }, gives: "=3", say: `what's the determinant of this matrix
      give me the determinant
      i need the det of this
      can you work out its determinant
      determinant?` },
  { id: "eigenvalues", given: MATRIX, means: { do: "matrix", operation: "eigenvalues" }, gives: ["\\lambda=3", "\\lambda=1"], say: `what's the eigenvalues of this matrix
      give me its eigenvalues
      i need the eigenvalues
      can you find eigenvalues for this
      which eigenvalues does it have` },
  { id: "modulus", given: ["3 + 4i"], means: [{ do: "complex", operation: "modulus" }, { do: "vector", operation: "magnitude" }], gives: "=5", say: `how big is this complex number
      give me the modulus of this
      what's the size of this number
      i need the modulus
      what is |z|` },
  { id: "zoom in", given: GRAPH, means: { do: "change-graph" }, gives: (page) => width(page) < 9, say: `get in closer
      zoom in please
      can i have a closer look
      zoom in on the turning point
      zoom right in` },
  { id: "bigger", given: GRAPH, means: [{ do: "change-graph" }, { do: "change-figure" }], gives: (page) => (graphIn(page)?.settings.height ?? 0) > 380, say: `could the graph be bigger
      i can't see the graph, make it bigger
      make that graph a bit bigger
      increase the graph size
      double the size of the graph` },
  { id: "hide the grid", given: GRAPH, means: { do: "change-graph" }, gives: (page) => graphIn(page)?.settings.showGrid === false, say: `can you get rid of the grid
      i don't need the grid lines
      grid off
      make the grid disappear
      clear the grid` },
  { id: "mark the roots", given: GRAPH, means: { do: "mark" }, gives: (page) => graphIn(page)?.expressions.filter((e) => e.isMarked).length === 2, say: `add labels to the intercepts with the x axis
      show me the roots on the graph
      mark on the roots
      can you label where it crosses the x axis
      put the roots on the graph` },
  { id: "extend a table", given: TABLE, means: [{ do: "change-table" }, { do: "change-figure" }], gives: (page) => page.only("table").at(-1)?.content.rows.at(-1)?.[0] === "10", say: `i want the table to go up to 10
      carry the table on to 10
      can you make the table longer, up to 10
      take the table up to 10
      make the table reach 10` },
  { id: "smaller intervals", given: TABLE, means: { do: "change-table" }, gives: (page) => (page.only("table").at(-1)?.content.rows.length ?? 0) > 6, say: `can the table go up in 0.5s
      give the table smaller steps
      use a step size of 0.5
      i need more rows in the table
      make the gaps smaller` },
  { id: "decimal places", given: ["solve 3x equals 2"], means: { do: "present" }, gives: "0.67", say: `can i have that to 2 decimal places
      round that off to 2dp
      give me 2 decimal places
      to 2 decimal places please
      what's that to 2 d.p.` },
  { id: "change the limits", given: ["integrate x squared from 0 to 3"], means: [{ do: "change-limits" }, { do: "change-figure" }, { intent: "correction" }], gives: "\\frac{125}{3}", say: `make the limits go from 0 to 5
      can you use 0 to 5 as the limits instead
      the upper limit should be 5
      change the top limit to 5
      do it from 0 to 5 instead` },
  { id: "replace a term", given: ["x squared plus 3x"], means: { intent: "correction" }, gives: (page) => page.page().length === 1 && (page.page()[0] ?? "").includes("x^3"), say: `can you change x squared to x cubed
      the x squared should be x cubed
      sorry, x cubed not x squared
      swap out x squared for x cubed
      make that x squared an x cubed` },
];
