import { describe, expect, it, vi } from "vitest";
import { MathClient, type MathWorker } from "@/lib/math/client";
import type { WorkerReply, WorkerRequest } from "@/lib/math/worker";

class FakeWorker implements MathWorker {
  static all: FakeWorker[] = [];
  onmessage: MathWorker["onmessage"] = null;
  onerror: MathWorker["onerror"] = null;
  terminated = false;
  requests: WorkerRequest[] = [];

  constructor(private readonly answer: (request: WorkerRequest) => unknown) {
    FakeWorker.all.push(this);
    queueMicrotask(() => this.emit({ ready: true }));
  }
  emit(data: WorkerReply) {
    if (!this.terminated) this.onmessage?.({ data } as MessageEvent<WorkerReply>);
  }
  postMessage(request: WorkerRequest) {
    this.requests.push(request);
    const output = this.answer(request);
    if (output !== undefined) queueMicrotask(() => this.emit({ id: request.id, output }));
  }
  terminate() {
    this.terminated = true;
  }
}

const echo = (request: WorkerRequest) => ({ echoed: (request.input as { latex: string }).latex });
const setup = (answer: (r: WorkerRequest) => unknown, timeout = 30) => {
  FakeWorker.all = [];
  return new MathClient(() => new FakeWorker(answer), timeout);
};

describe("MathClient", () => {
  it("answers in order and remembers answers", async () => {
    const client = setup(echo);
    const results = await Promise.all([
      client.request("a", "parse", { latex: "1" }),
      client.request("b", "parse", { latex: "2" }),
    ]);
    expect(results).toEqual([{ echoed: "1" }, { echoed: "2" }]);
    await client.request("c", "parse", { latex: "1" });
    expect(FakeWorker.all[0]!.requests).toHaveLength(2);
    expect(client.peek("parse", { latex: "2" })).toEqual({ echoed: "2" });
  });

  it("ends a stuck worker and carries on with a new one", async () => {
    const client = setup((r) => (r.input as { latex: string }).latex === "stuck" ? undefined : echo(r));
    const stuck = client.request("a", "parse", { latex: "stuck" });
    const next = client.request("b", "parse", { latex: "fine" });
    expect(await stuck).toMatchObject({ issue: { code: "too-long" } });
    expect(await next).toEqual({ echoed: "fine" });
    expect(FakeWorker.all.map((w) => w.terminated)).toEqual([true, false]);
  });

  it("skips requests the same owner has replaced", async () => {
    const client = setup(echo);
    for (const latex of ["x", "x^", "x^2"]) void client.request("a", "parse", { latex });
    await client.request("b", "parse", { latex: "last" });
    expect(FakeWorker.all[0]!.requests.map((r) => (r.input as { latex: string }).latex)).toEqual(["x^2", "last"]);
  });

  it("reports a worker that fails to load, and retries on the next request", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    const client = new MathClient(() => {
      if (broken) throw new Error("no workers");
      return new FakeWorker(echo);
    }, 30);
    expect(await client.request("a", "parse", { latex: "1" })).toMatchObject({ issue: { code: "unavailable" } });
    broken = false;
    expect(await client.request("a", "parse", { latex: "1" })).toEqual({ echoed: "1" });
  });
});
