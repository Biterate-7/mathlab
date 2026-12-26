# Hand Tracking

Moves graphs and figures with hands seen by the camera. It changes only the view, through the same
functions the mouse uses. It never touches an expression.

## How it works

```
camera.ts → recognizer.ts ⇄ recognizer.worker.ts → tracker.ts → features.ts → poses.ts → engine.ts → glide.ts → targets.ts
one stream   one picture     MediaPipe, off the     which hand   numbers       a shape    one mode     spread     the graph's own
             at a time       main thread            is which                              at a time    over       pan, zoom, orbit
                                                                                                       frames
```

- `session.ts` owns all of it: starting, stopping, errors, settings and what the interface shows.
- `engine.ts` is the state machine. It has one mode at a time, so two gestures can't act together.
- `targets.ts` is the only link to graphs. A graph offers `pan`, `zoom`, `reset` and, if it has them, `rotate`,
  `point` and `select`. `components/hands/plane-hands.tsx` does so for flat graphs, `space-hands.tsx` for figures in space.
- `introduction.ts` is the first-time walk through the gestures. It also measures the hand.
- `../graph/pick.ts` finds what a hand points at: a plotted point, a crossing, or a curve.

## On screen

- `components/hands/hand-hud.tsx` is a small display in the upper right corner. It shows whether tracking is on, and opens to
  the camera, what tracking sees, the gestures and the settings. It opens itself for the introduction and for problems, and
  folds itself away once tracking is going.
- `../graph/stage.ts` gives the graph in hand the whole window. “Show in page” puts it back, for editing its expressions, with
  tracking still on. The full screen is only ever entered by its button, and Escape leaves it without touching tracking.
- `components/graph/graph-stage.tsx` does so by changing the box around the graph. The graph itself is never built again.

## Gestures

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
  of a hand at rest as 0.33 to 0.65, so the two overlap when a hand leans or shades its own fingers. The limits prefer missing a pinch to grabbing by accident. The introduction and the “Pinch distance” setting adapt it.
- **Speed**: under 13 pictures a second the display says movement may lag. Under 5, for about five seconds, tracking stops and says why. The graphics card is tried first, then the processor.
- **Losing a hand**: a gesture ends 250 ms after its hand was last seen. A late picture isn't counted as a missing hand:
  the graph stands still meanwhile, and the gesture goes on from wherever the hand is by then, without a jump.

## Tests

- `tests/unit/hands-*.test.ts` act gestures out with made-up landmarks, against the graphs' real view and camera functions.
- `tests/e2e/hands.spec.ts` draws hands into a stand-in camera and lets the real model find them. It needs most of a computer, so it
  runs after all other browser tests. By itself: `npx playwright test --project=hands --no-deps`, after `npm run build`.

## Trying it with a real camera

The automated tests use drawn hands. These need a person:

1. Good light, dim light, and light from one side. Different skin tones, sleeves, rings and nail lengths.
2. A plain background and a busy one, with someone else in view.
3. Each gesture with either hand, at 40 cm and at 100 cm. Note any that need repeating.
4. Rest both hands in view and talk with them for a minute. Nothing should move.
5. Pinch, then leave the picture. The graph should stop at once, and stay put when the hand comes back.
6. A laptop without a graphics card, on battery. Check the graph stays smooth, and whether the lag message shows.
7. Refuse the camera, then allow it in the browser's settings and try again. Unplug a USB camera while tracking.
8. Watch the camera's own light: it should go out with every way of stopping listed above.
9. Chrome, Edge, Firefox and Safari. Only Chromium is tested automatically.
