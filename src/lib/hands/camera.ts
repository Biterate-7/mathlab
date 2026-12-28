import { isProblem, problem, type HandProblem } from "./problems";

/** The camera. Opened only when the person asks, and never recorded. */
export interface Camera {
  /** For the preview on the page. */
  stream: MediaStream;
  /** Calls back for each new picture until the returned function is called, with when it was taken. */
  watch(onPicture: (time: number) => void): () => void;
  /** The current picture, for the tracker. Null if there is none yet. */
  grab(): Promise<ImageBitmap | null>;
  /** Width over height. */
  aspect(): number;
  close(): void;
}
export type OpenCamera = (onLost: () => void) => Promise<Camera>;

/** Enough for the model, which looks at a much smaller copy, and light on slow computers. */
const WANTED: MediaTrackConstraints = { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } };

export function cameraSupport(): HandProblem | null {
  if (typeof window === "undefined") return problem("unsupported");
  if (!window.isSecureContext) return problem("insecure");
  if (!navigator.mediaDevices?.getUserMedia || typeof Worker === "undefined" || typeof createImageBitmap === "undefined" || typeof OffscreenCanvas === "undefined" || typeof WebAssembly === "undefined") return problem("unsupported");
  return null;
}

export type Permission = "granted" | "denied" | "prompt" | "unknown";
/** What the browser would answer, where it says. Asks the person nothing. */
export async function cameraPermission(): Promise<Permission> {
  try {
    return (await navigator.permissions.query({ name: "camera" as PermissionName })).state;
  } catch {
    // Firefox and older Safari don't tell.
    return "unknown";
  }
}

/** Asks for the camera, for which the browser asks the person. Rejects with a HandProblem. */
export const openCamera: OpenCamera = async (onLost) => {
  const missing = cameraSupport();
  if (missing) throw missing;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: WANTED, audio: false });
  } catch (error) {
    throw problemFrom(error);
  }
  let isOpen = true;
  const stops = new Set<() => void>();
  const video = document.createElement("video");
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    for (const stop of [...stops]) stop();
    // Stopping the tracks is what turns the camera, and its light, off.
    for (const track of stream.getTracks()) track.stop();
    video.pause();
    video.srcObject = null;
  };
  for (const track of stream.getVideoTracks()) {
    track.addEventListener("ended", () => {
      if (!isOpen) return;
      close();
      onLost();
    });
  }
  try {
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    close();
    console.error("The camera could not be read", error);
    throw problem("busy");
  }

  return {
    stream,
    watch(onPicture) {
      let request = 0;
      let isWatching = true;
      const byFrame = typeof video.requestVideoFrameCallback === "function";
      let shown = -1;
      const next = () => {
        if (!isWatching) return;
        // Called once for each new picture where the browser can. Elsewhere the screen's own rhythm is used, skipping repeats.
        request = byFrame
          ? video.requestVideoFrameCallback((now, { captureTime }) => {
              onPicture(takenAt(now, captureTime));
              next();
            })
          : requestAnimationFrame((now) => {
              if (video.currentTime !== shown) {
                shown = video.currentTime;
                onPicture(now);
              }
              next();
            });
      };
      const stop = () => {
        isWatching = false;
        stops.delete(stop);
        if (byFrame) video.cancelVideoFrameCallback(request);
        else cancelAnimationFrame(request);
      };
      stops.add(stop);
      next();
      return stop;
    },
    grab: async () => {
      if (!isOpen || video.readyState < 2 || video.videoWidth === 0) return null;
      try {
        return await createImageBitmap(video);
      } catch (error) {
        // Closing the camera while a picture is being copied is not a fault.
        if (!isOpen) return null;
        throw error;
      }
    },
    aspect: () => (video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 4 / 3),
    close,
  };
};

/** Not every browser says when a picture was taken, and not every camera is right about it. Then it counts as taken when it came. */
const OLDEST_MS = 400;
export const takenAt = (now: number, captured: number | undefined): number => (captured !== undefined && captured <= now && now - captured < OLDEST_MS ? captured : now);

export function problemFrom(error: unknown): HandProblem {
  if (isProblem(error)) return error;
  const name = error instanceof Error ? error.name : "";
  // Chrome gives the same error for "block" and for closing the question, and says which only in the message.
  if (name === "NotAllowedError") return problem(/dismiss/i.test((error as Error).message) ? "dismissed" : "blocked");
  if (name === "SecurityError") return problem("blocked");
  if (name === "NotFoundError" || name === "OverconstrainedError") return problem("no-camera");
  if (name === "NotReadableError" || name === "AbortError") return problem("busy");
  return problem("failed");
}
