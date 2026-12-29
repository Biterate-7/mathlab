# Diagrams

A diagram is a list of objects, some relations that must hold, and a few settings (`model.ts`). It is never stored as a picture. Everything
that is drawn, measured, exported or compared between versions is worked out from the objects.

## How it fits together

| File | What it does |
| --- | --- |
| `model.ts` | What is stored, checked with zod. An object that depends on another names it by its ID |
| `geometry.ts` | Plain geometry on numbers: distances, crossings, areas |
| `resolve.ts` | Where everything is. A midpoint, a tangent or an image has no place of its own: it is found from what it stands on |
| `constraints.ts` | Relations such as "these sides are equal". After a change, points move as little as they can until all relations hold |
| `describe.ts` | What things are called, and which of them can be seen. A hidden object still holds up what is built on it |
| `draw.ts`, `pick.ts` | How each object looks; what is under the pointer, and what a new point catches on |
| `edit.ts` | Every change to a diagram, as a function from one diagram to the next |
| `tools.ts` | The drawing tools: what each asks for in turn, and what it makes |
| `recognise.ts` | Turns freehand strokes into lines and shapes. The strokes are kept, and one undo brings them back |
| `measure.ts`, `terms.ts`, `numbers.ts` | Lengths, areas, angles, gradients and equations, exact where they can be |
| `values.ts` | Letters in a calculation block that stand for measurements |
| `shade.ts`, `compare.ts`, `models.ts` | Shaded regions; congruence, similarity and symmetry; bars, area models, number lines, Venn diagrams, tables and trees |
| `graph.ts` | Curves, put on the diagram's axes by the same maths engine as graphs |
| `scene.ts` | What to draw, as a list of shapes. The page, version history and the PDF all draw from it |
| `editor.ts` | One open diagram: the tool in use, what is chosen, the pointer and keys |
| `editors.ts`, `desk.ts` | All open diagrams, so that the page and the instruction box work on the same one |
| `build.ts` | Shapes from sizes given in words |

## Rules to keep

- **Work out, don't store.** A length or an area is never written into the diagram. If it was, it could disagree with the drawing.
- **One maths engine.** Calculations, exact forms and curves go through `lib/math`. Only the geometry of the drawing is done here.
- **Nothing happens by itself.** A diagram changes when the student uses a tool or writes an instruction, and in no other way. Nothing here
  reads the text of a notebook or a question.
- **Say so if it can't be done.** A change that would break a relation returns null, and the diagram stays as it was.

## To add a tool

Add its name to `ToolId` and its steps and result to `TOOLS` in `tools.ts`, then put it in a group in `components/diagram/toolbar.tsx` with an
icon in `tool-icons.tsx`. To let it be asked for in words, add a reading to `lib/words/diagram-words.ts` and carry it out in
`plan-diagrams.ts`.
