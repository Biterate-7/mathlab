import { figureIn, isTold, type Row } from "./run";

const between = (kind: string, from: number, to: number): Row["gives"] => (page) => {
  const figure = figureIn(page) as { kind: string; from?: unknown; to?: unknown } | undefined;
  return figure?.kind === kind && JSON.stringify(figure).includes(`"from":`) && [from, to].every((n) => JSON.stringify(figure).includes(String(n)));
};
export const CALCULUS: Row[] = [
  {
    id: "differentiate", given: ["x cubed minus 2x"], means: { do: "differentiate", order: 1 }, gives: "3x^2-2",
    say: `differentiate this
      find the derivative
      what's the derivative
      work out the rate of change
      find dy by dx
      find dy/dx
      how quickly is this function changing
      take the derivative
      differentiate with respect to x
      find the gradient function
      find the rate of change
      what is the gradient function
      get the first derivative
      show me how quickly it grows
      how fast is it changing
      d by dx of this
      what is f prime
      find f dash of x
      diff this
      derivative please
      diffrentiate this
      calculate the derivative
      find the slope function
      how fast does this change
      what's the rate of change of this
      differentiate x cubed minus 2x
      whats dy dx`,
  },
  {
    id: "second derivative", given: ["x cubed minus 2x"], means: { do: "differentiate", order: 2 }, gives: "6x",
    say: `find the second derivative
      differentiate twice
      differentiate this twice
      what is the second derivative
      find d squared y by d x squared
      find d2y/dx2
      find f double prime
      take the derivative twice
      differentiate it two times
      the second derivative please
      work out the second derivative
      get the 2nd derivative
      find the derivative of the derivative
      second derivitive
      find f''(x)
      second order derivative
      double differentiate this
      find the second derivative of x cubed minus 2x`,
  },
  {
    id: "gradient at a point", given: ["x cubed minus 2x"], means: [{ do: "differentiate" }], gives: "10",
    say: `find the gradient at x = 2
      what is the slope at x equals 2
      slope when x is 2
      how steep is it at x = 2
      gradient when x equals 2
      find the slope at x equals 2
      what's the rate of change at x = 2
      find dy by dx at x = 2
      the derivative at x = 2
      evaluate the derivative at x = 2
      how fast is it changing at x = 2
      how steep is the curve when x is 2
      what gradient does it have at x = 2
      steepness at x=2
      find f'(2)
      instantaneous rate of change at x = 2
      how quickly is it changing when x = 2
      the gradient of the curve at x equals two
      gradiant at x = 2
      find the slope of x cubed minus 2x at x = 2`,
  },
  {
    id: "tangent", given: ["x squared"], means: { do: "tangent", isNormal: false }, gives: "y=2x-1",
    say: `find the tangent at x = 1
      show the tangent at x equals one
      equation of the tangent at x = 1
      draw the tangent when x is 1
      tangent line at x = 1
      what's the tangent when x = 1
      find the equation of the tangent line when x equals 1
      tangent at x=1 please
      line that touches the curve at x = 1
      which line just touches it at x = 1
      tangent to the curve at x = 1
      work out the tangent at the point where x = 1
      give me the tangent at x equals 1
      get the equation of the tangent at x = 1
      tangant at x = 1
      touching line at x=1
      find the tangent to this at x = 1
      what is the tangent to the graph at x = 1
      find the tangent to x squared at x = 1`,
  },
  {
    id: "normal", given: ["x squared"], means: { do: "tangent", isNormal: true }, gives: "y=-\\frac{1}{2}x+\\frac{3}{2}",
    say: `find the normal at x = 1
      show the normal at x equals one
      equation of the normal at x = 1
      draw the normal when x is 1
      normal line at x = 1
      what's the normal when x = 1
      find the equation of the normal when x equals 1
      normal at x=1 please
      line perpendicular to the curve at x = 1
      find the perpendicular line at x = 1
      normal to the curve at x = 1
      work out the normal at the point where x = 1
      give me the normal at x equals 1
      line at right angles to the curve at x = 1
      find the normal to this at x = 1
      what is the normal to the graph at x = 1
      find the normal to x squared at x = 1`,
  },
  {
    id: "integrate", given: ["3x squared plus 2"], means: { do: "integrate", from: null }, gives: "x^3+2x+C",
    say: `integrate this
      find the integral
      what's the integral of this
      find the antiderivative
      anti-differentiate this
      integrate with respect to x
      indefinite integral
      undo the differentiation
      do the integral
      work out the integral
      go backwards from the derivative
      reverse the differentiation
      find the indefinite integral
      integral please
      intergrate this
      calculate the integral
      take the integral
      what's the antiderivative
      find a function whose derivative is this
      integrate 3x squared plus 2
      what differentiates to give this`,
  },
  {
    id: "definite integral", given: ["x squared"], means: [{ do: "integrate" }, { do: "between" }], gives: "9",
    say: `integrate this from 0 to 3
      integrate between 0 and 3
      integrate between zero and three
      find the integral from 0 to 3
      definite integral from 0 to 3
      work out the integral between 0 and 3
      integrate it with limits 0 and 3
      integral from 0 up to 3
      find the area under it from 0 to 3
      area under the curve between 0 and 3
      area between the curve and the x axis from 0 to 3
      how much area is under it from 0 to 3
      integrate x squared from 0 to 3
      evaluate the integral from 0 to 3
      what is the area under the graph between x = 0 and x = 3
      use limits 0 and 3 to integrate this
      intergrate from 0 to 3
      calculate the definite integral between 0 and 3
      area underneath the curve from x equals 0 to 3
      find the area beneath it between 0 and 3`,
  },
  {
    id: "show an area", given: ["x squared"], means: { do: "area" }, gives: between("area", 0, 3),
    say: `show the area under it from 0 to 3
      shade the area from 0 to 3
      shade the region under the curve between 0 and 3
      draw the area under the curve from 0 to 3
      show me the area between 0 and 3
      colour in the area under it from 0 to 3
      highlight the area under the graph from 0 to 3
      visualise the area from 0 to 3
      display the area under the curve from 0 to 3
      sketch the area from 0 to 3
      shade under the curve from 0 to 3
      shade between 0 and 3
      fill in the area under the curve from 0 to 3
      shade in the area beneath the curve from 0 to 3
      show the region under it between x=0 and x=3
      shade the bit under the curve from 0 to 3
      plot the area from 0 to 3
      shdae the area from 0 to 3
      illustrate the area under the curve from 0 to 3`,
  },
  {
    id: "area between curves", given: ["x squared", "x plus 2"], means: { do: "between" }, gives: "\\frac{9}{2}",
    say: `find the area between them
      area between the curves
      area enclosed by the two curves
      what's the area between these two
      area trapped between them
      find the enclosed area
      area bounded by the two graphs
      how much area is between the curves
      find the region between them
      work out the area between the two functions
      find the area between x squared and x plus 2
      area between both curves
      calculate the area enclosed between them
      area caught between the curves
      area sandwiched between the curves
      aera between them
      what area do they enclose
      find the size of the region between them`,
  },
  {
    id: "volume of revolution", given: ["square root of x"], means: { do: "revolve" }, gives: between("revolution", 0, 4),
    say: `rotate it about the x axis from 0 to 4
      revolve it around the x axis from 0 to 4
      spin it round the x axis between 0 and 4
      volume of revolution from 0 to 4
      solid of revolution about the x axis from 0 to 4
      find the volume when it is rotated about the x axis from 0 to 4
      turn it around the x axis from 0 to 4
      rotate 360 degrees about the x axis from 0 to 4
      what volume do you get rotating this about the x axis from 0 to 4
      rotate the curve about the x axis between x = 0 and x = 4
      spin the curve about the x axis from 0 to 4
      rotate the area under it about the x axis from 0 to 4
      show the solid when this is rotated round the x axis from 0 to 4
      swing it round the x axis from 0 to 4
      make a solid by rotating it about the x axis from 0 to 4
      volume generated when it's rotated about the x axis from 0 to 4
      rotaet it about the x axis from 0 to 4`,
  },
  {
    id: "limit", given: ["sin(x)/x"], means: { do: "limit" }, gives: "=1",
    say: `find the limit as x tends to 0
      limit as x goes to 0
      what happens as x approaches 0
      what does it approach as x gets close to 0
      limit at x = 0
      what does this tend to as x tends to 0
      what value does it get close to as x approaches 0
      limit when x approaches zero
      find the limit of this as x approaches zero
      take the limit as x goes to zero
      what's the limit as x nears 0
      as x tends to 0 what happens
      let x tend to 0
      lim x to 0
      lim as x -> 0
      what happens when x gets really close to 0
      limt as x tends to 0
      work out the limiting value as x approaches 0`,
  },
  {
    id: "steps", given: ["differentiate x squared times sin x"], means: { do: "steps" }, gives: isTold(/Product rule/),
    say: `show the working
      show me the steps
      step by step
      explain how
      show how to differentiate it
      walk me through it
      how do you do this
      show the steps for differentiating this
      how do i differentiate this
      explain each step
      explain the steps
      differentiate this step by step
      give me the working
      can i see the working out
      show your working
      take me through the steps
      break it down step by step
      show wroking
      how did you get that
      show the full method`,
  },
  {
    id: "implicit differentiation", given: ["x squared plus y squared equals 25"], means: { do: "differentiate" }, gives: "\\frac{-x}{y}",
    say: `differentiate implicitly
      differentiate this implicitly
      find dy/dx
      find dy by dx
      implicit differentiation
      use implicit differentiation
      do implicit differentiation on this
      work out dy by dx
      find the derivative implicitly
      what is dy by dx
      differentiate both sides with respect to x
      implicitly differentiate this
      get dy/dx by implicit differentiation
      find the gradient function
      differentiate x squared plus y squared equals 25 implicitly`,
  },
  {
    id: "largest value between two ends", given: ["x cubed minus 3x"], means: { do: "extreme" }, gives: "18",
    say: `find the maximum between 0 and 3
      the largest value between 0 and 3
      highest value from 0 to 3
      what is the biggest value for x between 0 and 3
      absolute maximum on [0, 3]
      global maximum from 0 to 3
      greatest value between x = 0 and x = 3
      find the maximum value on the interval from 0 to 3
      how high does it get between 0 and 3
      what's the maximum from 0 to 3
      maximum between x equals 0 and 3
      find the largest value on the interval [0, 3]
      where is it highest between 0 and 3
      maximise this between 0 and 3
      what's the most it can be between 0 and 3
      find the maximum of x cubed minus 3x between 0 and 3`,
  },
  {
    id: "find where the derivative is zero", given: ["differentiate x squared minus 6x"], means: [{ do: "solve" }, { do: "analyse", aspect: "stationary_points" }], gives: isTold(/3/),
    say: `where is it zero
      when does it equal zero
      set it to zero
      solve it equal to zero
      find where the derivative is zero
      where does the derivative vanish
      find the roots of the derivative
      when is the derivative 0
      solve for x when the derivative is zero
      where is the gradient zero
      find x when the derivative equals zero
      put the derivative equal to zero
      set the derivative equal to zero
      where does the derivative equal zero
      what makes the derivative zero`,
  },
];
