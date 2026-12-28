# Project status

Last updated 28 December 2026, after the removal of hand tracking, the camera and the AI service.

**Mathematics can be written in words.** The words are read by a written grammar and worked out in the browser. Nothing is sent
to a server.

## Works

| Area | State |
| --- | --- |
| Phases 1 and 2 | Notebooks, pages, blocks, autosave, calculations and 2D graphs still work. Old notebooks open unchanged. |
| Mathematics in words | Expressions, instructions, references ("this", "equation one"), corrections and derivations, read and worked out in the browser. Anything ambiguous is asked about. A graph or the area under a curve can be asked for. Other figures are made and changed by hand. |
| Sums | Finite sums and infinite series. Bars, running total, and shapes for a few well-known sums. Play, step, reset. |
| Integrals | Shaded region, movable limits, left, right, midpoint and trapezium strips up to 1000, error against the exact value. |
| Solids of revolution | About the x-axis (discs) or y-axis (shells). The flat region and the solid are linked. |
| 3D | Cube, cuboid, sphere, cylinder, cone, plane, and surfaces z = f(x, y). Measurements, cross-sections, camera. |
| Editing tools | On the graph itself, with a mouse, a pen or a finger. Navigate, grab, rotate and deform; drawing that is put right into lines, shapes, functions or a smooth curve. See `src/lib/editing/README.md`. |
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
- Worked steps, comparing functions, tables of values, and matrix operations such as the inverse are in the engine, but nothing in
  the interface asks for them. Tables already in a notebook still show.

**Not supported:** inequalities, differential equations, multiple integrals, statistics.

## Known issues

- Words are understood in English only, from a written grammar. A phrase it doesn't know is refused, not guessed, and offered back for
  editing. Questions and requests for an explanation are refused too.
- Reloading the page discards entries still waiting to be accepted. Equation names are shown, but can only be given in words.
- Not tried in any browser but Chromium. 3D is tested with software rendering, and was measured with a graphics card too.
- Mathematics in a PDF is drawn as outlines. It prints sharply but can't be selected, searched or read by a screen reader.
- PDF text covers Latin, Greek and Cyrillic. Other scripts are left out, with a warning before the export.
- A figure that doesn't fit moves to the next page, which can leave white space above it.
- Version history is stored in this browser with the notebook. Clearing site data deletes both. Each commit stores a full copy.
- Figures copy the expression they were made from. Changing the equation later does not update them, or any other derived block.
- Older notebooks may hold explanations that the maths engine didn't check. They are marked as such.

## Checks

| Check | Result |
| --- | --- |
| Types, lint, production build | Pass |
| Unit and integration | 945 pass |
| Browser, production build | 53 of 54 pass. The other passes about 7 times in 10, see below |

The test that turns a drawn profile into a solid fails when several pages start the maths engine at once: its first answer then takes
longer than the engine's own limit, and the figure says "This takes too long to work out". The version before the removals failed as often.

Before Phase 3 changed anything, 31 of the 39 browser tests passed on this computer. The rest timed out while the maths engine
loaded. The engine now starts loading when the app opens, and the tests wait up to 15 seconds instead of 5.

## Next

1. Try 3D and PDF export in Firefox and Safari, and on a computer with a graphics card.
2. Decide whether derived blocks and figures should follow their source. The links needed for it are already stored.
3. Make mathematics in PDFs selectable and accessible.
