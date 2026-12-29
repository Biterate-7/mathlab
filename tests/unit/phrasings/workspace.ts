import { graphIn, isOnGraph, type Page, type Row } from "./run";

const GRAPH = ["plot x squared minus 4 from -5 to 5"];
const PAIR = ["plot x squared and x plus 2"];
const TABLE = ["make a table of x squared from 0 to 5"];
const SOLVED = ["solve 3x equals 2"];
const width = (page: Page) => { const v = graphIn(page)?.viewport; return v ? v.xMax - v.xMin : NaN; };
const settings = (page: Page) => graphIn(page)?.settings;
const curves = (page: Page) => graphIn(page)?.expressions ?? [];
const rows = (page: Page) => page.only("table").at(-1)?.content.rows ?? [];
const isOneGraph = (page: Page) => page.only("graph").length === 1;
const lines = (page: Page) => page.page().join(" ").replaceAll(" ", "");

export const WORKSPACE: Row[] = [
  {
    id: "zoom in", given: GRAPH, means: { do: "change-graph" }, gives: (page) => isOneGraph(page) && width(page) < 9,
    say: `zoom in
      look closer
      zoom in a bit
      get closer
      zoom into the graph
      magnify it
      show it closer up
      can you zoom in
      closer please
      zoom in on the graph
      let me see it closer
      zoom in more
      take a closer look
      enlarge the middle
      zoom in on the origin
      zoom in x2`,
  },
  {
    id: "zoom out", given: GRAPH, means: { do: "change-graph" }, gives: (page) => isOneGraph(page) && width(page) > 11,
    say: `zoom out
      show more of the graph
      zoom out a bit
      pull back
      see more of it
      can you zoom out
      zoom the graph out
      show a wider view
      zoom out please
      let me see more of the graph
      zoom right out
      zoom back out
      make the view wider
      i want to see more of the curve
      look further out`,
  },
  {
    id: "bigger", given: GRAPH, means: [{ do: "change-graph" }, { do: "change-figure" }], gives: (page) => isOneGraph(page) && (settings(page)?.height ?? 0) > 330,
    say: `make the graph bigger
      make it bigger
      enlarge the graph
      bigger graph
      make the graph larger
      increase the size of the graph
      can you make the graph bigger
      i want a bigger graph
      the graph is too small
      make this graph bigger please
      blow up the graph
      expand the graph
      make the picture bigger
      make the graph taller
      larger graph please`,
  },
  {
    id: "smaller", given: GRAPH, means: [{ do: "change-graph" }, { do: "change-figure" }], gives: (page) => isOneGraph(page) && (settings(page)?.height ?? 999) < 310,
    say: `make the graph smaller
      make it smaller
      shrink the graph
      smaller graph
      reduce the size of the graph
      can you make the graph smaller
      i want a smaller graph
      the graph is too big
      make this graph smaller please
      shrink it
      make the picture smaller
      make the graph shorter
      scale the graph down
      smaller please
      decrease the size of the graph`,
  },
  {
    id: "hide the grid", given: GRAPH, means: { do: "change-graph" }, gives: (page) => settings(page)?.showGrid === false,
    say: `hide the grid
      turn off the grid
      remove the grid
      get rid of the grid
      no grid
      take the grid off
      take away the grid lines
      i don't want the grid
      turn the grid off
      remove the gridlines
      hide grid lines
      lose the grid
      without the grid
      switch off the grid
      can you hide the grid
      delete the grid`,
  },
  {
    id: "show the grid again", given: [...GRAPH, "hide the grid"], means: { do: "change-graph" }, gives: (page) => settings(page)?.showGrid === true,
    say: `show the grid
      turn on the grid
      bring back the grid
      put the grid back
      add a grid
      turn the grid on
      i want the grid back
      show grid lines
      add gridlines
      switch on the grid
      can you show the grid
      let me see the grid
      display the grid
      put a grid on the graph
      unhide the grid`,
  },
  {
    id: "change what the graph shows", given: GRAPH, means: [{ do: "change-graph" }, { do: "graph" }, { do: "change-figure" }], gives: (page) => isOneGraph(page) && graphIn(page)!.viewport.xMin === 0 && graphIn(page)!.viewport.xMax === 10,
    say: `show x from 0 to 10
      make the x axis go from 0 to 10
      change the x axis to 0 to 10
      set the x axis from 0 to 10
      show the graph from 0 to 10
      let x go from 0 to 10
      make x go from 0 to 10
      show it from x = 0 to x = 10
      set x between 0 and 10
      x axis from 0 to 10
      change the graph to go from 0 to 10
      have the x axis run from 0 to 10
      show the graph between x = 0 and x = 10
      make the graph go from 0 to 10
      set the domain of the graph to 0 to 10`,
  },
  {
    id: "mark the roots", given: GRAPH, means: { do: "mark" }, gives: (page) => isOneGraph(page) && curves(page).filter((e) => e.isMarked).length === 2,
    say: `mark the roots
      label the roots
      show the roots on the graph
      highlight the roots
      put dots on the roots
      mark where it crosses the x axis
      label the x intercepts
      point out the roots
      add the roots to the graph
      mark its zeros
      show where it crosses the x axis on the graph
      highlight where it crosses the x axis
      plot the roots on the graph
      mark the x intercepts
      circle the roots`,
  },
  {
    id: "mark the turning point", given: GRAPH, means: { do: "mark" }, gives: (page) => isOneGraph(page) && curves(page).filter((e) => e.isMarked).length === 1,
    say: `mark the turning point
      label the turning points
      show the turning point on the graph
      highlight the minimum
      put a dot on the vertex
      mark the lowest point
      label the vertex
      point out the turning point
      add the turning point to the graph
      mark the stationary points
      highlight where it turns
      mark its minimum
      plot the turning point on the graph
      show the minimum on the graph
      mark the vertex`,
  },
  {
    id: "remove a curve", given: PAIR, means: [{ do: "change-graph" }, { do: "remove" }], gives: (page) => isOnGraph("x^2")(page) && curves(page).filter((e) => e.visible).length === 1,
    say: `remove the second curve
      take off the second graph
      delete the second curve
      get rid of the second line
      remove x plus 2 from the graph
      take x plus 2 off the graph
      hide the second curve
      remove the last curve
      take away the second function
      delete x plus 2 from the graph
      drop the second curve
      get rid of x plus 2 on the graph
      hide x plus 2
      can you remove the second graph
      remove the line x plus 2`,
  },
  {
    id: "colour a curve", given: GRAPH, means: { do: "change-graph" }, gives: (page) => curves(page)[0]?.color === "red",
    say: `make it red
      colour it red
      make the curve red
      change the colour to red
      turn it red
      draw it in red
      i want it red
      red please
      color the curve red
      make the line red
      change the curve to red
      make the graph red
      can you make it red
      set the colour to red
      paint it red`,
  },
  {
    id: "make a table", given: ["x squared"], means: { do: "table" }, gives: (page) => rows(page).length > 2,
    say: `make a table
      table of values
      make a table of values for this
      show me a table
      create a table
      tabulate this
      give me a table of values
      put the values in a table
      table of x squared from 0 to 5
      make a table for x from 0 to 5
      draw a table of values
      can i have a table of values
      list the values in a table
      build a table
      generate a table of values
      value table please`,
  },
  {
    id: "extend a table", given: TABLE, means: [{ do: "change-table" }, { do: "change-figure" }], gives: (page) => page.only("table").length === 1 && rows(page).at(-1)?.[0] === "10",
    say: `make the table go up to ten
      extend the table to 10
      make the table go to 10
      continue the table up to 10
      go up to 10
      extend it to 10
      make it go up to 10
      carry on to 10
      let the table run to 10
      keep going until 10
      stretch the table to 10
      change the table to go up to 10
      table up to 10
      can the table go up to 10
      make the table end at 10`,
  },
  {
    id: "smaller intervals", given: TABLE, means: { do: "change-table" }, gives: (page) => page.only("table").length === 1 && rows(page).length > 6,
    say: `use smaller intervals
      use smaller steps
      smaller step size
      make the steps smaller
      more rows
      go up in halves
      use steps of 0.5
      add more rows
      make the table finer
      go up in smaller steps
      more values in the table
      use a smaller interval
      smaller gaps
      step of 0.5
      make the intervals smaller
      i want more points in the table`,
  },
  {
    id: "as a decimal", given: SOLVED, means: { do: "present" }, gives: "0.6666667",
    say: `show it as a decimal
      as a decimal
      give me the decimal
      convert to a decimal
      write it as a decimal
      what is that as a decimal
      in decimal form
      turn it into a decimal
      change it to a decimal
      decimal please
      make it a decimal
      express it as a decimal
      show the decimal value
      put it in decimals
      what's that in decimals
      give the answer as a decimal`,
  },
  {
    id: "2 decimal places", given: SOLVED, means: { do: "present" }, gives: (page) => lines(page).includes("0.67"),
    say: `round to 2 decimal places
      give it to 2 decimal places
      to 2 dp
      round it to 2dp
      2 decimal places
      to two decimal places
      round the answer to 2 decimal places
      show 2 decimal places
      correct to 2 decimal places
      write it to 2 d.p.
      round off to 2 decimal places
      what is it to 2 decimal places
      give the answer to two decimal places
      round this to 2 places
      round to the nearest hundredth
      express it to 2 decimal places`,
  },
  {
    id: "more decimal places", given: [...SOLVED, "round to 2 decimal places"], means: { do: "present" }, gives: (page) => /0\.66\d{2,}/.test(lines(page)),
    say: `show more decimal places
      more decimal places
      more digits
      give more digits
      be more precise
      more accurate please
      i want more decimal places
      show more digits
      make it more accurate
      give me more decimals
      a more precise answer
      more precision
      can i have more decimal places
      more accuracy
      increase the number of decimal places`,
  },
  {
    id: "as a fraction", given: ["0.75"], means: { do: "present" }, gives: "\\frac{3}{4}",
    say: `show it as a fraction
      as a fraction
      display the answer as a fraction
      convert to a fraction
      write it as a fraction
      what is that as a fraction
      in fraction form
      turn it into a fraction
      change it to a fraction
      fraction please
      make it a fraction
      express it as a fraction
      give the answer as a fraction
      what's 0.75 as a fraction
      write this as a proper fraction`,
  },
  {
    id: "as a percentage", given: ["0.75"], means: { do: "present" }, gives: "75\\%",
    say: `show it as a percentage
      as a percentage
      as a percent
      convert to a percentage
      write it as a percentage
      what is that as a percentage
      what percentage is that
      turn it into a percentage
      change it to a percentage
      percentage please
      make it a percentage
      express it as a percentage
      give the answer as a percentage
      what's 0.75 as a percentage
      put it as a percent`,
  },
  {
    id: "change the limits", given: ["integrate x squared from 0 to 3"], means: [{ do: "change-limits" }, { do: "change-figure" }, { intent: "correction" }], gives: (page) => lines(page).includes("\\frac{125}{3}") && !lines(page).includes("=9"),
    say: `change the limits to 0 and 5
      change the integration limits to zero and five
      make the upper limit 5
      set the limits to 0 and 5
      use limits 0 and 5
      make the limits 0 and 5
      change the upper limit to 5
      switch the limits to 0 and 5
      change the bounds to 0 and 5
      set the upper limit to 5
      integrate up to 5 instead
      change the limits of integration to 0 and 5
      use 5 as the upper limit
      make it go from 0 to 5
      now use 0 to 5 as the limits`,
  },
  {
    id: "change a coefficient", given: ["2x cubed plus 3x"], means: { intent: "correction" }, gives: (page) => page.page().length === 1 && lines(page).includes("5x^3+3x"),
    say: `change the 2 to 5
      change the coefficient of x cubed to 5
      make the 2 a 5
      replace 2 with 5
      swap the 2 for a 5
      replace the 2 with a 5
      change 2 to 5
      make the coefficient of x cubed 5
      set the coefficient of x cubed to 5
      it should be 5 not 2
      i meant 5 not 2
      turn the 2 into a 5
      switch the 2 to a 5
      alter the 2 to 5
      that 2 should be a 5`,
  },
  {
    id: "replace a term", given: ["x squared plus 3x"], means: { intent: "correction" }, gives: (page) => page.page().length === 1 && lines(page).includes("x^3+3x"),
    say: `replace x squared with x cubed
      change x squared to x cubed
      make x squared x cubed
      swap x squared for x cubed
      change the x squared into x cubed
      it should be x cubed not x squared
      i meant x cubed not x squared
      switch x squared to x cubed
      turn x squared into x cubed
      x squared should be x cubed
      use x cubed instead of x squared
      change the power to 3
      replace the x squared with an x cubed
      make the x squared an x cubed
      put x cubed instead of x squared`,
  },
  {
    id: "take back", given: ["x squared", "differentiate it"], means: { control: "undo" }, gives: (page) => page.page().length === 1,
    say: `undo
      undo that
      take that back
      go back
      go back a step
      undo the last step
      never mind, undo that
      reverse that
      undo it
      oops undo
      take it back
      undo please
      revert that
      step back
      undo the last thing`,
  },
];
