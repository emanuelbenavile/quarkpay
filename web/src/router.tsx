import { type AnchorHTMLAttributes, type MouseEvent, useEffect, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
window.addEventListener("popstate", notify);

/** `replace` leaves no way back to the address before, for the ones that moved. */
export function navigate(to: string, replace = false): void {
  history[replace ? "replaceState" : "pushState"](null, "", to);
  scrollTo(0, 0);
  notify();
}

export function usePath(): string {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => location.pathname.replace(/\/+$/, "") || "/",
  );
}

/** Goes to the section in the address. It does not exist yet when the browser looks for it, and it moves when `loaded` changes. */
export function useSection(loaded?: boolean): void {
  useEffect(() => { document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" }); }, [loaded]);
}

export function Link({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={open} {...rest} />;
}
