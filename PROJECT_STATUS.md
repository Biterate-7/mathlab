# Project status

Last updated 2 January 2027, after adding the library of mathematical notation.

**Mathematics can be written in words.** The words are read by a written grammar and worked out in the browser. Nothing is sent
to a server.

## Works

| Area | State |
| --- | --- |
| Phases 1 and 2 | Notebooks, pages, blocks, autosave and calculations still work. Old notebooks open unchanged. |
| Mathematics in words | Every operation below can be asked for in everyday words, in many different ways. Several things can be asked for at once, and what worked is kept if one can't be done. "It" is whatever is selected, or else what was last worked on. Graphs, tables, figures and answers can be changed afterwards ("hide the grid", "use smaller intervals", "as a fraction"). Anything ambiguous is asked about. While you type, the box shows how it would take the words and offers ways to finish them. |
| Notation | 755 symbols and structures in 22 categories, typed by name (`iint`), by LaTeX command (`\iint`) or picked from a list that can be searched. The same library serves equations, calculations, graphs, the box for words and text blocks. 149 have a value in calculations and 153 work in graphs. 470 are written and typeset only, such as ∇ and ⊗, and a calculation or graph says so. See `src/lib/notation/README.md`. |
| Diagrams | Shapes drawn freehand or with tools, which stay exact and can be moved, measured, transformed, divided and shaded. Relations such as "these sides are equal" go on holding. Bar and area models, number lines, Venn diagrams, two-way tables and probability trees. Measurements can be used in calculations, which follow the drawing. All of it can be asked for in the instruction box too. See `src/lib/diagram/README.md`. |
| Graphs | Blocks of a page, as many as wanted, each with its own lines, sliders, view and settings. One engine draws all of them. Functions, equations, inequalities, polar and parametric curves, sequences, lists, points that can be dragged. Sliders for any letter without a value, which play together. Tables with nine kinds of fit and models of your own. Tangents, areas, strips, limits, asymptotes and points of interest. Geometry, matrices, complex numbers, nine statistical tests with intervals, click actions, and 3D. Links, files, PNG, SVG, CSV and print. They can be asked for and changed in the instruction box ("plot y = sin x", "add the derivative to this graph"). Graphs from the Graphs section, which is gone, are in a notebook called Graphs, and links to them still work. See `src/lib/grapher/README.md`. |
| Sums | Finite sums and infinite series. Bars, running total, and shapes for a few well-known sums. Play, step, reset. |
| Integrals | Shaded region, movable limits, left, right, midpoint and trapezium strips up to 1000, error against the exact value. |
| Solids of revolution | About the x-axis (discs) or y-axis (shells). The flat region and the solid are linked. |
| 3D | Cube, cuboid, sphere, cylinder, cone, plane, and surfaces z = f(x, y). Measurements, cross-sections, camera. |
| Editing tools | On the graph itself, with a mouse, a pen or a finger. Navigate, grab, rotate and deform; drawing that is put right into lines, shapes, functions or a smooth curve. See `src/lib/editing/README.md`. |
| Version history | Named commits, comparison of any two versions, restore. A commit of the current state is made before a restore. |
| Appearance | Light, dark, or whichever the device uses. Chosen in Settings, and remembered in this browser. |
| PDF export | Full notebook, clean notes and study edition, on A4 or Letter, for a notebook or one page, with a preview. |

## Mathematics

The engine does all of it, in the browser. Each answer says whether it was *verified* by an independent check or only *computed*.

**Supported**

| Area | What it does |
| --- | --- |
| Algebra | Simplify, expand, factorise, complete the square, solve (also inequalities and simultaneous equations), rearrange, substitute, divide polynomials, remainders, coefficients, degree, partial fractions |
| Functions | Graphs, roots, intercepts, turning points and their kind, domain, range, asymptotes, symmetry, increasing and decreasing, points of inflection, continuity, where curves meet, comparing, moving, stretching and reflecting |
| Calculus | Derivatives to the sixth order, implicit first derivatives, gradients at a point, tangents, normals, integrals, limits, areas under and between curves, volumes of revolution, largest and smallest values between two ends, worked derivative steps |
| Statistics | Mean, median, mode, range, quartiles, variance, standard deviation, correlation, regression line, combinations, permutations, binomial and normal probabilities, expected value and variance of those and of listed values |
| Geometry | Cubes, cuboids, spheres, cylinders, cones and planes with their volume, surface area and cross-sections. Vectors: scalar and vector products, length, angle, unit vector, distance, midpoint. In a diagram: lengths, angles, areas, perimeters, gradients and equations of lines and circles, centres of a triangle, arcs and sectors, congruence, similarity and symmetry |
| Further | Matrices to 6 × 6: product, determinant, inverse, transpose, rank, trace, eigenvalues and eigenvectors. Complex numbers: modulus, argument, conjugate, polar form, and graphs of numbers and of equations in z such as \|z − 1\| = 2 and arg z = π/4. Sums and series. Parametric curves |

**Supported with limits**

- Multiplication can be written `×`, `*`, `·`, as an x (`5 x 4`, `5x4`) or, in the box for words, "into" and "times". An x is only
  taken for a sign where the letter would make no sense, or where it stands by itself between two values; `src/lib/math/times-sign.ts` is the
  one place that decides, for words, calculations, equations and graphs alike. `5 x y` is left as the letter, and `5 x -4` in words asks.
- Double and triple integrals: between limits, either each with its own or one pair for all of them. Without limits, over a region such as D, or round
  a closed path, they are written and understood but have no value. In graphs the answer is numerical.
- Names of symbols become symbols only once something shows that they are complete. `in`, `and`, `or`, `to` and other English words need a value before
  them and a space on each side. In the box for words, names are only taken where the whole line is mathematics.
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
- Inequalities: in one variable, where every place the sign can change is found.
- Diagrams: exact forms such as 3√2 and 4π are given where they are short, and a decimal marked ≈ elsewhere. Relations are solved
  numerically, so a set of them that can't all hold is refused and the drawing left as it was.
- Congruence and similarity are judged from measurements, to about 1 part in 100 000. They are a comparison and not a proof.
- Tangents and normals are for functions, not for curves given by an equation such as a circle.
- The area between two curves runs between their outermost meeting points. Where they meet again and again, or never, it needs limits.

**Not supported.** These are recognised when asked for, and MathLab says so and offers the nearest thing it can do: differential equations,
hypothesis tests, conditional probability, distributions other than binomial and normal, statistical charts, Taylor and Maclaurin series, the working of
numerical methods, solving triangles (sine and cosine rule) as worked steps, polar curves, contour, surface and line integrals and other vector calculus, Laplace and
Fourier transforms, inverse functions in one step, proofs, and explaining why something is so. Integration by substitution and
by parts give the answer, without the working.

## Known issues

- Graphs: points of interest and asymptotes are found numerically, and only in the part of the graph that can be seen. A feature narrower
  than about a pixel can be missed.
- Graphs: an antiderivative is only given where the algebra system finds one. Definite integrals, limits and infinite sums are numerical, to about
  9 figures, and say "undefined" where they don't settle.
- Graphs: binomial, Poisson and chi-squared shares are "undefined" for more than about three million trials, where too few figures are left.
- Graphs: a graph draws up to about 120 000 points, 5 000 circles or one polygon of 9 000 corners. Lines beyond that are left out and say so.
- Graphs: dense equations such as sin(xy) = cos(x), and surfaces given by an equation, took about a tenth of a second to work
  out on this computer, against under 2 ms for y = f(x). They follow a slider less smoothly.
- Graphs: SVG is for 2D graphs. 3D graphs are saved as PNG. A link leaves images out, and a graph too large for one has to be sent as a file.
- Graphs: in the instruction box curves, sliders, points, the view and what is shown can be changed. Tables, statistical tests, geometry and 3D are
  only made in the graph itself.
- Graphs: in version history and PDFs a graph is a still picture with a key to its lines. A 3D one needs WebGL, and is left out with a note without it.
- A diagram never reads the page or a question, by design. It changes only through its tools or a written instruction about it.
- In a diagram, only curves of the form y = f(x) or x = f(y) can have points put on them. Other equations belong in a graph.
- Diagrams were measured with up to 192 shapes, about 1000 objects with their points. That stayed at 60 frames a second. Larger ones weren't tried.
- Words are understood in English only. There is no AI service: the vocabulary is written out, so there will always be wording it doesn't
  know. It then says so and offers something to try. A misspelling or a single unknown word is allowed for, but where that leaves doubt the
  request is shown first and only carried out once accepted.
- "Let x equal 2" writes x = 2 on the page and doesn't put it into the expression. "Substitute x = 2" does.
- "Undo" takes back one step at a time, also after a request with several.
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
| Unit and integration | All 3382 pass |
| Browser, production build | All 114 pass. One of them can fail on a busy computer, see below |

**How well words are understood.** Every phrase is said to a page of its own, and counts as done only if the right answer from the real engine
ends up on the page.

| Phrases | Understood | Done |
| --- | --- | --- |
| All 2617 in `tests/unit/phrasings`, at least 15 for each of the main operations | 100% | 100% |
| New wording, first try: 302 phrases (`unseen.ts`), early on | 84% | 82% |
| New wording, first try: 109 phrases (`fresh.ts`) | 78% | 77% |
| New wording, first try: 133 phrases (`newcomer.ts`) | 95% | 90% |
| New wording, first try: 130 phrases (`student.ts`), the last to be written | 89% | 85% |

MathLab was changed until the first row was at 100%, so that row shows what is supported and not how new wording does. For wording it has never
met, expect about nine in ten to be understood. What isn't is refused with a suggestion, or shown to be checked first.

**How fast graphs are.** Measured on this computer, away from the page, for a graph 1400 by 980 pixels:

| Work | Median |
| --- | --- |
| A step of a slider, in a graph of 201 lines where 5 use it | 0.3 ms |
| Sampling y = x², sin(x²) or sin(1/x) | under 0.5 ms |
| Sampling y = tan x | 1.1 ms |
| Shading y > x² | 5 ms |
| Sampling x² + y² = 25 | 7 ms |
| Sampling sin(xy) = cos(x) | 107 ms |
| The surface z = x² + y² | 8 ms |
| The surface x² + y² + z² = 25, from its equation | 102 ms |

The sampling is done in a worker, so the page stays free meanwhile.

The test that turns a drawn profile into a solid can fail when several pages start the maths engine at once: its first answer then takes
longer than the engine's own limit, and the figure says "This takes too long to work out". It failed 3 times in 10 when this was measured.

Before Phase 3 changed anything, 31 of the 39 browser tests passed on this computer. The rest timed out while the maths engine
loaded. The engine now starts loading when the app opens, and the tests wait up to 15 seconds instead of 5.

## Next

1. Try 3D and PDF export in Firefox and Safari, and on a computer with a graphics card.
2. Decide whether derived blocks and figures should follow their source. The links needed for it are already stored.
3. Make mathematics in PDFs selectable and accessible.
