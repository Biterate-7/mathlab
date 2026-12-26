/** Everything that can keep hand tracking from working, and what the person can do about it. */
export type ProblemCode = "unsupported" | "insecure" | "blocked" | "dismissed" | "no-camera" | "busy" | "lost" | "model" | "slow" | "failed";

export interface HandProblem {
  code: ProblemCode;
  message: string;
  /** Whether trying again could help without changing anything first. */
  retry: boolean;
}

const PROBLEMS: Record<ProblemCode, Omit<HandProblem, "code">> = {
  unsupported: { message: "This browser can’t track hands. A current version of Chrome, Edge, Firefox or Safari can.", retry: false },
  insecure: { message: "Browsers only allow the camera on secure pages. Open MathLab over https, or at localhost.", retry: false },
  blocked: { message: "The camera is blocked for MathLab. Allow it in the browser’s site settings, beside the address, then try again.", retry: true },
  dismissed: { message: "The browser’s question about the camera was closed without an answer.", retry: true },
  "no-camera": { message: "No camera was found. Connect one, then try again.", retry: true },
  busy: { message: "The camera couldn’t be used. Another app may be using it.", retry: true },
  lost: { message: "The camera stopped. It may have been unplugged, or taken by another app.", retry: true },
  model: { message: "The hand tracking engine couldn’t be loaded.", retry: true },
  slow: { message: "This computer can’t read hands quickly enough for smooth control, so tracking was stopped.", retry: true },
  failed: { message: "Hand tracking stopped working.", retry: true },
};
export const problem = (code: ProblemCode): HandProblem => ({ code, ...PROBLEMS[code] });
export const isProblem = (value: unknown): value is HandProblem => typeof value === "object" && value !== null && "code" in value && (value as HandProblem).code in PROBLEMS;
