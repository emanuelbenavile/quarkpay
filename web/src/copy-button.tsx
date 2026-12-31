import { useState } from "react";

export function Copy({ text, name }: { text: string; name?: string }) {
  const [label, setLabel] = useState("Copy");
  const copy = async () => {
    // The browser can refuse, for example inside another page.
    setLabel(await navigator.clipboard.writeText(text).then(() => "Copied", () => "Could not copy"));
    setTimeout(() => setLabel("Copy"), 2_000);
  };
  return <button type="button" className="quiet" aria-label={name && label === "Copy" ? name : undefined} onClick={copy}>{label}</button>;
}
