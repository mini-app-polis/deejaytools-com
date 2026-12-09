/**
 * Whether the browser is on an iPhone, iPad or iPod, an iPad reporting itself
 * as a Mac included. iOS greys out files an `accept` filter does not
 * recognise, so file inputs leave it off there.
 */
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  if (ua.includes("Mac") && typeof document !== "undefined" && "ontouchend" in document) return true;
  return false;
}
