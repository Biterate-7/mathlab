# MathLab

An interactive mathematics notebook: text, equations, calculations, graphs and interactive figures (sums, areas, solids, surfaces) on one page. Mathematics can be written in plain words ("x squared plus three x equals zero", "factorise this", "change the three to five"), and so can tables, worked steps, comparisons and figures ("make a table of this", "create a sphere with radius 4", "make it 100 rectangles"). Notebooks have a version history and export to PDF. Notebooks are stored in the browser only, and the words and the mathematics are worked out there. The server only delivers the app.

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
| `npm test` | Unit tests for storage, mathematics, words, figures, versions and PDF export |
| `npm run build`, then `npm run test:e2e` | Browser tests against the production build |

The browser tests need Chromium once: `npx playwright install chromium`.

## Where things are

| Path | Contents |
| --- | --- |
| `src/lib/notebook` | The data model, and `workspace-api.ts`, the way in for code that reads or changes notebooks by ID |
| `src/lib/persistence` | IndexedDB storage, migrations, autosave and crash recovery |
| `src/lib/store` | Application state |
| `src/lib/math` | Parsing, evaluation (in a worker) and compiling expressions for graphs |
| `src/lib/visualisation` | Figures: what each works out, how it is drawn as a list of shapes, and playing it through time |
| `src/lib/space` | 3D: meshes, the camera, the three.js view, and a flat drawing for when WebGL is missing |
| `src/lib/versions` | Commits, comparing two versions, and restoring |
| `src/lib/document` | PDF export: composing, typesetting, page breaks and writing the file. Loaded only when needed |
| `src/lib/graph` | The graph view, behind an interface that hides JSXGraph |
| `src/lib/words` | From words to mathematics: grammar, intent, references, corrections, what is waiting to be accepted, and the changes to the page |
| `src/components` | The interface |

Words pass through `interpret.ts` (what kind of thing was meant, and every way to read it), `context.ts` (which entry "this" or "equation one" is), `plan.ts` (what would be written, checked by the maths engine) and `session.ts` (write it, ask, or wait). To teach it a phrase, add to `grammar.ts` for mathematics, `interpret.ts` or `requests.ts` for instructions, `figure-words.ts` for figures, and `loosely.ts` for another way of saying something it already knows. What it offers when it doesn't understand is in `suggest.ts`.

To add a kind of block, define its content in `model.ts` and `block-definitions.ts`, then its component in `src/components/blocks/registry`.

To add a kind of figure, define its settings in `figures.ts` and `figure-definitions.ts`, work it out in `lib/math`, and draw it in `figure-scenes.ts`. The page, version history and PDF all draw from there.

To change a stored format, raise `RECORD_VERSION` and add a step to `MIGRATIONS` in `records.ts`.

## Fonts

PDFs are set in STIX Two Text, under the SIL Open Font Licence 1.1. The licence is beside the fonts in `public/fonts/stix-two-text`.
