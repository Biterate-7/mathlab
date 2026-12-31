# Editing tools

Change the mathematics a graph shows on the graph itself, with a mouse, a pen or a finger, and draw new curves and solids.
The button with the pencil and ruler beside a graph opens them.

- `index.ts` holds which graph's tools are open, what it is being used for, and what each graph offers.
- `handles.ts` says what can be taken hold of.
- `components/editing/plane-editing.tsx` offers a flat graph, `space-editing.tsx` a figure in space. `use-grips.ts` brings the pointer to both.

## What the pointer does

The bar at the top of the graph chooses one of these. Only what the graph has something for is offered: Grab and Rotate need
an object in space.

| | What it does | What is saved |
| --- | --- | --- |
| Navigate | Moves, turns and zooms the view | Nothing |
| Grab | Moves the object itself, in all three directions | Where it lies: the centre of a solid, or a placement beside the equation of anything else |
| Rotate | Turns the object itself, any way round | The same |
| Deform | Takes hold of a point, a limit, a size, or a whole curve | The equation or the settings of the figure, once let go |
| Draw | Draws a curve and puts it on the graph as an equation | A new expression, as soon as the pointer is lifted. In space, once accepted |
| Create 3D | Draws outlines and makes a solid or a surface of them | A new figure below, once chosen |

The mathematics is always what is drawn. A handle never moves pixels: it makes a new formula, and the graph draws that formula.

```
a spot on screen → handles / pad → shape/ (what a formula is, as something to hold)
                                 → sketch/ (what a drawing is, as formulas with their errors)
                                 → form/ (solids and surfaces made from paths)
                 → a formula → drawn from numbers at once → saved as LaTeX when let go → worked out by the engine
```

- `../shape/` reads a formula as a line, parabola, sine wave, circle, spline and so on, and gives back a formula for every
  movement of its points. What it can't name it moves and stretches as a whole.
- `../sketch/` works out in the worker what a drawing was meant to be (see below).
- `../visualisation/*-handles.ts` are the handles of each figure. `change.ts` holds what a figure has become until it is let go.
- `../space/placing.ts` moves and turns objects as a whole. `placement.ts` has the quaternions.
- `../store/undo.ts` keeps each such change as one step, for the Undo and Redo beside the bar.

While something is moved its values are worked out by quick numerical integration and marked ≈. The engine replaces them once it is let go.

## From a drawing to a formula

```
steady → even spacing → fewer points → corners → every curve it might be → how far off each is → the simplest that is close enough
```

- Straight lines, parabolas and other functions, arcs, circles, ellipses at any angle, triangles, rectangles, squares and
  closed curves are all tried. Each is judged by how far the drawing strays from it, next to how much a hand strays, and by how
  many numbers it takes. If none is close enough the drawing stays a smooth spline. Nothing is made to be a shape it isn't.
- **Smart** takes the shape that was meant. **Smooth** keeps the curve as drawn, without the tremble. **Precise** also puts it on
  round numbers. The three are beside the bar while drawing.
- On a flat graph the curve is put there 0.4 s after the pointer is lifted. The small panel can read it another way, or give back
  the original line, which can then be kept as it is. Undo takes it all away.

## Holding an object

- The place that was taken hold of stays under the pointer, and the wheel brings it nearer or further away. So nothing jumps
  when it is taken hold of, or taken hold of again.
- Turning rolls the object about its own middle in the direction the pointer goes. It is kept as a quaternion and never as
  angles, so there is no direction in which it gets stuck.
- Meanwhile only the transform of the finished picture changes. It becomes part of the figure once it is let go.

## What works on which graph

| Graph | Drawn by | Taken hold of | Made there | Equation | Limits |
| --- | --- | --- | --- | --- | --- |
| Solid of revolution | three.js | The slice, both limits, the angle, points of the curve, its height | From a curve y = f(x) drawn on a graph | Curve, limits, volume and slice, live | One curve only. About the y-axis the region stays on one side |
| Graph: y = f(x), x = f(y) | `lib/grapher` | Vertex and width, points of a line or polynomial, crest, period and midline, asymptotes, ends, or the whole curve | Curves by drawing | The expression itself | Letters with sliders become numbers when dragged. Undo brings them back |
| Graph: in pieces, freeform | `lib/grapher` | Ends, boundaries and corners, or the points of a spline | By drawing | The expression itself, one row for each piece | A freeform curve is a cubic spline, and says so |
| Graph: circles, ellipses, points | `lib/grapher` | Centre, radius, width and height | By drawing | The expression itself | |
| Graph: paths in t | `lib/grapher` | Points of closed curves and of polynomials, size of others | By drawing | The expression itself | |
| Graph: other equations in x and y | `lib/grapher` | Moved as a whole | | The expression itself | No points of their own |
| Surface z = f(x, y) | three.js | Moved, raised, stretched, pulled at any point, its range, corners of a plane, a slice across x, y or z | | The function, live | Pulling adds a bell-shaped term, eight at most. Slices are found on the drawn mesh |
| Solids: cube, cuboid, sphere, cylinder, cone, plane | three.js | Centre, sizes, tilt, the cut across it | Cylinder, sphere, cone and cuboid from an outline | Equation, volume and surface, live | |
| Drawn shape: curve, tube, raised, turned, blended | three.js | Points of its paths, height, radius, angle, the whole | Yes, from flat drawings and from ones in the air | r(t) or r(t, s), live | Volumes and lengths are numerical |
| Integral | `lib/grapher` | Both limits, the points and the height of the curve | | Function, limits and value, live | |
| Sum | SVG | Nothing | | | Its terms are whole numbers, which its own controls step through |

Every figure in space also takes lines drawn in the air, and outlines. They become figures of their own below it.

Things it doesn't do, and why:

- **An object that was moved keeps its equation**, in its own axes, and the figure says how it was moved and turned. Only the
  solids with a centre and a tilt of their own have those in their equation. Writing a turn into z = f(x, y) would mostly not give a function.
- An object goes no further than 1000 from the origin, and can be brought between 0.12 and 12 times as far away as the view is.
- It gives no volume to a shape that doesn't enclose one: an open outline, one that crosses itself, a profile on both sides
  of its axis, or a tube that bends more tightly than it is thick. It says so instead.
- A closed outline can't be blended with an open one.
- It shows where a plane cuts a surface, not where two surfaces of any kind meet. On flat graphs all crossings are found.
- A line in the air is drawn on the plane through the middle of the scene that faces the viewer.

## On screen

- `../graph/stage.ts` gives the graph the whole window while its tools are open. “Show in page” puts it back, for editing its
  expressions, with the tools still open. The full screen is only ever entered by its button, and Escape leaves it without closing them.
- `components/graph/graph-stage.tsx` does so by changing the box around the graph. The graph itself is never built again.

## Tests

- `tests/unit/{sketch,shape,form,placing,space-handles}.test.ts` check that what is saved is the curve, surface or solid that is drawn.
- `tests/unit/editing.test.ts` is about when the tools open, change and close.
- `tests/e2e/editing.spec.ts` goes through every mode with the mouse.
