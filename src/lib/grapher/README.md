# The graphing engine

Every graph in MathLab is drawn by this engine: graph blocks, the integral figure, the curves on a diagram, and the still pictures in version history
and PDFs. There is no other.

A graph is a list of lines, some settings and a view (`project/model.ts`). A line is an expression, a table, a note, a folder, an image, a
study of a curve (a tangent, an area, a solid) or a statistical test. Everything else is worked out from the lines and never stored.

It has its own parser and evaluator, apart from `lib/math`, because a slider needs an answer sixty times a second. `lib/math` is only asked for
antiderivatives, which it finds in its worker.

## How it fits together

`language` and `analysis` stand alone. `engine` uses those two, and `sampling` uses `engine`. None of the four knows about documents or the page, so
they also run in the worker. `project`, `runtime` and `render` work together on top of them.

| Folder | What it does |
| --- | --- |
| `language` | From LaTeX to a tree and back. `tokens.ts` splits, `parse.ts` builds, `latex.ts` writes. `plain.ts` reads ordinary text such as `sqrt(x)/2` when it is pasted. `names.ts` lists every function |
| `analysis` | Statistics: distributions, tests and intervals, least squares, summaries |
| `engine` | What a tree means. `outline.ts` decides what kind of line it is (a value, a function, a curve, a region). `compile.ts` turns a tree into closures. `symbolic.ts` differentiates and simplifies. `study.ts` holds tangents, areas and the rest. `engine.ts` keeps all lines up to date |
| `sampling` | From a function to a drawing: `curve.ts` for curves, `contour.ts` for equations and regions, `space.ts` for surfaces, `features.ts` for zeros, turning points, holes, asymptotes and crossings |
| `project` | The document: undo, saving, sharing, tables, geometry tools, making a graph from a diagram, and reading links to graphs |
| `runtime` | One open graph. `session.ts` joins the document, the engine and what is drawn. `clock.ts` plays sliders. `sampler.ts` runs the sampling in a worker |
| `render` | Drawing on a canvas or into SVG through one interface (`pen.ts`), and 3D with three.js |

The interface is in `components/grapher`.

## A graph on a page

What a graph block holds is the graph itself, as plain data (`Graph` in `project/model.ts`), so it is saved, copied, versioned and synchronised
between tabs by the notebook like the content of any other block.

- `components/grapher/use-open-graph.ts` opens a block's graph for as long as the block is on the page: a `GraphStore` for it, a `Session` that draws it, and a link that carries
  changes both ways (`project/link.ts`). Each block has its own, so one graph never disturbs another.
- A change made in the graph reaches the notebook once it is settled. A slider that is being dragged, or a view that is moving, stays in the session.
  The page isn't rendered again for either.
- A change made elsewhere, such as by a request in words, another tab or the page's own undo, is taken into the store, as one step to undo there.
- Curves are sampled in one worker, shared by all the graphs on the page.
- Requests in words change the block's content only (`lib/words`). They never touch the session or the drawing. What they need to know about a
  graph, such as whether a line can be drawn, is asked of this engine through `project/outside.ts`.

Graphs from when they had a section of their own are moved into a notebook called Graphs, one to a page, the first time MathLab is opened
(`lib/persistence/graphs.ts`). Graph blocks from before that are brought up to date like any other record (`MIGRATIONS` in `records.ts`).

## What happens when a slider moves

1. `Session.slide` keeps the value to itself, without touching the document, so there is nothing to save or undo yet.
2. The engine works out again only the lines that depend on that letter.
3. The worker is asked for the curves that changed. While it is busy only the newest request is kept, so quick changes never queue up.
4. The canvas is redrawn. React only renders the rows whose own line changed.
5. When the slider is let go the value goes into the document, as one step to undo.

## Rules to keep

- **Say undefined, never guess.** A numerical method gives `NaN` where it has no answer: 1/0, a series that doesn't settle, a limit whose sides differ.
- **Never join across a break.** `curve.ts` finds jumps and poles by halving, and ends the line on each side of them.
- **Stop what takes too long.** Loops call `tick()` from `guard.ts`, with the length of a list where they go through one. A line has 0.4 s on the page and
  2.5 s in the worker, and then says so. All lines together have 2.5 s on the page. A function that may take long for one member of a list, one shape or one
  matrix reports from the inside too.
- **Draw only what there is room for.** Points and shapes are drawn on the page, so `runtime/effort.ts` gives each graph an allowance for them.
- **Trust nothing in a graph.** A link or a file may come from anyone. `tests/unit/grapher/hostile.test.ts` holds what one must not be able to do: freeze the
  page, fetch something from another site, or leave a formula in a spreadsheet. Pictures are only ever kept as data.
- **Ask `lib/math/times-sign.ts` whether an x is a times sign.** `tokens.ts` does, so that `5 x 4` is the same here as in a calculation.
- **No `eval`.** Expressions become closures, so nothing in a shared graph can run as code.
- **Colours come from `colors.ts`.** A graph has the app's unless it was given its own: ask `session.theme`, or `useGraphTheme()`, for which those are now. The order of the curves' colours was checked for colour blindness on both backgrounds.

## To add a function

Add its name, what it takes and what it does to `FUNCTIONS` in `language/names.ts`, and how it works to `BUILTINS` in `engine/builtins.ts`. It then
appears in the suggestions and the keypad. If it has a derivative, add the rule to `engine/symbolic.ts`; otherwise it is found numerically.

## To add a study

Add its fields to `STUDIES` in `project/studies.ts`, its name to `STUDY_KINDS` in `project/model.ts`, and its drawing and figures to `engine/study.ts`.
