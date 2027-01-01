import { productOf } from "./catalog.ts";
import { type ReactNode, useEffect, useState } from "react";
import type { Terms } from "../../protocol/channel.ts";
import { toHex } from "../../protocol/hex.ts";
import type { Checked, PaymentRecord } from "./check.ts";
import { Copy } from "./copy-button.tsx";
import { amount, blocksOf, claimTxOf, links, modelOf, type Snapshot, short } from "./data.ts";
import { explain } from "./errors.ts";
import { Link } from "./router.tsx";
import { useRuns } from "./runs.ts";

const RETRY_MS = 5_000;
const RETRIES = 6;

/** The record that the provider keeps. `null` when it has none. */
function useRecord(id: string, asOf: number | undefined): { record: PaymentRecord | null | undefined; error: unknown } {
  const [record, setRecord] = useState<PaymentRecord | null>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    // A payment made seconds ago can take a moment to be known.
    const load = async (tries: number) => {
      try {
        const response = await fetch(`/payments/${id}`);
        if (stopped) return;
        if (!response.ok && response.status !== 404) throw new Error(`The server answered ${response.status}`);
        const found = response.ok ? ((await response.json()) as PaymentRecord) : null;
        if (stopped) return;
        setRecord((before) => found ?? before ?? null);
        setError(undefined);
        if (!found && tries > 1) timer = setTimeout(load, RETRY_MS, tries - 1);
      } catch (reason) {
        if (!stopped) setError(reason);
      }
    };
    void load(asOf === undefined ? RETRIES : 1);
    return () => { stopped = true; clearTimeout(timer); };
  }, [id, asOf]);
  return { record, error };
}

/** The terms in the contract, read from Stellar by this browser. */
function useTerms(id: string, openTx: string | undefined): { terms: Terms | undefined; error: unknown } {
  const [terms, setTerms] = useState<Terms>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (terms) return;
    let stopped = false;
    import("./check.ts").then(({ termsOf }) => termsOf(id, openTx)).then(
      (found) => { if (!stopped) { setTerms(found); setError(undefined); } },
      (reason: unknown) => { if (!stopped) setError(reason); },
    );
    return () => { stopped = true; };
  }, [id, openTx, terms]);
  return { terms, error };
}

const all = (values: boolean[]) => values.every(Boolean);

function verdict({ keys, signatures, terms }: Checked, anchor: string): string {
  const wrong = [
    !all(keys) && "A key doesn’t lead to the number in the contract.",
    !all(signatures) && "A signature isn’t valid for this payment.",
    !terms && "The provider’s record doesn’t match what the contract says.",
  ].filter(Boolean);
  if (wrong.length) return wrong.join(" ");
  const number = `${short(anchor)}, the number in the contract`;
  const hashed = keys.length === 1 ? `key 1 once. It gives ${number}`
    : keys.length === 2 ? `key 1 once and key 2 twice. Both give ${number}`
    : keys.length === 3 ? `key 1 once, key 2 twice and key 3 three times. All of them give ${number}`
    : `each key as many times as the number of its block. All of them give ${number}`;
  return `Your browser hashed ${hashed}. The signatures are valid too.`;
}

function Value({ text, name }: { text: string; name: string }) {
  return <span className="value"><code title={text}>{short(text)}</code><Copy text={text} name={name} /></span>;
}

/** How one answer was paid. Anyone with the link can read it and check it. */
export function Payment({ id, snapshot, children }: { id: string; snapshot: Snapshot | undefined; children: ReactNode }) {
  const channel = snapshot?.channels.find((one) => one.id === id);
  const { record, error } = useRecord(id, snapshot?.asOf);
  const { terms, error: unread } = useTerms(id, channel?.openTx);
  const questions = useRuns().filter((run) => run.channel === id && run.text).toReversed();
  const [checked, setChecked] = useState<Checked>();
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState<unknown>();

  const blocks = record?.blocks ?? [];
  const price = record ? BigInt(record.price_per_block) : channel?.price;
  const opened = blocks.at(-1)?.block ?? (channel ? blocksOf(channel) : 0);
  const maxBlocks = record?.max_blocks ?? channel?.maxBlocks ?? 0;
  const model = snapshot && (record ? productOf(snapshot.provider, record.model)?.name ?? record.model
    : channel && modelOf(channel, snapshot.provider)?.name);
  const provider = record?.provider ?? channel?.provider;
  const claim = channel?.claims.at(-1);
  // More blocks can arrive after a check, and those are not checked yet.
  const result = checked?.keys.length === blocks.length ? checked : undefined;

  const check = async () => {
    setChecking(true);
    setFailed(undefined);
    try {
      const { checkPayment, termsOf } = await import("./check.ts");
      setChecked(await checkPayment(record!, terms ?? await termsOf(id, channel?.openTx), id));
    } catch (reason) {
      setFailed(reason);
    }
    setChecking(false);
  };

  return (
    <>
      <header>
        <div>
          <Link href="/console/payments">All payments</Link>
          <h1>Payment {id.slice(0, 4)}</h1>
          {provider && <p>{model && `${model}, sold by `}{!model && "Sold by "}<a href={links.account(provider)} title={provider}>{short(provider)}</a></p>}
        </div>
        {blocks.length > 0 && <button type="button" className="button second" disabled={checking} onClick={check}>{checking ? "Checking…" : "Check every key"}</button>}
      </header>
      {children}
      {error !== undefined && <p className="notice" role="alert">{explain(error, "en")}</p>}
      {price === undefined ? error === undefined && (
        <p className="notice">{record === null && snapshot ? "There is no payment at this address. If it was just made, it shows up in a few seconds." : "Looking for this payment…"}</p>
      ) : (
        <>
          <dl className="figures">
            <div><dt>Paid</dt><dd><strong>{amount(price * BigInt(opened), 7)}</strong><span>USDC</span></dd>
              <dd className="note">{claim
                ? <><a href={links.tx(claim.tx)} target="_blank" rel="noreferrer">Collected on Stellar</a>{claim.blocks < opened && `, ${claim.blocks} of ${opened} blocks`}</>
                : "Not collected yet"}</dd></div>
            <div><dt>Blocks opened</dt><dd><strong>{opened}</strong></dd><dd className="note">Of {maxBlocks} at most</dd></div>
            <div><dt>Deposit</dt><dd><strong>{amount(price * BigInt(maxBlocks), 7)}</strong><span>USDC</span></dd>
              <dd className="note">{channel ? <a href={links.tx(channel.openTx)} target="_blank" rel="noreferrer">See it on Stellar</a> : "In the contract"}</dd></div>
            <div><dt>Number in the contract</dt><dd><strong title={terms && toHex(terms.anchor)}>{terms ? short(toHex(terms.anchor)) : "…"}</strong></dd>
              <dd className="note">{terms ? "Read from Stellar by your browser" : unread !== undefined ? "Stellar did not show it" : "Reading Stellar"}</dd></div>
          </dl>
          {questions.length > 0 && (
            <section className="panel">
              <div className="panel-head"><h2>{questions.length > 1 ? "Your questions" : "Your question"}</h2></div>
              {questions.map(({ question, text }) => <p key={question ?? 0} className="asked">{text}</p>)}
              <p className="note">Only this browser has {questions.length > 1 ? "them" : "it"}. The link to this page doesn’t show {questions.length > 1 ? "them" : "it"}.</p>
            </section>
          )}
          <section className="panel">
            {blocks.length ? (
              <>
                <div className="scroll">
                  <table>
                    <thead><tr><th>Block</th><th>You signed</th><th>Your signature</th><th>Key you got</th><th>Result</th><th>Collected in</th></tr></thead>
                    <tbody>
                      {blocks.map(({ block, signature, key }, i) => {
                        const tx = claimTxOf(channel, block);
                        const fine = result && result.keys[i] && result.signatures[i];
                        return (
                          <tr key={block}>
                            <td>{block}</td>
                            <td>{amount(price * BigInt(block), 7)} USDC</td>
                            <td><Value text={signature} name={`Copy signature ${block}`} /></td>
                            <td><Value text={key} name={`Copy key ${block}`} /></td>
                            <td className={result && (fine ? "matches" : "differs")}>{result ? (fine ? "Matches" : "Doesn’t match") : "Opened"}</td>
                            <td>{tx ? <a href={links.tx(tx)} target="_blank" rel="noreferrer" aria-label={`Block ${block} on Stellar`}>{short(tx)}</a> : "Not yet"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="note" role="status">
                  {failed !== undefined ? `Nothing was checked. ${explain(failed, "en")}`
                    : result && terms ? verdict(result, toHex(terms.anchor))
                    : "Each signature covers the total so far. Each key opened one block."}
                </p>
              </>
            ) : (
              <p className="nothing">{record === undefined ? "Reading the blocks…"
                : opened ? "The detail of each block was not kept for this payment. The totals come from Stellar."
                : "No block has been paid here yet."}</p>
            )}
          </section>
        </>
      )}
    </>
  );
}
