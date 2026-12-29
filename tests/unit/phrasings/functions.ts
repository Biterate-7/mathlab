import { graphIn, isOnGraph, isTold, type Row } from "./run";

const QUADRATIC = ["x squared minus 4x plus 3"];
const PAIR = ["x squared", "x plus 2"];
export const FUNCTIONS: Row[] = [
  {
    id: "plot", given: QUADRATIC, means: [{ do: "graph" }, { do: "picture" }], gives: isOnGraph("x^2-4x+3"),
    say: `plot this
      graph this
      draw this
      sketch this
      draw the graph
      show me what this looks like
      show this on a graph
      put this on a graph
      draw the curve
      what does this look like
      plot the function
      let me see the graph
      can you draw it
      make a graph of this
      visualise this
      sketch the curve
      display the graph
      i want to see the graph
      turn this into a graph
      plto this
      graph it please
      show me the graph
      what does the graph look like
      plot x squared minus 4x plus 3
      draw y equals x squared minus 4x plus 3`,
  },
  {
    id: "roots", given: QUADRATIC, means: [{ do: "solve" }, { do: "analyse", aspect: "intercepts" }], gives: ["1", "3"],
    say: `find the roots
      what are the roots
      where does this equal zero
      where is it zero
      when does this reach zero
      find the zeros
      where does this hit zero
      solve when it equals zero
      what makes this zero
      which x values make this zero
      can you work out what happens when this reaches zero
      set this equal to zero and solve
      put it equal to zero
      where does it become zero
      for what x is it zero
      when is this zero
      roots please
      find its roots
      what values of x give zero
      can you get the roots
      find the solutions when it is zero
      where does the function vanish
      find the real roots`,
  },
  {
    id: "x intercepts", given: QUADRATIC, means: [{ do: "analyse", aspect: "intercepts" }, { do: "solve" }], gives: ["(1,0)", "(3,0)"],
    say: `find where it crosses the x axis
      where does it cut the x axis
      where does the graph meet the x axis
      x intercepts
      find the x-intercepts
      where does the curve touch the x axis
      where does it hit the x axis
      when does it cross the x-axis
      at what points does it cross the x axis
      which points are on the x axis
      find the points where the graph crosses the x axis
      x axis crossings
      show me where it crosses the x axis
      crossing points with the x axis
      where is it on the x axis
      where does the line go through the x axis
      where does the curve intersect the x axis
      find the x intercpets
      tell me where this meets the x axis
      coordinates of the x intercepts
      where does it pass through the x axis`,
  },
  {
    id: "y intercept", given: QUADRATIC, means: { do: "analyse", aspect: "intercepts" }, gives: "(0,3)",
    say: `find where it crosses the y axis
      where does it cut the y axis
      where does the graph meet the y axis
      y intercept
      find the y-intercept
      what is the y intercept
      where does it hit the y axis
      when does it cross the y-axis
      at what point does it cross the y axis
      find the point where the graph crosses the y axis
      show me where it crosses the y axis
      crossing point with the y axis
      where does the line go through the y axis
      where does the curve intersect the y axis
      tell me where this meets the y axis
      coordinates of the y intercept
      where does it pass through the y axis
      y intecept please`,
  },
  {
    id: "turning points", given: QUADRATIC, means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,-1)",
    say: `find the turning points
      where does the curve turn
      show me where the curve turns
      find the stationary points
      where is the gradient zero
      where does it turn around
      what are the turning points
      can you find the highest and lowest points
      locate the stationary points
      where is the graph flat
      where does it level off
      find the critical points
      coordinates of the turning point
      find the vertex
      where is the vertex
      where does it change direction
      find the maxima and minima
      find max and min
      where does it stop decreasing and start increasing
      where is the slope zero
      find the turnign points
      where does the graph bend back
      find the peak and trough
      at which points is the derivative zero
      where are the stationary points`,
  },
  {
    id: "maximum", given: ["4x minus x squared"], means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,4)",
    say: `find the maximum
      what's the maximum value
      find the highest point
      where is it highest
      how high does it go
      what is the biggest value
      what's the largest value it can take
      what is the peak
      top of the curve
      where does it peak
      maximum point
      find the max
      where is the maximum
      what's the greatest value
      find the highest value
      at what x is it biggest
      what's the most it can be
      find the top of this curve
      how big can this get
      what is the highest it gets
      find the maximun`,
  },
  {
    id: "minimum", given: QUADRATIC, means: { do: "analyse", aspect: "stationary_points" }, gives: "(2,-1)",
    say: `find the minimum
      what's the minimum value
      find the lowest point
      where is it lowest
      how low does it go
      what is the smallest value
      what's the least value it can take
      bottom of the curve
      where does it bottom out
      minimum point
      find the min
      where is the minimum
      find the lowest value
      at what x is it smallest
      what's the least it can be
      find the bottom of this curve
      how small can this get
      what is the lowest it gets
      find the minimun
      minimum of x squared minus 4x plus 3`,
  },
  {
    id: "domain", given: ["square root of (x minus 2)"], means: { do: "analyse", aspect: "domain" }, gives: "[2,\\infty)",
    say: `find the domain
      what is the domain
      what values can x take
      which x values are allowed
      what can x be
      for what values of x is this defined
      where is this defined
      what values of x can i put in
      which inputs are allowed
      what inputs work
      allowed values of x
      where does this make sense
      when is this defined
      domain of the function
      domain please
      what x values can i use
      possible x values
      what are the possible inputs
      doman of this
      for which x does this exist
      find the set of possible x values`,
  },
  {
    id: "range", given: ["x squared plus 1"], means: { do: "analyse", aspect: "range" }, gives: "[1,\\infty)",
    say: `find the range
      what is the range
      what values can y take
      what values can it take
      what outputs are possible
      what are the possible outputs
      range of the function
      which y values are possible
      what can y be
      find the set of outputs
      what can the function output
      all the possible values of y
      possible values of the function
      find its range
      range please
      what are the possible y values
      which values can the function take
      what outputs can i get
      the range of x squared plus 1`,
  },
  {
    id: "asymptotes", given: ["1/(x - 2)"], means: { do: "analyse", aspect: "asymptotes" }, gives: ["x=2", "y=0"],
    say: `find the asymptotes
      what are the asymptotes
      where are the asymptotes
      does it have any asymptotes
      what lines does it never touch
      which lines does it get closer and closer to
      asymptotes of this
      equations of the asymptotes
      list the asymptotes
      show me the asymptotes
      asymtotes
      find any asymptotes
      what are its asymptotes
      tell me about the asymptotes
      where does the graph shoot off to infinity
      which lines does the curve approach
      where does it blow up
      has this got asymptotes
      work out the asymptotes
      find the asymptotes of 1/(x - 2)`,
  },
  {
    id: "symmetry", given: ["x squared plus 1"], means: { do: "analyse", aspect: "symmetry" }, gives: isTold(/even|symmetr/i),
    say: `is this even or odd
      is it symmetrical
      what symmetry does it have
      is this an even function
      is this an odd function
      does the graph have symmetry
      find the line of symmetry
      where is the line of symmetry
      describe the symmetry
      axis of symmetry
      is it symmetric about the y axis
      is it a mirror image
      find the axis of symmetry
      symmetry of this
      is this function odd
      test whether this is even or odd
      is the curve symmetric
      simmetry of this
      check the symmetry
      determine if it is odd or even`,
  },
  {
    id: "increasing", given: QUADRATIC, means: { do: "analyse", aspect: "monotonicity" }, gives: "\\text{increasing on }(2,\\infty)",
    say: `where is it increasing
      when is it going up
      where does it increase
      for what x is it increasing
      when does the graph go up
      where is the function rising
      for which values of x is it increasing
      where does the curve climb
      find where it is increasing
      where is it getting bigger
      on what interval is it increasing
      where is the gradient positive
      when is the slope positive
      where does it go uphill
      increasing interval
      find the intervals where it increases
      where is it growing
      when is it rising
      where does it slope upwards
      find where the function is increasing`,
  },
  {
    id: "decreasing", given: QUADRATIC, means: { do: "analyse", aspect: "monotonicity" }, gives: "\\text{decreasing on }(-\\infty,2)",
    say: `where is it decreasing
      when is it going down
      where does it decrease
      for what x is it decreasing
      when does the graph go down
      where is the function falling
      for which values of x is it decreasing
      where does the curve drop
      find where it is decreasing
      where is it getting smaller
      on what interval is it decreasing
      where is the gradient negative
      when is the slope negative
      where does it go downhill
      decreasing interval
      find the intervals where it decreases
      when is it falling
      where does it slope downwards`,
  },
  {
    id: "points of inflection", given: ["x cubed minus 3x squared"], means: { do: "analyse", aspect: "inflections" }, gives: "(1,-2)",
    say: `find the points of inflection
      inflection points
      where does the concavity change
      point of inflexion
      where is the inflection point
      where does it change from concave to convex
      where does the curve change how it bends
      where does the bend change
      does it have a point of inflection
      find any inflection points
      what are the points of inflection
      locate the inflection point
      inflexion points please
      show me the points of inflection
      coordinates of the point of inflection
      where does the curvature change
      where does the curvature switch
      infleciton point`,
  },
  {
    id: "continuity", given: ["1/(x - 2)"], means: { do: "analyse", aspect: "continuity" }, gives: isTold(/2/),
    say: `is this continuous
      where is it discontinuous
      does it have any breaks
      are there any gaps
      is it continuous everywhere
      where does it break
      any discontinuities
      find the discontinuities
      where is this not continuous
      check continuity
      is there a jump
      does the graph have a break in it
      can i draw it without lifting my pen
      is the function continuous
      where is it continuous
      does it have any holes
      is there a gap in the graph
      test for continuity
      tell me if this is continuous`,
  },
  {
    id: "intersections", given: PAIR, means: { do: "compare", wants: "meeting" }, gives: ["(-1,1)", "(2,4)"],
    say: `find where they meet
      where do they cross
      where do they intersect
      find the points of intersection
      find the intersection
      where do these two graphs meet
      when are they equal
      where are they the same
      intersection points
      where do the curves cross
      which points are on both
      at what points do they cross
      where do x squared and x plus 2 meet
      find the points in common
      when do they have the same value
      where does one cross the other
      where do the two curves touch
      find where the two graphs intersect
      find the coordinates where they cross
      find their interscetion
      crossing points
      common points`,
  },
  {
    id: "compare", given: PAIR, means: { do: "compare" }, gives: isTold(/x\+2/),
    say: `compare these two
      what's the difference between these
      compare the two functions
      how do they compare
      how are these different
      are these the same
      compare them
      what's different about these two
      how do these two differ
      tell me how they differ
      contrast these two
      compare x squared and x plus 2
      compare the graphs
      are they equivalent
      are these equal to each other
      show the differences between them
      look at them side by side
      compair these
      how does the first compare with the second`,
  },
  {
    id: "move", given: ["x squared"], means: { do: "move-curve" }, gives: "x^2+3",
    say: `shift it up by 3
      move it up 3
      translate it up by 3 units
      move the graph up 3
      raise it by 3
      slide it up 3
      push it up by three
      shift this up 3 units
      move the curve 3 up
      translate by 3 upwards
      lift it by 3
      move 3 units up
      bump it up by 3
      move it upwards by 3
      shift the graph 3 units up
      shfit it up 3
      translate the curve 3 units up
      move everything up by 3
      shift x squared up by 3
      move this vertically up by 3`,
  },
  {
    id: "reflect", given: ["x squared plus 1"], means: { do: "move-curve" }, gives: "-x^2-1",
    say: `reflect it in the x axis
      flip it over the x axis
      reflect this in the x-axis
      mirror it in the x axis
      turn it upside down
      flip it upside down
      reflect across the x axis
      reflect the graph in the x axis
      mirror image in the x axis
      flip it vertically
      flip the curve over the x axis
      reflect about the x axis
      flip in the x axis
      make it upside down
      reflection in the x axis
      relfect in the x axis
      flip the graph
      reflect it over the horizontal axis
      reflect the curve across the x axis`,
  },
  {
    id: "stretch", given: ["x squared"], means: { do: "move-curve" }, gives: "3x^2",
    say: `stretch it vertically by a factor of 3
      stretch it by 3 vertically
      stretch the graph vertically with scale factor 3
      stretch by scale factor 3 parallel to the y axis
      scale it vertically by 3
      vertical stretch by 3
      vertical stretch scale factor 3
      stretch it upwards by a factor of 3
      stretch it in the y direction by 3
      stretch by a factor of 3 in the y direction
      stretch vertically, factor 3
      stretch the curve 3 times vertically
      strech it vertically by 3
      stretch away from the x axis by 3
      stretch along the y axis by 3
      stretch x squared vertically by a factor of 3
      give it a vertical stretch of scale factor 3`,
  },
  {
    id: "add to a graph", given: ["plot x squared"], means: { do: "graph", isAdded: true }, gives: (page) => page.only("graph").length === 1 && isOnGraph("x^2", "x+2")(page) && graphIn(page) !== undefined,
    say: `add x plus 2 to the graph
      also plot x plus 2
      plot x plus 2 on the same graph
      put x plus 2 on there too
      draw x plus 2 on the same axes
      add the line x plus 2
      include x plus 2 on the graph
      overlay x plus 2
      superimpose x plus 2 on it
      now add x plus 2 to it
      add another curve, x plus 2
      put x plus 2 on the graph as well
      also show x plus 2
      add y equals x plus 2 to the graph
      draw x plus 2 on top of this graph`,
  },
];
