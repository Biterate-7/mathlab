import { beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserProvider, type Recognition } from "@/lib/voice/browser";
import { DeviceProvider, DeviceRecogniser, isGarbled, type WhisperWorker } from "@/lib/voice/device";
import { Listening } from "@/lib/voice/listening";
import { problemFrom, type MicrophoneEvents } from "@/lib/voice/microphone";
import type { SpeechEvents, SpeechProvider } from "@/lib/voice/provider";
import { Resampler, SAMPLE_RATE, Segmenter, type Segment } from "@/lib/voice/segmenter";
import type { WhisperReply, WhisperRequest } from "@/lib/voice/whisper.worker";

// These use made-up sound and stand-in recognisers. tests/e2e/speech.spec.ts puts recorded speech through the real one.

const noise = (seconds: number, level = 0.0008) => Float32Array.from({ length: Math.round(seconds * SAMPLE_RATE) }, (_, i) => level * Math.sin(i * 1.7) * Math.cos(i * 0.31));
const voice = (seconds: number, level = 0.12) => Float32Array.from({ length: Math.round(seconds * SAMPLE_RATE) }, (_, i) => level * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE));
const sound = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]));

describe("finding speech in sound", () => {
  const cut = (audio: Float32Array, piece = 700) => {
    const segments: Segment[] = [];
    const speaking: boolean[] = [];
    const segmenter = new Segmenter((s) => segments.push(s), (s) => speaking.push(s));
    for (let i = 0; i < audio.length; i += piece) segmenter.push(audio.slice(i, i + piece));
    return { segments, speaking, flush: () => segmenter.flush() };
  };
  it("hears nothing in a quiet room", () => {
    const { segments, flush } = cut(noise(4));
    flush();
    expect(segments).toEqual([]);
  });
  it("cuts at pauses and not at breaths", () => {
    const { segments, speaking } = cut(sound(noise(1), voice(1), noise(0.4), voice(1), noise(2), voice(0.8), noise(1.5)));
    expect(segments).toHaveLength(2);
    expect(segments[0]!.start).toBeLessThan(1000);
    expect(segments[0]!.start).toBeGreaterThan(500);
    expect(segments[0]!.end).toBeGreaterThan(3400);
    expect(segments[1]!.start).toBeGreaterThan(segments[0]!.end);
    expect(speaking).toEqual([true, false, true, false]);
  });
  it("ignores clicks", () => {
    expect(cut(sound(noise(1), voice(0.08), noise(2))).segments).toEqual([]);
  });
  it("gets used to a noisy room", () => {
    const { segments } = cut(sound(noise(5, 0.02), voice(1.2, 0.2), noise(3, 0.02)));
    expect(segments).toHaveLength(1);
    expect(segments[0]!.audio.length / SAMPLE_RATE).toBeLessThan(2.5);
  });
  it("cuts someone who never pauses where they are quietest, losing nothing", () => {
    const { segments, flush } = cut(sound(voice(22), voice(0.2, 0.01), voice(12)));
    flush();
    expect(segments).toHaveLength(2);
    expect(Math.abs(segments[0]!.end - 22_100)).toBeLessThan(250);
    expect(segments[1]!.start).toBe(segments[0]!.end);
  });
  it("hears someone who begins at once", () => {
    const { segments } = cut(sound(voice(1.5, 0.05), noise(1.5)));
    expect(segments).toHaveLength(1);
    expect(segments[0]!.start).toBeLessThan(60);
  });
  it("finishes what was being said when the microphone goes off", () => {
    const { segments, flush } = cut(sound(noise(0.5), voice(1)));
    expect(segments).toEqual([]);
    flush();
    expect(segments).toHaveLength(1);
  });
});

describe("changing the sample rate", () => {
  const tone = (rate: number, hz: number) => Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
  const inPieces = (input: Float32Array, rate: number) => {
    const resampler = new Resampler(rate);
    const out: number[] = [];
    for (let i = 0; i < input.length; i += 2048) out.push(...resampler.push(input.slice(i, i + 2048)));
    return out;
  };
  const level = (x: number[]) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
  it.each([44_100, 48_000])("keeps speech from %i Hz whole", (rate) => {
    const out = inPieces(tone(rate, 440), rate);
    expect(Math.abs(out.length - SAMPLE_RATE)).toBeLessThan(40);
    expect(level(out)).toBeCloseTo(Math.SQRT1_2, 2);
    // No clicks where pieces meet.
    const jumps = out.slice(1).map((v, i) => Math.abs(v - out[i]!));
    expect(Math.max(...jumps)).toBeLessThan(0.2);
  });
  it("removes what would come back as a false tone", () => {
    expect(level(inPieces(tone(48_000, 14_000), 48_000))).toBeLessThan(0.05);
  });
});

/** What a provider told its listener, in order. */
function recorder() {
  const log: string[] = [];
  const events: SpeechEvents = {
    onPhase: (p) => log.push(p), onInterim: (t) => t && log.push(`~${t}`), onUtterance: (u) => log.push(`“${u.transcript}”`),
    onWaiting: (n) => log.push(`waiting ${n}`), onProgress: () => {}, onProblem: (p) => log.push(`!${p.code}`), onEnd: () => log.push("end"),
  };
  return { log, events };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("recognising on the device", () => {
  let worker: WhisperWorker & { sent: WhisperRequest[]; stopped: boolean };
  let microphone: { events: MicrophoneEvents; closed: number } | null;
  const make = (open?: () => never) => {
    microphone = null;
    const recogniser = new DeviceRecogniser(() => (worker = {
      sent: [], stopped: false, onmessage: null, onerror: null, terminate() { this.stopped = true; }, postMessage(message) { this.sent.push(message); },
    }));
    return new DeviceProvider(recogniser, async (events) => {
      open?.();
      microphone = { events, closed: 0 };
      return { sampleRate: SAMPLE_RATE, close: () => { microphone!.closed += 1; } };
    });
  };
  const reply = (data: WhisperReply) => worker.onmessage!({ data } as MessageEvent<WhisperReply>);
  const opened = async (continuous: boolean) => {
    const { log, events } = recorder();
    const session = make().open({ continuous, lang: "en" }, events);
    expect(microphone).toBeNull();
    reply({ ready: true });
    await tick();
    return { log, session };
  };

  it("opens the microphone only once the model is ready", async () => {
    const { log } = await opened(true);
    expect(microphone).not.toBeNull();
    expect(log).toEqual(["starting", "loading", "starting", "listening"]);
  });
  it("gives each sentence as it ends, and closes the microphone when told to", async () => {
    const { log, session } = await opened(true);
    microphone!.events.onAudio(sound(noise(0.5), voice(1), noise(1.5)));
    expect(log.slice(-3)).toEqual(["hearing", "waiting 1", "listening"]);
    reply({ id: 1, transcript: "x squared", confidence: 0.9 });
    expect(log.slice(-2)).toEqual(["waiting 0", "“x squared”"]);
    microphone!.events.onAudio(sound(noise(0.3), voice(1)));
    session.finish();
    expect(microphone!.closed).toBe(1);
    expect(log).not.toContain("end");
    reply({ id: 2, transcript: "plus one", confidence: 0.9 });
    expect(log.slice(-2)).toEqual(["“plus one”", "end"]);
  });
  it("sends nothing on after being cancelled", async () => {
    const { log, session } = await opened(true);
    microphone!.events.onAudio(sound(noise(0.5), voice(1), noise(1.5)));
    session.cancel();
    reply({ id: 1, transcript: "late", confidence: 1 });
    microphone!.events.onAudio(voice(2));
    expect(microphone!.closed).toBe(1);
    expect(log.at(-1)).toBe("end");
    expect(log).not.toContain("“late”");
  });
  it("doesn’t open the microphone if stopped while loading", async () => {
    const { log, events } = recorder();
    make().open({ continuous: true, lang: "en" }, events).finish();
    reply({ ready: true });
    await tick();
    expect(microphone).toBeNull();
    expect(log.at(-1)).toBe("end");
  });
  it("says when nothing was heard", async () => {
    const { log, session } = await opened(false);
    microphone!.events.onAudio(noise(1));
    session.finish();
    expect(log.slice(-2)).toEqual(["!nothing-heard", "end"]);
  });
  it("explains a refused microphone", async () => {
    const { log, events } = recorder();
    make(() => { throw problemFrom(Object.assign(new Error("denied"), { name: "NotAllowedError" })); }).open({ continuous: true, lang: "en" }, events);
    reply({ ready: true });
    await tick();
    expect(log.slice(-2)).toEqual(["!blocked", "end"]);
  });
  it("keeps what was said when the microphone is unplugged", async () => {
    const { log } = await opened(true);
    microphone!.events.onAudio(sound(noise(0.5), voice(1)));
    microphone!.events.onLost();
    reply({ id: 1, transcript: "x squared", confidence: 0.9 });
    expect(log.slice(-4)).toEqual(["waiting 1", "waiting 0", "“x squared”", "end"]);
    expect(log).toContain("!disconnected");
  });
  it("recovers from a model that won’t load", async () => {
    const { log, events } = recorder();
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    const provider = make();
    provider.open({ continuous: true, lang: "en" }, events);
    const first = worker;
    reply({ failed: "network", detail: "offline" });
    await tick();
    expect(log.slice(-2)).toEqual(["!network", "end"]);
    expect(first.stopped).toBe(true);
    provider.open({ continuous: true, lang: "en" }, events);
    expect(worker).not.toBe(first);
  });
  it("distrusts a recogniser that is repeating itself", () => {
    expect(isGarbled("x x x x x x x x x x x x", { start: 0, end: 3000 })).toBe(true);
    expect(isGarbled("x squared plus three x minus four equals zero", { start: 0, end: 3000 })).toBe(false);
  });
});

class FakeRecognition implements Recognition {
  static all: FakeRecognition[] = [];
  static refuses = false;
  lang = ""; continuous = false; interimResults = false; aborted = false;
  onstart: Recognition["onstart"] = null;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  constructor() { FakeRecognition.all.push(this); }
  static get last() { return this.all.at(-1)!; }
  start() { if (FakeRecognition.refuses) throw new Error("no"); }
  stop() { this.onend?.(); }
  abort() { this.aborted = true; this.onerror?.({ error: "aborted" }); this.onend?.(); }
  hear(finals: string[], interim = "") {
    this.onresult?.({ results: [...finals.map((transcript) => ({ isFinal: true, 0: { transcript, confidence: 0.9 } })), ...(interim ? [{ isFinal: false, 0: { transcript: interim } }] : [])] });
  }
}

describe("the browser’s own recogniser", () => {
  beforeEach(() => { FakeRecognition.all = []; FakeRecognition.refuses = false; });
  const open = (continuous: boolean) => {
    const { log, events } = recorder();
    return { log, session: new BrowserProvider(FakeRecognition).open({ continuous, lang: "en-GB" }, events) };
  };
  it("gathers one utterance while a button is held", () => {
    const { log, session } = open(false);
    FakeRecognition.last.onstart!();
    FakeRecognition.last.hear(["integrate"], "x");
    FakeRecognition.last.hear(["integrate", " x squared"]);
    session.finish();
    expect(log.filter((l) => /[“~]|end/.test(l))).toEqual(["~integrate x", "~integrate x squared", "“integrate x squared”", "end"]);
  });
  it("gives each result once when listening continuously, and starts again after a silence", () => {
    const { log } = open(true);
    FakeRecognition.last.hear(["x squared"]);
    FakeRecognition.last.hear(["x squared", "plus one"]);
    FakeRecognition.last.onend!();
    expect(FakeRecognition.all).toHaveLength(2);
    FakeRecognition.last.hear(["equals two"]);
    expect(log.filter((l) => l.startsWith("“"))).toEqual(["“x squared”", "“plus one”", "“equals two”"]);
    expect(log).not.toContain("end");
  });
  it("gives up on a recogniser that keeps stopping", () => {
    const { log } = open(true);
    for (let i = 0; i < 20; i += 1) FakeRecognition.last.onend!();
    expect(FakeRecognition.all.length).toBeLessThan(8);
    expect(log.slice(-2)).toEqual(["!failed", "end"]);
  });
  it.each([["not-allowed", "!blocked"], ["audio-capture", "!no-microphone"], ["network", "!network"]])("explains %s once and stops", (error, code) => {
    const { log } = open(true);
    FakeRecognition.last.onerror!({ error });
    FakeRecognition.last.onend!();
    expect(log.filter((l) => l.startsWith("!"))).toEqual([code]);
    expect(log.at(-1)).toBe("end");
  });
  it("says so when nothing was heard", () => {
    const { log, session } = open(false);
    session.finish();
    expect(log.slice(-2)).toEqual(["!nothing-heard", "end"]);
  });
  it("survives a recogniser that won’t start", () => {
    FakeRecognition.refuses = true;
    expect(open(false).log).toEqual(["starting", "!failed", "end"]);
  });
  it("is silent after being cancelled", () => {
    const { log, session } = open(true);
    const { last } = FakeRecognition;
    session.cancel();
    last.hear(["late words"]);
    expect(last.aborted).toBe(true);
    expect(log).toEqual(["starting", "end"]);
  });
});

describe("the three modes", () => {
  const setUp = (provider?: null) => {
    const opened: { continuous: boolean; events: SpeechEvents; ended: string | null }[] = [];
    const fake: SpeechProvider = {
      open: ({ continuous }, events) => {
        const turn = { continuous, events, ended: null as string | null };
        opened.push(turn);
        return { finish: () => { turn.ended = "finish"; }, cancel: () => { turn.ended = "cancel"; events.onEnd(); } };
      },
    };
    const heard: string[] = [];
    const listening = new Listening({ provider: () => (provider === null ? null : fake), lang: () => "en", onUtterance: (u, mode) => heard.push(`${mode}: ${u.transcript}`) });
    return { opened, heard, listening, state: () => listening.store.getState() };
  };
  const said = (transcript: string) => ({ transcript, confidence: null, span: null });

  it("starts off, and pressing does nothing then", () => {
    const { listening, opened, state } = setUp();
    listening.press();
    expect(state()).toMatchObject({ mode: "off", phase: null });
    expect(opened).toEqual([]);
  });
  it("opens the microphone for push to speak only while pressed", () => {
    const { listening, opened, heard, state } = setUp();
    listening.setMode("push");
    expect(opened).toEqual([]);
    listening.press();
    opened[0]!.events.onPhase("listening");
    expect(state()).toMatchObject({ mode: "push", phase: "listening" });
    listening.release();
    expect(opened[0]).toMatchObject({ continuous: false, ended: "finish" });
    expect(state()).toMatchObject({ mode: "push", phase: null, waiting: 1 });
    opened[0]!.events.onUtterance(said("x squared"));
    opened[0]!.events.onEnd();
    expect(heard).toEqual(["push: x squared"]);
    expect(state().waiting).toBe(0);
  });
  it("loses nothing when pressed again before the last words are ready", () => {
    const { listening, opened, heard, state } = setUp();
    listening.setMode("push");
    listening.press();
    listening.release();
    listening.press();
    opened[0]!.events.onUtterance(said("first"));
    opened[0]!.events.onEnd();
    expect(heard).toEqual(["push: first"]);
    expect(state().phase).toBe("starting");
  });
  it("listens continuously from when it is chosen until it is stopped", () => {
    const { listening, opened, state } = setUp();
    listening.setMode("continuous");
    expect(opened).toHaveLength(1);
    expect(opened[0]!.continuous).toBe(true);
    listening.release();
    expect(opened[0]!.ended).toBe("finish");
    expect(state()).toMatchObject({ mode: "off", phase: null });
  });
  it("forgets everything when closed", () => {
    const { listening, opened, heard, state } = setUp();
    listening.setMode("continuous");
    listening.close();
    opened[0]!.events.onUtterance(said("late"));
    expect(opened[0]!.ended).toBe("cancel");
    expect([heard, state().mode, state().waiting]).toEqual([[], "off", 0]);
  });
  it("turns itself off when listening fails, and says why", () => {
    const { listening, opened, state } = setUp();
    listening.setMode("continuous");
    opened[0]!.events.onProblem({ code: "blocked", message: "Blocked." });
    opened[0]!.events.onEnd();
    expect(state()).toMatchObject({ mode: "off", phase: null, problem: { code: "blocked" } });
  });
  it("says when the browser can’t listen", () => {
    const { listening, state } = setUp(null);
    listening.setMode("continuous");
    expect(state()).toMatchObject({ mode: "off", problem: { code: "unsupported" } });
  });
});
