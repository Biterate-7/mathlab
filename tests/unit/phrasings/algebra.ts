import type { Row } from "./run";

export const ALGEBRA: Row[] = [
  {
    id: "simplify", given: ["2x plus 3x minus x plus 4"], means: { do: "transform", into: "simplified" }, gives: "4x+4",
    say: `simplify this
      simplify it please
      can you simplify this expression
      make this simpler
      make it as simple as possible
      reduce this to its simplest form
      tidy this up
      collect like terms
      collect the like terms in this
      gather up the like terms
      combine the like terms
      put this in its simplest form
      write this more simply
      can this be simplified
      simplfy this
      simplifiy the expression
      clean this up for me
      boil this down
      could you tidy up this expression
      what does this simplify to
      get this into simplest form
      i need to simplify this
      simplify 2x plus 3x minus x plus 4`,
  },
  {
    id: "expand", given: ["(x + 2)(x - 3)"], means: [{ do: "transform", into: "expanded" }, { intent: "correction" }], gives: "x^2-x-6",
    say: `expand this
      expand the brackets
      multiply out the brackets
      multiply this out
      open up the brackets
      get rid of the brackets
      remove the brackets
      expand and simplify
      expand it out
      foil this
      can you expand these brackets
      times out the brackets
      write this without brackets
      distribute this
      multiply the brackets together
      could you multiply everything out
      expnad this
      expand brackets pls
      expand (x + 2)(x - 3)
      what do you get when you expand this
      what is this multiplied out
      break open the brackets`,
  },
  {
    id: "factorise", given: ["x squared plus 5x plus 6"], means: { do: "transform", into: "factorised" }, gives: "(x+2)(x+3)",
    say: `factorise this
      factorize it
      factor this
      put this into brackets
      write it as a product of factors
      can you break this expression into simpler factors
      break this down into factors
      find the factors
      what are the factors of this
      put it back into brackets
      split this into factors
      factorise fully
      factorise this completely
      express this as a product
      write this in factored form
      turn it into brackets
      get this in factorised form
      factorsie this
      factor the quadratic
      how does this factorise
      does this factorise
      put this in double brackets
      factorise x squared plus 5x plus 6`,
  },
  {
    id: "complete the square", given: ["x squared plus 6x plus 5"], means: { do: "transform", into: "completed-square" }, gives: "(x+3)^2-4",
    say: `complete the square
      complete the square for this
      write it in completed square form
      put this in completed square form
      completing the square
      can you complete the square
      get this into vertex form
      write this in the form (x + p) squared plus q
      express it as a completed square
      complete the sqaure
      complete the square on this quadratic
      vertex form please
      show it in completed-square form
      what is this in completed square form
      rewrite this by completing the square
      use completing the square
      i want the completed square
      turning point form
      complete the square of x squared plus 6x plus 5
      change it to completed square form`,
  },
  {
    id: "solve", given: ["x squared minus 5x plus 6 equals 0"], means: [{ do: "solve" }, { do: "analyse", aspect: "domain" }], gives: ["x=2", "x=3"],
    say: `solve this
      solve it
      solve for x
      find x
      what is x
      work out x
      what's the value of x
      find the value of x
      what does x equal
      find the solutions
      what are the solutions
      solve the equation
      what values of x work
      which values of x satisfy this
      for what x is this true
      get the answers for x
      solve this quadratic
      sovle this
      find the possible values of x
      what could x be
      determine x
      when is this true
      solve x squared minus 5x plus 6 equals 0
      can you work out what x is`,
  },
  {
    id: "solve an inequality", given: ["3x minus 2 is greater than 7"], means: [{ do: "solve" }, { do: "analyse", aspect: "domain" }], gives: "x>3",
    say: `solve this
      solve this inequality
      solve the inequality for x
      for which values of x is this true
      find the range of values of x
      what values of x satisfy this
      find x
      when is this true
      solve for x
      which values of x work
      find the solution set
      find the set of values of x
      where does this hold
      where is this true
      sovle the inequality
      what x values make this true
      solve 3x minus 2 is greater than 7
      solve 3x - 2 > 7
      what must x be
      when does this hold
      what are the possible values of x
      work out the values of x`,
  },
  {
    id: "simultaneous equations", given: ["x plus y equals 5", "x minus y equals 1"], means: { do: "solve" }, gives: ["x=3", "y=2"],
    say: `solve these simultaneously
      solve the simultaneous equations
      solve these two equations
      solve both equations together
      solve them at the same time
      find x and y
      work out x and y
      solve this pair of equations
      solve the system
      solve the system of equations
      solve for x and y
      what are x and y
      find the values of x and y
      solve these equations
      which x and y satisfy both
      what values of x and y work in both
      solve them together
      solve simultaneously
      use both equations to find x and y
      solve these simultaniously
      solve x + y = 5 and x - y = 1`,
  },
  {
    id: "rearrange", given: ["y equals 3x plus 2"], means: { do: "solve", variables: ["x"] }, gives: "x=\\frac{y}{3}-\\frac{2}{3}",
    say: `make x the subject
      rearrange for x
      rearrange this to make x the subject
      solve for x
      get x on its own
      get x by itself
      isolate x
      write x in terms of y
      express x in terms of y
      change the subject to x
      find x in terms of y
      what is x in terms of y
      make x the subject of the formula
      rearrange to find x
      rearrange so x is on its own
      rearange for x
      could you rearrange it for x
      i want x as the subject
      make x the subject of y equals 3x plus 2
      rearrange the equation to get x on its own`,
  },
  {
    id: "substitute", given: ["x squared plus 3x minus 4"], means: [{ do: "substitute" }], gives: "6",
    say: `substitute x = 2
      put x equals 2 into this
      plug in x = 2
      sub in x = 2
      what is this when x is 2
      let x be 2
      find the value when x = 2
      evaluate this at x = 2
      work this out for x equals 2
      what do you get if x is 2
      replace x with 2
      set x to 2
      if x is 2 what is this
      put 2 in for x
      use x = 2
      plug 2 into this
      calculate it when x equals 2
      sub x equals two
      what does this equal when x is 2
      what's the value at x equals 2
      try x = 2
      substitue x = 2
      work out its value if x = 2`,
  },
  {
    id: "evaluate", given: ["two thirds plus a quarter"], means: { do: "evaluate" }, gives: "\\frac{11}{12}",
    say: `work this out
      calculate this
      evaluate this
      what is this
      what does this come to
      what's the answer
      compute this
      find the value of this
      what does this equal
      how much is this
      do the calculation
      give me the answer
      work it out for me
      calcualte this
      find the answer
      tell me what this is
      evaluate it
      what is two thirds plus a quarter
      whats this equal to
      can you work out 2/3 + 1/4
      what does this make`,
  },
  {
    id: "divide polynomials", given: ["x cubed minus 2x squared plus 4"], means: { do: "polynomial", operation: "divide" }, gives: "x^2-x-1",
    say: `divide this by x minus 1
      divide it by x - 1
      do polynomial division by x minus 1
      polynomial long division by x - 1
      use long division to divide this by x minus 1
      what do you get when you divide this by x minus 1
      what is this divided by x minus 1
      how many times does x minus 1 go into this
      find the quotient when this is divided by x minus 1
      find the quotient and remainder when this is divided by x minus 1
      long divide this by x minus 1
      carry out the division by x minus 1
      divide x cubed minus 2x squared plus 4 by x minus 1
      divde this by x minus 1
      can you divide the expression by x-1
      synthetic division by x minus 1
      algebraic division by x minus 1
      algebraic long division with x minus 1`,
  },
  {
    id: "remainder", given: ["x cubed minus 2x squared plus 4"], means: { do: "polynomial", operation: "divide" }, gives: "3",
    say: `find the remainder when this is divided by x minus 1
      what is the remainder when it is divided by x - 1
      what's left over when you divide this by x minus 1
      what remainder do you get dividing by x - 1
      use the remainder theorem with x minus 1
      remainder on division by x minus 1
      remainder when divided by x - 1
      work out the remainder after dividing by x minus 1
      divide this by x minus 1 and give the remainder
      what's the remainder if i divide this by x minus 1
      tell me the remainder on dividing by x - 1
      calculate the remainder when dividing this by x minus 1
      find what is left over after dividing by x minus 1
      the remainder when x cubed minus 2x squared plus 4 is divided by x minus 1
      get the remainder for division by x minus 1
      remainer when divided by x minus 1`,
  },
  {
    id: "coefficient", given: ["x cubed minus 2x squared plus 4"], means: { do: "polynomial", operation: "coefficient" }, gives: "-2",
    say: `find the coefficient of x squared
      what is the coefficient of x squared
      what's the number in front of x squared
      coefficient of x^2
      which number multiplies x squared
      what number is in front of the x squared term
      give me the x squared coefficient
      tell me the coefficient of the x squared term
      read off the coefficient of x squared
      what is x squared multiplied by
      coeficient of x squared
      find the x squared coefficient
      the coefficient on x squared
      identify the coefficient of x squared
      which number is in front of x squared
      work out the coefficient of x squared in this
      find the coefficient of x squared in x cubed minus 2x squared plus 4`,
  },
  {
    id: "degree", given: ["x cubed minus 2x squared plus 4"], means: { do: "polynomial", operation: "degree" }, gives: "3",
    say: `find the degree
      what degree is this
      what is the degree of this polynomial
      what's the highest power
      highest power of x
      what is the biggest power of x
      degree of this
      what order is this polynomial
      tell me the degree
      find the highest power in this
      state the degree of the polynomial
      what's the largest exponent
      which is the highest power of x
      degree of the polynomial please
      work out the degree of this
      what is the order of the polynomial`,
  },
  {
    id: "partial fractions", given: ["(3x + 5)/((x + 1)(x + 2))"], means: { do: "polynomial", operation: "partial-fractions" }, gives: ["\\frac{2}{x+1}", "\\frac{1}{x+2}"],
    say: `split this into partial fractions
      partial fractions
      write it as partial fractions
      express this in partial fractions
      break this into partial fractions
      decompose into partial fractions
      find the partial fractions
      separate this into partial fractions
      partial fraction decomposition
      do partial fractions on this
      break the fraction into simpler fractions
      split the fraction up
      write this as a sum of simpler fractions
      split it into two fractions
      resolve into partial fractions
      put this in partial fractions
      use partial fractions
      split up this fraction into partial fractions
      parital fractions please
      turn this into partial fractions`,
  },
  {
    id: "both sides", given: ["3x plus 2 equals 11"], means: { do: "both-sides", operation: "subtract" }, gives: "3x=9",
    say: `subtract 2 from both sides
      take 2 from both sides
      take away 2 from each side
      take 2 off both sides
      minus 2 from both sides
      minus 2 on both sides
      take 2 away from both sides
      subtract two from each side
      do minus 2 to both sides
      take off 2 from both sides
      subtract 2 on both sides
      knock 2 off both sides
      can you subtract 2 from both sides
      remove 2 from both sides
      subtract 2 from both sides of the equation
      substract 2 from both sides`,
  },
];
