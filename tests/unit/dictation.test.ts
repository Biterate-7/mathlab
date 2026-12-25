import { beforeEach, describe, expect, it } from "vitest";
import { Dictation, type DictationState, type Recognition } from "@/lib/voice/dictation";

class FakeRecognition implements Recognition {
  static last: FakeRecognition;
  static refuses = false;
  lang = ""; continuous = false; interimResults = false; aborted = false;
  onstart: Recognition["onstart"] = null;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  constructor() { FakeRecognition.last = this; }
  start() { if (FakeRecognition.refuses) throw new Error("no"); }
  stop() { this.onend?.(); }
  abort() { this.aborted = true; this.onerror?.({ error: "aborted" }); this.onend?.(); }
  hear(...parts: string[]) { this.onresult?.({ results: parts.map((transcript) => ({ isFinal: true, 0: { transcript } })) }); }
}

let states: DictationState[], texts: string[], problems: string[], dictation: Dictation;
beforeEach(() => {
  [states, texts, problems] = [[], [], []];
  FakeRecognition.refuses = false;
  dictation = new Dictation(FakeRecognition, { onState: (s) => states.push(s), onText: (t) => texts.push(t), onProblem: (p) => problems.push(p) });
});

describe("dictation", () => {
  it("shows words as they are heard and stops when asked", () => {
    dictation.start("en-GB");
    FakeRecognition.last.onstart!();
    FakeRecognition.last.hear("integrate");
    FakeRecognition.last.hear("integrate", " x squared");
    dictation.stop();
    expect(states).toEqual(["starting", "listening", "stopping", "idle"]);
    expect(texts).toEqual(["integrate", "integrate x squared"]);
    expect(problems).toEqual([]);
  });
  it.each([["not-allowed", /blocked/], ["audio-capture", /No microphone/], ["network", /reached/], ["odd", /type instead/]])("explains %s once", (error, wording) => {
    dictation.start("en");
    FakeRecognition.last.onerror!({ error });
    FakeRecognition.last.onend!();
    expect(problems).toEqual([expect.stringMatching(wording)]);
    expect(states.at(-1)).toBe("idle");
  });
  it("says so when nothing was heard", () => {
    dictation.start("en");
    dictation.stop();
    expect(problems).toEqual([expect.stringContaining("Nothing was heard")]);
  });
  it("survives a recogniser that won't start", () => {
    FakeRecognition.refuses = true;
    dictation.start("en");
    expect(states.at(-1)).toBe("idle");
    expect(problems).toHaveLength(1);
  });
  it("is silent after being cancelled", () => {
    dictation.start("en");
    const { last } = FakeRecognition;
    dictation.cancel();
    last.hear("late words");
    expect(last.aborted).toBe(true);
    expect([texts, problems]).toEqual([[], []]);
  });
});
