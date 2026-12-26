/**
 * MediaPipe finds hands on this computer, but its library also reports usage
 * figures to Google and offers no way to turn that off. MathLab promises that
 * nothing about hand tracking leaves the computer, so inside the tracking
 * worker only MathLab's own files can be fetched. The library treats a refused
 * report as a lost connection and stops trying.
 */
export function localOnly(fetch: typeof globalThis.fetch, origin: string): typeof globalThis.fetch {
  return (input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    const isLocal = new URL(address, origin).origin === origin;
    return isLocal ? fetch(input, init) : Promise.reject(new TypeError("Hand tracking may not contact other sites"));
  };
}
