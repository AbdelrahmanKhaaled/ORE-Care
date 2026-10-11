import { useSyncExternalStore } from "react";

let now = 0;

function subscribe(onTick: () => void) {
  now = Date.now();
  const id = setInterval(() => {
    now = Date.now();
    onTick();
  }, 1000);
  return () => clearInterval(id);
}

function getSnapshot() {
  if (!now) now = Date.now();
  return now;
}

/** Wall clock that re-renders once a second, for countdowns. Returns 0 during server render. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, () => 0);
}
