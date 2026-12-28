# Hand Tracking

Moves graphs and figures with hands seen by the camera, changes the mathematics they show, and draws new curves and
solids. Everything it does goes through the same functions as the mouse, so all of it can be done without a camera too.

## How it works

```
camera.ts → recognizer.ts ⇄ recognizer.worker.ts → tracker.ts → features.ts → poses.ts → engine.ts → lead.ts, glide.ts → targets.ts
one stream   the newest      MediaPipe, off the     which hand   numbers       a shape    one mode     where the hand is     the graph's own
             picture         main thread            is which,                             at a time    by now, spread        pan, zoom, orbit
                                                    steadied                                           over frames
```

Finding hands and drawing go at their own speeds. A picture that arrives while another is being read waits, and only the
newest one waits. Between pictures every frame of the screen moves the cursor, the view or the object on towards where the
hand is. None of that goes through React.

- `session.ts` owns all of it: starting, stopping, errors, settings and what the interface shows.
- `engine.ts` is the state machine. It has one mode at a time, so two gestures can't act together.
- `targets.ts` is the only link to graphs. A graph offers `pan`, `zoom`, `reset` and, if it has them, `rotate`,
  `point` and `select`. `components/hands/plane-hands.tsx` does so for flat graphs, `space-hands.tsx` for figures in space.
- `introduction.ts` is the first-time walk through the gestures. It also measures the hand.
- `../graph/pick.ts` finds what a hand points at: a plotted point, a crossing, or a curve.
- `handles.ts` says what can be taken hold of. `presses.ts` lets a hand press the buttons over the graph.

## What hands are for

The bar at the top of the graph chooses one of these. A gesture means one thing in each, so a hand that turns a figure can't
also draw on it. Only what the graph has something for is offered: Grab and Rotate need an object in space.

| | What it does | What is saved |
| --- | --- | --- |
| Navigate | Moves, turns and zooms the view | Nothing |
| Grab | Moves the object itself, in all three directions | Where it lies: the centre of a solid, or a placement beside the equation of anything else |
| Rotate | Turns the object itself, any way round | The same |
| Deform | Takes hold of a point, a limit, a size, or a whole curve | The equation or the settings of the figure, once let go |
| Draw | Draws a curve and puts it on the graph as an equation | A new expression, as soon as the finger is lifted. In space, once accepted |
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
- `../visualisation/*-handles.ts` are the handles of each figure. `change.ts` holds what a figure has become until the hand lets go.
- `../space/placing.ts` moves and turns objects as a whole. `placement.ts` has the quaternions. `../visualisation/stretch.ts`
  writes a larger or longer object into its formulas: f(x) becomes k·f(x/k).
- `../store/undo.ts` keeps each change by hand as one step, for the Undo and Redo beside the bar.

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
- On a flat graph the curve is put there 0.4 s after the finger is lifted. The small panel can read it another way, or give back
  the original line, which can then be kept as it is. Undo takes it all away.

## Holding an object

- The place that was pinched stays under the hand, at the depth the hand has brought it to. So nothing jumps when it is taken
  hold of, or taken hold of again.
- Turning rolls the object about its own middle in the direction the hand goes, and the wrist turns it like a dial. It is kept
  as a quaternion and never as angles, so there is no direction in which it gets stuck.
- Both hands hold it between them: it grows as they part, turns as they turn, and goes where they go. In Deform it stretches only
  along the axis that the hands lie on, or as a whole if they are between two. Lifting one hand ends the hold. The other
  has to pinch again, so one hand never takes over by accident.
- Meanwhile only the transform of the finished picture changes. It becomes part of the figure once it is let go.
- With a mouse, dragging does what a hand does, and the wheel brings an object that is held nearer or further away.

## What works on which graph

| Graph | Drawn by | Taken hold of | Made there | Equation | Limits |
| --- | --- | --- | --- | --- | --- |
| Solid of revolution | three.js | The slice, both limits, the angle, points of the curve, its height, both hands to stretch it | From a curve y = f(x) drawn on a graph | Curve, limits, volume and slice, live | One curve only. About the y-axis the region stays on one side |
| Graph: y = f(x), x = f(y) | JSXGraph | Vertex and width, points of a line or polynomial, crest, period and midline, asymptotes, ends, or the whole curve | Curves by drawing | The expression itself | Letters with sliders become numbers when dragged. Undo brings them back |
| Graph: in pieces, freeform | JSXGraph | Ends, boundaries and corners, or the points of a spline | By drawing | The expression itself, one row for each piece | A freeform curve is a cubic spline, and says so |
| Graph: circles, ellipses, points | JSXGraph | Centre, radius, width and height | By drawing | The expression itself | |
| Graph: paths in t | JSXGraph | Points of closed curves and of polynomials, size of others | By drawing | The expression itself | |
| Graph: other equations in x and y | JSXGraph | Moved as a whole | | The expression itself | No points of their own |
| Surface z = f(x, y) | three.js | Moved, raised, stretched, pulled at any point, its range, corners of a plane, a slice across x, y or z | | The function, live | Pulling adds a bell-shaped term, eight at most. Slices are found on the drawn mesh |
| Solids: cube, cuboid, sphere, cylinder, cone, plane | three.js | Centre, sizes, tilt, the cut across it | Cylinder, sphere, cone and cuboid from an outline | Equation, volume and surface, live | |
| Drawn shape: curve, tube, raised, turned, blended | three.js | Points of its paths, height, radius, angle, the whole | Yes, from flat drawings and from ones in the air | r(t) or r(t, s), live | Volumes and lengths are numerical |
| Integral | JSXGraph | Both limits, the points and the height of the curve | | Function, limits and value, live | |
| Sum | SVG | Nothing | | | Its terms are whole numbers, which its own controls step through |

Every figure in space also takes lines drawn in the air, and outlines. They become figures of their own below it.

Things it doesn't do, and why:

- **An object that was moved keeps its equation**, in its own axes, and the figure says how it was moved and turned. Only the
  solids with a centre and a tilt of their own have those in their equation. Writing a turn into z = f(x, y) would mostly not give a function.
- Both hands turn an object only like a dial facing the camera. How much further away one hand is than the other can't be told well enough for more.
- An object goes no further than 1000 from the origin, and can be brought between 0.12 and 12 times as far away as the view is.
- Stretching a curve or surface goes from the origin, which keeps its equation short.
- It gives no volume to a shape that doesn't enclose one: an open outline, one that crosses itself, a profile on both sides
  of its axis, or a tube that bends more tightly than it is thick. It says so instead.
- A closed outline can't be blended with an open one.
- It shows where a plane cuts a surface, not where two surfaces of any kind meet. On flat graphs all crossings are found.
- How deep a line in the air is comes from how large the hand looks, which is the least certain thing the camera sees. A mouse draws on the plane that faces it.

## On screen

- `components/hands/hand-hud.tsx` is a small display in the upper right corner. It shows whether tracking is on, and opens to
  the camera, what tracking sees, the gestures and the settings. It opens itself for the introduction and for problems, and
  folds itself away once tracking is going.
- `../graph/stage.ts` gives the graph in hand the whole window. “Show in page” puts it back, for editing its expressions, with
  tracking still on. The full screen is only ever entered by its button, and Escape leaves it without touching tracking.
- `components/graph/graph-stage.tsx` does so by changing the box around the graph. The graph itself is never built again.

## Gestures

In Navigate:

| Shape | Flat graph | Figure in space |
| --- | --- | --- |
| Index finger | Cursor and coordinates | Cursor |
| Index and middle finger, held still | Selects a point or crossing | Cursor (figures have nothing to select) |
| Pinch and move | Moves the graph | Slides the figure |
| Pinch with both hands | Zooms about the selected point, or the middle | Zooms |
| Index finger and thumb out | Same as pointing | Turns the figure |
| Open palm, held still | Resets the view, after a ring fills | The same |
| Fist | Pauses until the hand is opened | The same |

When several are offered the order is: zoom, turn, move, select, point.

In Grab and Rotate:

| Shape | Grab | Rotate |
| --- | --- | --- |
| Index finger, or an open hand | Cursor, blue over the object | Cursor |
| Pinch and move | Moves the object. Beside it, turns the view | Turns the object |
| Pinch with both hands | Carries, turns and resizes it | The same |
| Index finger and thumb out | Turns the view | Turns the view |
| Fist | Pauses | Pauses |

In the others:

| Shape | Deform | Draw and Create 3D |
| --- | --- | --- |
| Index finger | Cursor. What it is over is named | Draws. Past the edge of the graph it lifts the pen, and says so |
| Index and middle finger | Cursor | Moves without drawing |
| Pinch and move | Moves what the cursor is on. Where there is nothing, moves a flat graph or turns a figure in space | The same for the view, or presses the button it is on |
| Pinch with both hands | Stretches an object along the hands. Makes a flat curve larger or smaller | Zooms |
| Index finger and thumb out | Turns a figure in space | Draws |
| Open palm, held still | Cursor | Clears the drawing, or discards what was made of it |
| Fist, held | Pauses | Finishes the drawing. In space and in Create 3D, once opened and made again, keeps it |

## Privacy

- The camera is asked for only when someone presses “Turn on camera”.
- It is turned off by Pause, Turn off tracking, the hand button, leaving the page, hiding the tab, or deleting the graph. Showing the tab again doesn't turn it back on.
- Pictures go from the camera to a worker on the same computer and are then discarded. Only the settings are stored, under `mathlab:hand-tracking`.
- **The MediaPipe library tries to report usage** to `odml.pa.googleapis.com`. `local-only.ts` makes the worker refuse any request
  that isn't to MathLab itself. Tests check both the rule and that no request leaves the page. Keep it when upgrading.

## The model

`public/hand-tracking/` holds unmodified copies, about 23 MB, so that nothing comes from another site. They load only once the camera is turned on.

| File | From |
| --- | --- |
| `vision_bundle.mjs`, `vision_wasm_module_internal.*` | npm `@mediapipe/tasks-vision@1.5.0`, Apache-2.0. Package integrity `sha512-xO/MMBsBGxJAdFMWOh4B95tPC4sP1p7qIYL3M3Is69r/h7/Vc0dfYAj4+MQRXQDG8TwwPzflgldiH/2FGrX6EQ==` |
| `hand_landmarker.task` | `storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/`, SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` |

The worker imports the engine itself and hands it over as `ModuleFactory`. The library's own loader fails in the
production build, where the worker isn't a module. The single-threaded engine is used, so no special headers are needed.

## Numbers worth knowing

They come from what the real model reports for drawn hands (`tests/hands/recorded.json`), not from people. Expect to adjust them after trying real hands.

- **Pinch**, in palm lengths: starts at 0.32, or 0.40 for the second of two hands. Touching fingertips read as 0.09 to 0.46 and those
  of a hand at rest as 0.33 to 0.65, so the two overlap when a hand leans or shades its own fingers. The limits prefer missing a pinch to grabbing by accident.
  It ends once the tips are 0.18 further apart than they were at their closest. With less, the model's own unsteadiness ended two-handed zooms. The introduction and the “Pinch distance” setting adapt it.
- **Speed**: under 13 pictures a second the display says movement may lag. Under 5, for about five seconds, tracking stops and says why. The graphics card is tried first, then the processor.
- **Losing a hand**: a gesture ends 250 ms after its hand was last seen. A late picture isn't counted as a missing hand:
  the graph stands still meanwhile, and the gesture goes on from wherever the hand is by then, without a jump.

## How quickly it follows

Measured with `tests/perf/hands-profile.mts` in Chromium at 1280 × 800, on one computer, with the version before (commit de25177
and the changes on top of it at the time) and this one. The hand is drawn and swings from side to side. The lag is from the picture it is drawn in to the cursor on screen.
Numbers wander by about a tenth from run to run, and by far more without a graphics card.

| | Graphics card, before | now | None, before | now |
| --- | --- | --- | --- | --- |
| Lag, pointing on a flat graph | 82 ms | 66 ms | 152 ms | 110 ms |
| Lag, moving a flat graph | 86 ms | 60 ms | 152 ms | 122 ms |
| Lag, turning a figure in space | 86 ms | 58 ms | 302 to 346 ms | 158 to 288 ms |
| Lag, grabbing and rotating an object | not there | 68 and 74 ms | not there | 172 to 212 ms |
| Pictures read a second, flat graph | 29 | 29 | 12 | 17 to 21 |
| Work per frame, dragging a vertex | 8.8 ms | 6.1 ms | 9.8 ms | 8.3 ms |
| Work per frame, dragging the slice | 9.5 ms | 4.5 ms | 18.8 ms | 7.6 ms |
| Work per frame, dragging a limit | 9.3 ms | 6.3 ms | 15.2 ms | 8.9 ms |

With a graphics card it runs at 60 frames a second throughout, and 95 of 100 frames take no longer than 17 ms. Without one the flat graph
does too, but in space 5 of 100 frames take 33 to 50 ms, which is a little less even than before (33 ms): more pictures of hands are read, and the
processor has both to do.

Where the time went, before:

1. A picture that arrived while another was being read was thrown away, so the next one read was up to 33 ms old for nothing.
2. The filter judged speed by a value it had smoothed itself, so it noticed late that a hand had begun to move. Three more kinds of smoothing followed it.
3. The cursor moved only when a picture had been read, and not in between.
4. Every step of a change to a figure in space made its whole scene again: lines, labels, light and shade.
5. Shapes had to be held for a number of pictures, so a slow computer was slower again to respond.

Copying the picture (0.3 ms) and turning the camera were never the problem.

A minute of turning a surface by hand, with the hand lost twenty times, ended as it began: 60 frames a second, and the same
number of elements and listeners on the page. Memory went from 26.6 to 27.9 MB.

### Which filter

Compared on made-up movements at 28 pictures a second with 3 pixels of noise. Lag is in milliseconds.

| | Tremble at rest | Lag, slow | fast | circle |
| --- | --- | --- | --- | --- |
| One Euro, as it was | 0.89 px | 53 | 17 | 30 |
| **One Euro, judging speed by the raw places** | 0.84 px | 37 | 5 | 12.5 |
| Exponential, 50 ms | 1.97 px | | | |
| Kalman, constant speed | 2.9 to 3.9 px | | | |

Double exponential smoothing overshot by 8 to 11 pixels at a sudden stop. The one chosen is loosened or tightened further by what the hand is doing
and by how sure the model is of it. `lead.ts` then makes up for the age of the picture, by at most 40 ms and only while
a hand keeps its direction. It can run 9 pixels past a hard stop before it comes back.

## Tests

- `tests/unit/hands-*.test.ts` act gestures out with made-up landmarks, against the graphs' real view and camera functions.
- `tests/unit/{sketch,shape,form,placing,space-hands}.test.ts` check that what is saved is the curve, surface or solid that is drawn.
- `tests/e2e/hand-modes.spec.ts` goes through every mode with the mouse.
- `tests/e2e/hands.spec.ts` draws hands into a stand-in camera and lets the real model find them. It needs most of a computer, so it
  runs after all other browser tests. By itself: `npx playwright test --project=hands --no-deps`, after `npm run build`.

- `tests/perf/hands-profile.mts` measures the whole way from the picture to the screen. It isn't part of the tests, since its numbers depend on the computer.

## Trying it with a real camera

The automated tests use drawn hands. These need a person:

1. Good light, dim light, and light from one side. Different skin tones, sleeves, rings and nail lengths.
2. A plain background and a busy one, with someone else in view.
3. Each gesture with either hand, at 40 cm and at 100 cm. Note any that need repeating.
4. Rest both hands in view and talk with them for a minute. Nothing should move.
5. Pinch, then leave the picture. The graph should stop at once, and stay put when the hand comes back.
6. Draw a line, a circle, a rectangle and a scribble quickly, then slowly. Note any that become the wrong shape.
7. Grab, turn and resize an object, let go, and take hold of it again. It should never jump. Try bringing it nearer: that is the least certain movement.
8. A laptop without a graphics card, on battery. Check the graph stays smooth, and whether the lag message shows.
9. Refuse the camera, then allow it in the browser's settings and try again. Unplug a USB camera while tracking.
10. Watch the camera's own light: it should go out with every way of stopping listed above.
11. Chrome, Edge, Firefox and Safari. Only Chromium is tested automatically.
