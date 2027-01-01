import { useState } from "react";
import { Code } from "./code.tsx";
import { links, type Provider } from "./data.ts";
import { blocksFor, type Setup } from "./setup.tsx";

interface Request {
  method: "GET" | "POST"; path: string; title: string; about: string;
  fields?: [name: string, about: string][];
  /** As JSON. What comes from another request is in capitals. */
  body?: string;
  /** The answer comes in lines, one for each block. */
  lines?: boolean;
  /** It works without a channel, so the page can send it. */
  free?: boolean;
}

/** Of one quote. */
const MAX_QUOTED = 100;
const SHOWN_LINES = 40;

/** The five requests that the program makes, with the model and the blocks of this setup. */
function requestsOf({ model, cap }: Setup, provider: Provider): Request[] {
  const blocks = Math.max(1, Math.min(blocksFor(cap, model), MAX_QUOTED));
  const first = Math.min(blocks, provider.max_blocks);
  return [
    { method: "GET", path: "/provider", title: "List models and prices", about: "The contract, the provider's account, the token and the price per block of each model.", free: true },
    {
      method: "POST", path: "/quotes", title: "Get a quote", about: "A signed quote, and the anchor: the hash that every key of this channel leads to.", free: true,
      fields: [["model", "One of /provider"], ["max_blocks", `1 to ${MAX_QUOTED}`], ["seconds", "120 to 3600. Optional, 900 by default"]],
      body: `{"model": "${model.id}", "max_blocks": ${blocks}}`,
    },
    {
      method: "POST", path: "/answers/ANCHOR", title: "Ask a question", about: "One line of JSON for each locked block. Each one is sent once the one before it is paid.", lines: true,
      fields: [
        ["quote", "The one that you got, unchanged"], ["channel", "Its id in the contract"], ["number", "Higher than the one of the last question"],
        ["first_block", "The one after the last you paid"], ["max_blocks", `1 to ${provider.max_blocks}`], ["messages", "As in OpenAI's format"],
        ["temperature", "0 to 2. Optional, 0.6 by default"], ["signature", "ed25519 of your session key, in hex"],
      ],
      body: `{"quote": QUOTE, "channel": CHANNEL, "number": 1, "first_block": 1, "max_blocks": ${first}, "messages": [{"role": "user", "content": "What is a payment channel?"}], "signature": SIGNATURE}`,
    },
    {
      method: "POST", path: "/answers/ANCHOR/vouchers", title: "Pay for a block", about: "The key that opens that block. A voucher is cumulative: one for block 3 also pays for 1 and 2.",
      fields: [["blocks", "How many are paid in total"], ["signature", "ed25519 of your session key, in hex"], ["last", "Optional. Nothing else of that answer is written"]],
      body: `{"blocks": 1, "signature": SIGNATURE}`,
    },
    { method: "GET", path: "/channels", title: "List channels", about: "Every channel of this contract, from its events on Stellar.", free: true },
  ];
}

const spread = (body: string) => body.replace(/^\{/, "{\n    ").replace(/\}$/, "\n  }").replace(/, (?="(?:max_blocks|channel|number|first_block|messages|signature)")/g, ",\n    ");

function codeOf({ method, path, body, lines }: Request, { way }: Setup): { name: string; text: string } {
  const url = location.origin + path;
  if (way === "javascript") {
    return { name: "JavaScript", text: `const response = await fetch("${url}"${body ? `, {\n  method: "${method}",\n  headers: { "content-type": "application/json" },\n  body: JSON.stringify(${spread(body)}),\n}` : ""});\nconsole.log(await response.${lines ? "text" : "json"}());` };
  }
  if (way === "python") {
    const sent = body ? `, json=${spread(body).replace(/\n  \}$/, "\n}")}${lines ? ", stream=True" : ""}` : "";
    return { name: "Python", text: `import requests\n\nresponse = requests.${method.toLowerCase()}("${url}"${sent})\n${lines ? "for line in response.iter_lines():\n    print(line)" : "print(response.json())"}` };
  }
  return { name: "curl", text: `curl ${url}${body ? ` \\\n  -H 'content-type: application/json' \\\n  -d '${spread(body)}'` : ""}` };
}

interface Reply { status: number; took: number; text: string; rest: number }

/** The ones that need no channel can be sent from here, and the answer is the real one. */
export function Reference({ provider, setup }: { provider: Provider; setup: Setup }) {
  const requests = requestsOf(setup, provider);
  const [chosen, setChosen] = useState(0);
  const [reply, setReply] = useState<Reply | "sending" | "failed">();
  const request = requests[chosen]!;
  const { method, path, title, about, fields, body, free } = request;

  const send = async () => {
    setReply("sending");
    const started = performance.now();
    try {
      const response = await fetch(path, { method, ...(body && { body, headers: { "content-type": "application/json" } }) });
      const lines = JSON.stringify(await response.json(), null, 2).split("\n");
      const took = Math.round(performance.now() - started);
      setReply({ status: response.status, took, text: lines.slice(0, SHOWN_LINES).join("\n"), rest: Math.max(0, lines.length - SHOWN_LINES) });
    } catch {
      setReply("failed");
    }
  };

  return (
    <div className="bench">
      <ol>
        {requests.map((one, index) => (
          <li key={one.path}>
            <button type="button" aria-pressed={index === chosen} onClick={() => { setChosen(index); setReply(undefined); }}>
              <span className="method">{one.method}</span><span><b>{one.title}</b><code>{one.path}</code></span>
            </button>
          </li>
        ))}
      </ol>
      <div>
        <div className="about">
          <p><b>{title}</b>{about}</p>
          {free ? <button type="button" className="button dark" disabled={reply === "sending"} onClick={send}>{reply === "sending" ? "Sending…" : "Send request"}</button>
            : <a href={`${links.code}/blob/main/scripts/first-answer.ts`} target="_blank" rel="noreferrer">See it in a script</a>}
        </div>
        {fields && <dl className="fields">{fields.map(([name, text]) => <div key={name}><dt><code>{name}</code></dt><dd>{text}</dd></div>)}</dl>}
        <Code files={[codeOf(request, setup), ...(typeof reply === "object" ? [{ name: "Response", text: reply.text }] : [])]}>
          {typeof reply === "object" && <p className="foot" role="status"><b data-ok={reply.status < 400 || undefined}>{reply.status}</b><span>{reply.took} ms</span>{reply.rest > 0 && <span>{reply.rest.toLocaleString("en-US")} more lines</span>}</p>}
          {reply === "failed" && <p className="foot" role="alert">The request did not arrive. Check your connection and send it again.</p>}
        </Code>
      </div>
    </div>
  );
}
