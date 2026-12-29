import { useCallback, useSyncExternalStore } from "react";

/** Whether a media query matches, kept up to date when the window changes. */
export function useMatch(query: string): boolean {
  // The same function on every render, or React would subscribe again on each one.
  const subscribe = useCallback((changed: () => void) => {
    const list = matchMedia(query);
    list.addEventListener("change", changed);
    return () => list.removeEventListener("change", changed);
  }, [query]);
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}
