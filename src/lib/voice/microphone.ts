import { problem, type SpeechProblem } from "./provider";

export interface Microphone {
  sampleRate: number;
  close(): void;
}
export interface MicrophoneEvents {
  onAudio(samples: Float32Array): void;
  /** It was unplugged, or taken away by the browser. */
  onLost(): void;
}
export type OpenMicrophone = (events: MicrophoneEvents) => Promise<Microphone>;

/** Opens the microphone, for which the browser asks the person the first time. Rejects with a SpeechProblem. */
export const openMicrophone: OpenMicrophone = async (events) => {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") throw problem("unsupported");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (error) {
    throw problemFrom(error);
  }
  const context = new AudioContext();
  let isOpen = true;
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    // Stopping the tracks is what turns the microphone, and the browser's own light, off.
    for (const track of stream.getTracks()) track.stop();
    void context.close();
  };
  try {
    await context.audioWorklet.addModule("/microphone-worklet.js");
    if (context.state === "suspended") await context.resume();
    const node = new AudioWorkletNode(context, "mathlab-microphone", { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (isOpen) events.onAudio(data);
    };
    context.createMediaStreamSource(stream).connect(node);
  } catch (error) {
    close();
    console.error("The microphone could not be read", error);
    throw problem("failed");
  }
  for (const track of stream.getAudioTracks()) {
    track.addEventListener("ended", () => {
      if (!isOpen) return;
      close();
      events.onLost();
    });
  }
  return { sampleRate: context.sampleRate, close };
};

export function problemFrom(error: unknown): SpeechProblem {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return problem("blocked");
  if (name === "NotFoundError" || name === "OverconstrainedError") return problem("no-microphone");
  if (name === "NotReadableError") return problem("no-microphone", "The microphone couldn’t be used. Another app may be using it.");
  return problem("failed");
}
