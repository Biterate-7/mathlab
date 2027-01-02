# Notation

Everything MathLab knows about mathematical symbols and structures is in `library/`, one entry for each. Typing, suggestions, the symbol
picker, its search, typesetting, the graph keypad and the messages of the maths engine and the graphs all read it from there. Nothing
about a symbol is written down anywhere else.

| File | What it does |
| --- | --- |
| `types.ts` | What an entry says, and the categories |
| `library/` | The entries, by subject |
| `matrices.ts` | Matrices of any size |
| `macros.ts` | Commands that MathLive or MathJax don't know, such as `\oiint` and `\fint` |
| `registry.ts` | Looking an entry up by its character, command, word or id |
| `typing.ts` | What a completed word becomes, and when it counts as complete |
| `search.ts` | Suggestions while typing, and the picker's search |
| `plain.ts` | Reading plain text such as `∬ f(x,y) dx dy`, for pasting, the box for words and text blocks |

## To add a symbol

Add one line to the file for its subject:

```ts
sign("∝", "propto", "Proportional to", "Changes in the same ratio", { words: "propto", also: "varies as" }),
```

`structure` is for what has slots to fill. In its template `#?` is a slot, `#0` a slot that takes in what is selected, and `#@` one that
also takes what stands before the caret.

The tests then check that MathLive and MathJax can set it, that there is a glyph for it on the page and in the PDF, and that the picker finds it.

## Words

A word only becomes a symbol once something shows that it is complete: a space, a sign, a bracket, Enter, or a suggestion being taken. So
`int` becomes ∫ and `integral` stays as it is. Words that are ordinary English as well, such as `in`, `and` and `to`, need a value before them and a
space on each side. `when` says which rule applies. In text blocks only `\command` and `$…$` count, as everything else there is a sentence.

## What MathLab can do with it

`does` holds an expression that shows each thing MathLab does with the notation, and the tests try every one of them:

- `calculates`: a calculation gives it a value.
- `graphs`: a graph draws or uses it.
- `reads`: its structure is understood, but no value comes out.

An entry with none of these is only written and typeset, and the calculation or graph it is put in says so by name. Never add one of them
without an expression that really works.

## The font

`src/app/fonts/mathlab-symbols.woff2` holds the signs that KaTeX's fonts, which MathLive uses, don't have. `build.py` beside it makes it, and the
outlines for PDFs in `src/lib/document/signs.json`, from STIX Two Math.
