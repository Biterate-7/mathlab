import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Action, Interpretation } from "@/lib/words/interpret";
import { understand } from "@/lib/words/understanding/understand";
import { isMark } from "@/lib/words/on-graph";
import { words } from "../words-kit";

/**
 * Many ways of asking for the same thing. Each one is said to a page of its own
 * and has to be understood as the right request, and to leave the right answer
 * on the page. The answers come from the real engine.
 */
export type Page = Awaited<ReturnType<typeof words>>;
/** Some of an action's parts, compared as deeply as they are given. */
export type Meant = { do: Action["do"]; [part: string]: unknown } | { control: string } | { intent: "correction" | "expression" };

export interface Row {
  id: string;
  /** Said beforehand, one after another. */
  given?: string[];
  /** Part of what the words have to be taken to mean. Any one of several will do. */
  means: Meant | Meant[];
  /** What has to be new on the page, or a check of the page. */
  gives: string | string[] | ((page: Page) => boolean);
  /** One on each line. # stands for `with`. */
  say: string;
  with?: string;
}

const partly = (part: unknown, whole: unknown): boolean =>
  part !== null && typeof part === "object"
    ? whole !== null && typeof whole === "object" && Object.entries(part).every(([k, v]) => partly(v, (whole as Record<string, unknown>)[k]))
    : part === whole;
/** Without the spacing. A new row of a matrix, \\\\, isn't spacing. */
const plain = (latex: string | null | undefined) => (latex ?? "").replaceAll("\\\\", "¶").replace(/\\(?:left|right|[,;! ])|\s|\\quad/g, "");

function isMeant(means: Row["means"], operations: { meaning: Interpretation }[]): boolean {
  return [means].flat().some((wanted) =>
    operations.some(({ meaning }) => ("control" in wanted || "intent" in wanted ? partly(wanted, meaning) : "action" in meaning && (partly(wanted, meaning.action) || (meaning.action.do === "either" && meaning.action.ways.some((w) => partly(wanted, w.action)))))),
  );
}

export interface Said {
  id: string;
  text: string;
  isUnderstood: boolean;
  isDone: boolean;
  /** What happened instead, for whoever has to put it right. */
  saw: string;
}

export async function say(row: Row, text: string): Promise<Said> {
  const page = await words();
  for (const before of row.given ?? []) await page.write(before);
  const start = new Set(page.page());
  await page.write(text);
  await page.settled();
  const isUnderstood = isMeant(row.means, understand(text).operations);
  const fresh = page.page().filter((l) => !start.has(l));
  const { gives } = row;
  const isDone = typeof gives === "function" ? gives(page) : [gives].flat().every((part) => fresh.some((l) => plain(l).includes(plain(part))));
  const { notice } = page.state();
  const asked = page.pending().map((p) => `ASKS ${p.summary}: ${p.options.join(" / ")}`);
  const saw = [...fresh, ...asked, ...(notice ? [`${notice.kind}: ${notice.message}`] : [])].join(" ¦ ") || "nothing";
  return { id: row.id, text, isUnderstood, isDone, saw: saw.slice(0, 260) };
}

export const phrasesOf = ({ say, with: list }: Row): string[] => say.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.replace("#", list ?? "#"));

/** Every phrasing has to work. `WORDS_REPORT` names a folder to put each result in as well. */
export function phrasings(name: string, rows: Row[], least = 15): void {
  describe(`ways of asking: ${name}`, () => {
    const all: Said[] = [];
    it.each(rows.map((row) => [row.id, row] as const))("%s", { timeout: 60_000 }, async (_, row) => {
      const texts = phrasesOf(row);
      expect(new Set(texts.map((t) => t.toLowerCase())).size).toBe(texts.length);
      expect(texts.length).toBeGreaterThanOrEqual(least);
      const said: Said[] = [];
      for (const text of texts) said.push(await say(row, text));
      all.push(...said);
      if (process.env.WORDS_REPORT) writeFileSync(`${process.env.WORDS_REPORT}/${name}.json`, JSON.stringify(all, null, 1));
      expect(said.filter((s) => !s.isUnderstood || !s.isDone).map((s) => `${s.text} → ${s.saw}${s.isUnderstood ? "" : " (taken for something else)"}`)).toEqual([]);
    });
  });
}

/** The graph that was made or changed. */
export const graphIn = (page: Page) => page.only("graph").at(-1)?.content;
/** Its lines, and those of them that mark a point. */
export const linesIn = (page: Page) => (graphIn(page)?.items ?? []).filter((item) => item.type === "expression");
export const marksIn = (page: Page) => linesIn(page).filter(isMark);
export const widthIn = (page: Page) => { const view = graphIn(page)?.view; return view ? view.x[1] - view.x[0] : NaN; };
export const isOnGraph = (...curves: string[]) => (page: Page) => {
  const drawn = linesIn(page).map((e) => plain(e.latex));
  return curves.every((c) => drawn.some((d) => d === plain(c) || d === `y=${plain(c)}`));
};
export const figureIn = (page: Page) => page.only("visualisation").at(-1)?.content.figure;
export const isTold = (part: RegExp) => (page: Page) => part.test(page.page().join(" ") + (page.state().notice?.message ?? ""));
