import type { FromWorker, ToWorker } from "./sampler";
import { SamplerCore, handovers } from "./sampler-core";

/** Runs the samplers of every graph on the page, away from it, so that a hard curve never holds up typing or dragging. */
const scope = self as unknown as { postMessage(message: FromWorker, transfer: ArrayBuffer[]): void; onmessage: ((event: MessageEvent<ToWorker>) => void) | null };

// Messages waiting to be read are only read once a task ends. A channel ends it without the delay a timer has.
const channel = new MessageChannel();
const waiting: (() => void)[] = [];
channel.port1.onmessage = () => waiting.shift()?.();
const pause = () => new Promise<void>((resolve) => {
  waiting.push(resolve);
  channel.port2.postMessage(null);
});

const cores = new Map<number, SamplerCore>();
scope.onmessage = ({ data: { graph, request } }) => {
  if (!request) return void cores.delete(graph);
  let core = cores.get(graph);
  if (!core) cores.set(graph, (core = new SamplerCore((reply) => scope.postMessage({ graph, reply }, handovers(reply)), pause)));
  void core.handle(request);
};
