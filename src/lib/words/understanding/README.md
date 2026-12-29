# Understanding what is asked

Words go through these stages. Each only passes on what it found, so each can be tested and extended on its own. None of them
touches the page or does any mathematics: they end with a plan, which `plan.ts` carries out through the maths engine.

| Stage | File | What it does |
| --- | --- | --- |
| Regular form | `normalise.ts` | Puts spelling right, takes out politeness, writes out short forms ("dp", "f'(x)") |
| Ideas and mathematics | `annotate.ts`, `lexicon.ts` | Finds the mathematics, places, ranges and amounts, what "it" or "the second line" refers to, and the ideas the other words stand for |
| Separate requests | `clauses.ts` | Tells "find the roots and mark them" (two) from "the area between x² and x + 2" (one) |
| Intent | `intents.ts`, `chance.ts` | Weighs every operation against the ideas found |
| Choice | `understand.ts` | Takes the best, or asks when two are as good. Also tries the exact grammar in `../interpret.ts`, which wins where it applies |
| Plan | `operation.ts` | Writes out each request in full, and checks it: what, of what, limits, what it waits for, how to show it |

After that `../context.ts` settles what "it" is (what is selected comes first), `../plan.ts` works out the answer, and `../session.ts`
writes it, asks, or says why not.

## How a request is weighed

A word isn't an instruction. The vocabulary turns words and phrases into *ideas* ("how steep" and "slope" are both `gradient`), and an
operation says which ideas it needs and which may go with them. What the operation explains counts for it, and what it leaves over
counts against. "Where does it turn" and "turn it 90 degrees" share a word and end up apart, because the rest of each sentence is
explained by a different operation.

- 0.85 or more is carried out, if only one operation gets there. If two do, it asks.
- From 0.72 it is shown first, to accept or not. One word that MathLab doesn't know is enough to bring that about.
- Less is refused, with something else to try.

Mathematics that can be read in two ways, such as "one over x plus one", is always asked about.

## Teaching it more

- Another way of saying something it knows: add the phrase to the idea in `lexicon.ts`. Any form of a word will match.
- Something new it can do: add an entry to `intents.ts` that builds an `Action`, and plan it in `plan.ts`.
- Something it can't do: add to `UNSUPPORTED` in `intents.ts`, so that it says so and offers what it can do.

Then add at least 15 ways of asking to a table in `tests/unit/phrasings`. Each is said to a page of its own, and has to be both
understood and answered correctly by the real engine.

Those tables are all learnt from, so they show that nothing has been lost, and not how new wording does. To measure that, write a new
set and note its score before changing anything.
