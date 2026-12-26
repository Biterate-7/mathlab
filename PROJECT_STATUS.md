# Project status

Last updated 26 December 2026, at the end of Phase 4 (mathematics in words).

**Mathematics can be typed or spoken in words. It has been tested with synthetic voices, not yet with a person at a real
microphone.** Commands have still not run with the real Claude, because this computer has no Claude
credentials. The new visualisation tools are tested against a scripted stand-in, so how well Claude chooses them is
unproven. Once access is set up, `npm run test:live` checks it.

## Works

| Area | State |
| --- | --- |
| Phases 1 and 2 | Notebooks, pages, blocks, autosave, calculations, 2D graphs and commands still work. Old notebooks open unchanged. |
| Mathematics in words | Typed or spoken. Expressions, instructions, references ("this", "equation one"), corrections and derivations, read and worked out in the browser. Anything ambiguous is asked about. |
| Voice | Off, push to speak, or continuous. Recognised on the device (Whisper) or by the browser. What is heard waits to be accepted unless set otherwise. |
| Sums | Finite sums and infinite series. Bars, running total, and shapes for a few well-known sums. Play, step, reset. |
| Integrals | Shaded region, movable limits, left, right, midpoint and trapezium strips up to 1000, error against the exact value. |
| Solids of revolution | About the x-axis (discs) or y-axis (shells). The flat region and the solid are linked. |
| 3D | Cube, cuboid, sphere, cylinder, cone, plane, and surfaces z = f(x, y). Measurements, cross-sections, camera. |
| Commands on figures | Create, change, play and read figures. A follow-up such as "make it 100 rectangles" changes the figure that is there. |
| Version history | Named commits, comparison of any two versions, restore. A commit of the current state is made before a restore. |
| PDF export | Full notebook, clean notes and study edition, on A4 or Letter, for a notebook or one page, with a preview. |

## Mathematics

The engine does all of it, in the browser. Each answer says whether it was *verified* by an independent check or only *computed*.

**Supported:** simplify, expand, factorise, substitute, evaluate, solve, rearrange, derivatives to the sixth order, implicit first
derivatives, derivative at a point, worked derivative steps, integrals, limits, domain, intercepts, stationary points and their kind,
monotonicity, asymptotes, symmetry, comparing functions and naming transformations, tables, matrices to 6 × 6, sums and series,
areas, volumes of revolution, measurements of standard solids.

**Supported with limits**

- Integrals: only where a formula can be found. Definite integrals fall back to a labelled numerical value.
  Figures refuse infinite limits, and functions with a gap between the limits.
- Series: convergence is decided from the form of the term by standard tests, never from partial sums. Where no test applies, the
  app says it can't tell. Exact sums exist for geometric series, some telescoping series, even powers of 1/k, and a few others.
- A sum shows at most 200 terms at once.
- Cross-sections are cut parallel to the base only. A solid of revolution turns about the x-axis or y-axis only.
- Surfaces are sampled on a grid. A feature narrower than the grid can be missed, and the heights quoted are the sampled ones.
- Equations with no exact solution: found numerically in a stated interval, and labelled as such.
- Systems: linear ones with one solution or none, and a few others. Not infinitely many solutions.
- Range: refused where it can't be established. Monotonicity: refused for periodic functions.
- Worked steps exist for derivatives only.

**Not supported:** inequalities, differential equations, multiple integrals, statistics. A command says so and changes nothing.

## Known issues

- Speech has been tried only with clear synthetic voices and no background noise. Accents, noise, fast speech and other people
  talking nearby are untested, and will do worse. Short instructions are the weakest: "factorise" is heard as "facto Reiss".
- The recogniser on the device takes a few seconds a sentence, longer on a slow computer, and needs about 80 MB once.
- Words are understood in English only, from a written grammar. A phrase it doesn't know is refused, not guessed.
- Reloading the page discards entries still waiting to be accepted. Equation names are shown, but can only be given in words.
- Not tried with the real Claude, a real microphone, or any browser but Chromium. 3D was checked with software rendering, not a graphics card.
- Mathematics in a PDF is drawn as outlines. It prints sharply but can't be selected, searched or read by a screen reader.
- PDF text covers Latin, Greek and Cyrillic. Other scripts are left out, with a warning before the export.
- A figure that doesn't fit moves to the next page, which can leave white space above it.
- Version history is stored in this browser with the notebook. Clearing site data deletes both. Each commit stores a full copy.
- Figures copy the expression they were made from. Changing the equation later does not update them, or any other derived block.
- The server listens to this computer only, has a rate limit and refuses other sites, but has no sign-in. Add one before hosting it.
- The rate limit is per server process.
- Results of commands (`res_…`) and command history last until the page is reloaded. Blocks on the page are permanent.
- Explanations are Claude's own wording. They are told to quote engine results only, but the text itself is not checked.
- Firefox has no recogniser of its own, so only recognition on the device is offered there. That hasn't been tried in Firefox.

## Checks

| Check | Result |
| --- | --- |
| Types, lint, production build | Pass |
| Unit and integration | 666 pass |
| Browser, production build, stand-ins for Claude and the browser's recogniser | 60 pass. In the last full run one failed on wording that had changed. It passed once the test was corrected |
| Browser, recorded synthetic speech through the real speech model | 3 pass |
| Download of the speech model from huggingface.co inside the app | Worked once, by hand: 32 seconds, then 2 seconds from the stored copy |
| Live, real Claude | **Not run: no credentials** |

Before Phase 3 changed anything, 31 of the 39 browser tests passed on this computer. The rest timed out while the maths engine
loaded. The engine now starts loading when the app opens, and the tests wait up to 15 seconds instead of 5.

## Next

1. Try voice with several people, accents and rooms, and add what is misheard to `tests/audio` and the repairs in `tokens.ts`.
2. Run the live suite, and adjust `src/server/ai/prompt.ts` and the tool descriptions to what it shows.
3. Try 3D and PDF export in Firefox and Safari, and on a computer with a graphics card.
4. Decide whether derived blocks and figures should follow their source. The links needed for it are already stored.
5. Make mathematics in PDFs selectable and accessible.
