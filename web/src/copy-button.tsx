import { useState } from "react";

export function Copy({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy");
  const copy = async () => {
    // The browser can refuse, for example inside another page.
    setLabel(await navigator.clipboard.writeText(text).then(() => "Copied", () => "Could not copy"));
    setTimeout(() => setLabel("Copy"), 2_000);
  };
  return <button type="button" className="quiet" onClick={copy}>{label}</button>;
}
