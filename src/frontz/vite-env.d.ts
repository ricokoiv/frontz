/// <reference types="vite/client" />

/** When this build was made. */
declare const __VERSION__: number;

interface Window {
  /** Missing until it has loaded, and for good with an ad blocker. */
  umami?: { track(event: string, data: Record<string, unknown>): unknown };
}
