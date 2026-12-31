import { SamplerCore, handovers, type SampleRequest } from "./sampler-core";

/** Runs the sampler away from the page, so that a hard curve never holds up typing or dragging. */
const scope = self as unknown as { postMessage(message: unknown, transfer: ArrayBuffer[]): void; onmessage: ((event: MessageEvent<SampleRequest>) => void) | null };

// Messages waiting to be read are only read once a task ends. A channel ends it without the delay a timer has.
const channel = new MessageChannel();
const waiting: (() => void)[] = [];
channel.port1.onmessage = () => waiting.shift()?.();
const pause = () => new Promise<void>((resolve) => {
  waiting.push(resolve);
  channel.port2.postMessage(null);
});

const core = new SamplerCore((reply) => scope.postMessage(reply, handovers(reply)), pause);
scope.onmessage = ({ data }) => void core.handle(data);
scope.postMessage({ kind: "ready" }, []);
