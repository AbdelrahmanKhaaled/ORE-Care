import { useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};

/** False in the server HTML, true once hydrated: a native submit before then would bypass the handler. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
}
