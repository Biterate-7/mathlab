# MathLab

An interactive mathematics notebook: text, equations, calculations, graphs, diagrams that understand their own geometry, and interactive figures (sums, areas, solids, surfaces) on one page. Mathematics can be written in plain words ("x squared plus three x equals zero", "factorise this", "change the three to five"), and so can anything else MathLab does, in everyday words ("how steep is it at x equals 2", "find its roots and mark its turning point", "zoom in around the intersection", "reflect this shape in the y-axis"). A graph is a block of the page like any other, with curves, sliders, data, geometry, calculus and 3D in it. Notebooks have a version history and export to PDF. They are stored in the browser only, and the words and the mathematics are worked out there. The server only delivers the app.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:3000. npm may warn that `@cortex-js/compute-engine` asks for a newer Node. That warning is harmless here, because the package runs in the browser.

MathLab only listens to this computer. To open it from other devices, start it with `npx next start -H 0.0.0.0`.

## Check it

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Type-checks everything |
| `npm run lint` | Lints, allowing no warnings |
| `npm test` | Unit tests for storage, mathematics, words, figures, diagrams, graphs, versions and PDF export |
| `npm run build`, then `npm run test:e2e` | Browser tests against the production build |

The browser tests need Chromium once: `npx playwright install chromium`.

## Writing symbols

In any equation, type a symbol's name and go on: `iint` becomes ∬, `alpha` α, `forall` ∀, `sqrt` √. LaTeX commands such as `\iint` work too. Suggestions come up
while you type: Tab takes the first, the arrows choose, Escape sends them away. Ctrl+Z or Backspace straight after gives the letters back. Ctrl+. opens
all the symbols, which can be searched by name, meaning, sign, category or LaTeX command. In the box for words, names of symbols work where the line is
mathematics, and in text blocks `\alpha` and a space does.

## Where things are

| Path | Contents |
| --- | --- |
| `src/lib/notebook` | The data model, and `workspace-api.ts`, the way in for code that reads or changes notebooks by ID |
| `src/lib/persistence` | IndexedDB storage, migrations, autosave and crash recovery |
| `src/lib/store` | Application state |
| `src/lib/theme` | Light, dark and system: the choice, the script that applies it before the first paint, and what drawings' colours are on screen |
| `src/lib/notation` | Every mathematical symbol and structure: how it is typed, found, typeset, and what MathLab can do with it. See its `README.md` |
| `src/lib/math` | Parsing, algebra and exact answers, in a worker |
| `src/lib/visualisation` | Figures: what each works out, how it is drawn as a list of shapes, and playing it through time |
| `src/lib/space` | 3D: meshes, the camera, the three.js view, and a flat drawing for when WebGL is missing |
| `src/lib/versions` | Commits, comparing two versions, and restoring |
| `src/lib/document` | PDF export: composing, typesetting, page breaks and writing the file. Loaded only when needed |
| `src/lib/diagram` | Diagrams: the shapes and how they depend on each other, the tools, measurements, and carrying out changes. See its `README.md` |
| `src/lib/grapher` | The graphing engine: parser, evaluation, sampling, drawing, and what a graph block holds. Every graph is drawn by it. See its `README.md` |
| `src/lib/graph` | What working on a graph by hand needs: which part of the plane is shown, where a curve can be taken hold of, and filling the window |
| `src/lib/words` | From words to mathematics: understanding, references, planning, what is waiting to be accepted, and the changes to the page |
| `src/components` | The interface |

Words pass through `understanding/` (what is being asked, however it is put, as a checked list of operations), `context.ts` (which entry "this" or "equation one" is), `plan.ts` (what would be written, worked out by the maths engine) and `session.ts` (write it, ask, or wait). `src/lib/words/understanding/README.md` says how that works and how to teach it more. Mathematics in words is read by `grammar.ts`, and exact commands by `interpret.ts`. What is offered while typing is in `complete.ts`. Instructions for a diagram are read by `diagram-words.ts` and carried out by `plan-diagrams.ts`.

To add a kind of block, define its content in `model.ts` and `block-definitions.ts`, then its component in `src/components/blocks/registry`.

To add a kind of figure, define its settings in `figures.ts` and `figure-definitions.ts`, work it out in `lib/math`, and draw it in `figure-scenes.ts`. The page, version history and PDF all draw from there.

To change a stored format, raise `RECORD_VERSION` and add a step to `MIGRATIONS` in `records.ts`.

## Colours

Every colour in the interface is a variable in `src/app/globals.css`, which also holds the dark theme. Use `bg-canvas`, `text-muted` and so on, never a colour itself. What floats over the page is given the class `elevated`, which makes it and everything in it lighter in the dark.

A graph has the page's colours unless it is given its own, which its block then takes on through `data-theme`. It is painted on a canvas, where variables can't be used, so the painter is told which theme it is (`session.theme`).

Drawings take their colours from `PALETTE` in `src/lib/visualisation/scene.ts`, which are the ones for white paper, and pass through `onScreen` on their way to the screen. To add one, give it a `--draw-…` value in the dark theme too. A PDF is always set on white, and its preview shows it that way.

## Fonts

Mathematics on the page is set in KaTeX's fonts, which come with MathLive. The few signs they lack are in `src/app/fonts`, taken from STIX Two Math.

PDFs are set in STIX Two Text, under the SIL Open Font Licence 1.1. The licence is beside the fonts in `public/fonts/stix-two-text`.
