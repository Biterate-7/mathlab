# MathLab

An interactive mathematics notebook: text, equations, calculations, graphs and interactive figures (sums, areas, solids, surfaces) on one page. Mathematics can be typed or spoken in plain words ("x squared plus three x equals zero", "factorise this", "change the three to five"). Notebooks have a version history and export to PDF. Notebooks are stored in the browser only, and the words and the mathematics are worked out there. Typed requests MathLab can't carry out itself ("make it 100 rectangles") go to Claude through a small server route.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:3000. npm may warn that `@cortex-js/compute-engine` asks for a newer Node. That warning is harmless here, because the package runs in the browser.

## Voice

The microphone is off when MathLab opens. Under the writing line, choose **Push to speak** (hold the button, or click to start and again to stop) or **Continuous** (until you press Stop). What is heard waits on the page for you to accept, edit or reject, unless you turn on **Add automatically**. That adds only what is clear. Anything ambiguous or uncertain still waits, and ordinary conversation is left out.

The first time, MathLab asks who should turn speech into text. No account or key is needed for either.

| Choice | Where the sound goes | Needs |
| --- | --- | --- |
| On this device | Nowhere. Whisper (base, English) runs in the browser | About 80 MB from huggingface.co, once |
| By the browser | Possibly to the browser's maker. Chrome sends it to Google | A browser with its own recogniser. Firefox has none |

MathLab keeps no recordings. It understands English only. Settings changes the choice and deletes the speech model.

## Commands

Writing, speaking and everything MathLab works out itself need no setup. Requests passed to Claude need access to the Claude API, given to the server in one of these ways:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

A key can go in `.env.local`, which git ignores. See `.env.example` for that and the optional settings. Restart the server afterwards. **Settings** in the app says whether the connection works.

| Variable | Default | Meaning |
| --- | --- | --- |
| `MATHLAB_MODEL` | `claude-opus-5-6` | The Claude model |
| `MATHLAB_EFFORT` | `medium` | `low`, `medium`, `high`, `xhigh` or `max` |
| `MATHLAB_REQUESTS_PER_MINUTE` | `40` | Limit for the whole server |
| `MATHLAB_ALLOWED_HOSTS` | none | Other host names to answer commands on, separated by commas |

Claude Opus 5.6 needs an account with 30-day data retention. If it declines a request, the request is passed to another Claude model before giving up.

MathLab only listens to this computer, and only answers commands sent to `localhost`. To open it from other devices, start it with `npx next start -H 0.0.0.0` and list the name or address they use in `MATHLAB_ALLOWED_HOSTS`.

The server has no sign-in of its own. Anyone who can reach it can spend its Claude allowance, so add one before opening it to a network you don't trust or to the internet.

## Check it

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Type-checks everything |
| `npm run lint` | Lints, allowing no warnings |
| `npm test` | Unit tests for storage, mathematics, words, voice, figures, commands, versions, PDF export and the server |
| `npm run build`, then `npm run test:e2e` | Browser tests against the production build, with a scripted stand-in for Claude |
| `npm run test:e2e recorded-speech` | Recorded speech through the real speech model. Skipped until set up: see `tests/audio/README.md` |
| `npm run test:live` | The main scenarios with the real Claude. Needs access, and costs money |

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
| `src/lib/commands` | Commands: the tools Claude can use, the context it is sent, and the code that carries out its requests |
| `src/lib/voice` | The microphone, finding speech between pauses, and the two recognisers behind `provider.ts` |
| `src/lib/spoken` | From words to mathematics: grammar, intent, references, corrections, and what is waiting to be accepted |
| `src/server/ai`, `src/app/api` | The server's part: credentials, limits and calls to Claude |
| `src/components` | The interface |

Spoken or typed words pass through `interpret.ts` (what kind of thing was said, and every way to read it), `context.ts` (which entry "this" or "equation one" is), `plan.ts` (what would be written, checked by the maths engine) and `session.ts` (write it, ask, or wait). To teach it a phrase, add to `grammar.ts` for mathematics or `interpret.ts` for instructions. To add a recogniser, implement `SpeechProvider`.

A request passed to Claude goes through four layers. Claude picks tools (`server/ai`), `executor.ts` checks each request and runs it, `lib/math` does the mathematics, and `actions.ts` changes the notebook. Claude never supplies a result itself, and never touches storage or the page.

To add a tool, describe it in `tools.ts` and handle it in `executor.ts`.

To add a kind of block, define its content in `model.ts` and `block-definitions.ts`, then its component in `src/components/blocks/registry`.

To add a kind of figure, define its settings in `figures.ts` and `figure-definitions.ts`, work it out in `lib/math`, and draw it in `figure-scenes.ts`. The page, version history and PDF all draw from there.

To change a stored format, raise `RECORD_VERSION` and add a step to `MIGRATIONS` in `records.ts`.

## Fonts

PDFs are set in STIX Two Text, under the SIL Open Font Licence 1.1. The licence is beside the fonts in `public/fonts/stix-two-text`.
