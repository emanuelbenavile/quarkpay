import type { ReactNode } from "react";
import { Copy } from "./copy-button.tsx";

/** Enough to read JavaScript, Python, JSON and a terminal. What it does not know stays as it is. */
const TOKENS = /(?<note>(?<=^|\s)(?:\/\/|#).*)|(?<key>"[^"\n]*"(?=\s*:))|(?<text>"(?:[^"\\\n]|\\.)*"|'[^']*'|https?:\/\/\S+)|(?<word>\b(?:import|from|const|await|for|of|in|new|true|false|True|False|null|print|curl|npx|npm|git|cd)\b)|(?<flag>(?<=\s)--?[a-zA-Z][\w-]*)|(?<count>\b\d+(?:\.\d+)?\b)/gm;

function paint(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(TOKENS)) {
    const kind = Object.entries(match.groups!).find(([, found]) => found !== undefined)![0];
    parts.push(text.slice(from, match.index), <span key={match.index} className={kind}>{match[0]}</span>);
    from = match.index + match[0].length;
  }
  return [...parts, text.slice(from)];
}

export interface File {
  /** What it is: the name of a file, or the terminal. */
  name: string;
  text: string;
  /** Lines with one of these stand out. */
  changed?: string[];
  /** It is for reading, so its lines wrap. */
  prose?: boolean;
  /** Without it there is nothing to copy yet. */
  copy?: boolean;
}

/** One file or several, as an editor shows them. */
export function Code({ files, tabs, children }: { files: File[]; tabs?: ReactNode; children?: ReactNode }) {
  return (
    <div className="editor">
      {tabs}
      {files.map(({ name, text, changed = [], prose, copy = true }) => (
        <section key={name} aria-label={name}>
          <header><span>{name}</span>{copy && <Copy text={text} name={`Copy ${name}`} />}</header>
          <pre tabIndex={0} className={prose ? "prose" : name === "Terminal" ? "command" : undefined}><code>
            {prose || changed.length === 0 ? (prose ? text : paint(text)) : text.split("\n").map((line, index) => (
              <span key={index} className={changed.some((part) => line.includes(part)) ? "line changed" : "line"}>{paint(line)}{"\n"}</span>
            ))}
          </code></pre>
        </section>
      ))}
      {children}
    </div>
  );
}

export interface Tab<T extends string> { value: T; title: string; mark?: string }

export function Tabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: Tab<T>[]; value: T; onChange: (next: T) => void }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {tabs.map(({ value: one, title, mark }) => (
        <button key={one} type="button" aria-pressed={one === value} onClick={() => onChange(one)}>{mark && <i aria-hidden="true">{mark}</i>}{title}</button>
      ))}
    </div>
  );
}
