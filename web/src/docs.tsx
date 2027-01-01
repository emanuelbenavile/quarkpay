import { type ReactNode, useEffect, useState } from "react";
import example from "../../scripts/first-answer.ts?raw";
import { Backdrop } from "./backdrop.tsx";
import { Bar } from "./bar.tsx";
import { Code } from "./code.tsx";
import { getJson, links, type Provider } from "./data.ts";
import { explain } from "./errors.ts";
import { Reference } from "./reference.tsx";
import { useSection } from "./router.tsx";
import { blocksFor, choose, count, priceOf, type Setup, SetupPanel, SetupProject, setupOf, stepsOf, useChoices } from "./setup.tsx";

const EXAMPLE = `${links.code}/blob/main/scripts/first-answer.ts`;

const SECTIONS = [
  ["start", "Quick start"],
  ["services", "Images, voice and more"],
  ["endpoints", "API reference"],
  ["flow", "Build your own client"],
  ["errors", "Errors"],
  ["contract", "The contract"],
  ["costs", "What it costs"],
  ["mpp", "QuarkPay or MPP"],
  ["limits", "Limits"],
] as const;

const ERRORS = [
  ["400", "Something is missing or out of range in the body.", "The message says what it expected."],
  ["404", "The address does not exist, or the anchor is not valid.", "Check the anchor that came with your quote."],
  ["409", "The quote already has a channel, the question is old, the last block is not paid, that block is not written yet, or there is no time left to collect the payment before the deadline.", "If the body has unpaid, pay for that block and ask again. If not, ask for a new quote. A voucher that gets a 409 is not kept: that block is not read or paid."],
  ["422", "The quote was changed, the question or the voucher is not signed by the buyer, or the channel does not match the quote.", "Open the channel with exactly the values of the quote."],
  ["429", "Over 300 requests or 10 questions in a minute.", "Wait a minute."],
  ["502", "Stellar did not answer.", "Try again. Your deposit stays in the contract."],
  ["503", "The free AI quota of the day is used up, or there is no room to collect another payment by that deadline.", "The quota comes back at 00:00 UTC. For the other, try again in a few minutes."],
] as const;

const FUNCTIONS = [
  ["open(terms)", "Buyer", "Locks the price of every block and returns the id of the channel."],
  ["claim(id, blocks, signature, key)", "Provider", "Pays for all the new blocks in one transaction, only if the key is right. The key becomes public."],
  ["recover(id)", "Buyer", "From the deadline on, returns what the provider did not collect."],
  ["get(id)", "Anyone", "The terms, the blocks paid and the last key published."],
  ["voucher_message(id, blocks)", "Anyone", "The exact bytes that a voucher signs."],
] as const;

const CONTRACT_ERRORS = [
  "ChannelNotFound", "InvalidPrice", "InvalidBlocks", "InvalidDeadline", "DepositOverflow", "NothingToClaim",
  "OverCap", "Expired", "NotExpired", "WrongKey", "ChannelExists",
];

/** Averages of the testnet events in /channels on December 30, 2026, with XLM at $0.11. */
const FEES = [
  ["Open", "Buyer", "0.0133 XLM", "$0.0015"],
  ["Claim", "Provider", "0.0010 XLM", "$0.0001"],
  ["Recover, if something is left", "Buyer", "0.0009 XLM", "$0.0001"],
  ["Whole channel", "", "0.0151 XLM", "$0.0017"],
] as const;

/** Of a whole channel, in dollars. */
const CHANNEL_FEE = 0.0017;

/** What the fees weigh with the price and the cap of this setup. */
function sharesOf({ model, cap }: Setup): string[][] {
  const most = blocksFor(cap, model);
  return [...new Set([1, 5, 20, most])].filter((blocks) => blocks <= most).sort((a, b) => a - b).map((blocks) => {
    const paid = (Number(priceOf(model)) * blocks) / 1e7;
    return [count(blocks), `${paid.toLocaleString("en-US", { maximumFractionDigits: 7 })} USDC`, `${((CHANNEL_FEE / paid) * 100).toLocaleString("en-US", { maximumSignificantDigits: 2 })}%`];
  });
}

const COMPARISON = [
  ["Use it when", "You already trust the provider.", "You do not know the provider."],
  ["To collect, the provider needs", "Your signature.", "Your signature and the key that opens what you paid for."],
  ["If you sign and nothing comes", "The provider can still collect that voucher.", "It can only collect by publishing the key, and you open the block with it."],
  ["What it sells", "Any API.", "Any API with one answer per call, and AI text in blocks."],
  ["Adding money to an open channel", "Yes.", "No, you open another."],
  ["Getting the rest back", "When the provider closes, or after a waiting period if it does not.", "After the deadline."],
  ["Integration", "A shared protocol with its own SDK.", "A local endpoint in the OpenAI format, or our HTTP API."],
] as const;

const LIMITS = [
  ["What a chat can send", "Text, with or without streaming. Not tools, images, audio or JSON mode."],
  ["If a block does not open", "Your app gets an error and nothing more is signed. What you did not use comes back when the deposit expires."],
  ["Quality", "The contract proves that the key is right, not that the text is. If a block is wrong, stop signing: you lose that block, not the deposit."],
  ["The result of a call", "An image or a translation is one block, so a bad one is paid in full. A call that fails is never paid."],
  ["The size of a block", "Up to 100 tokens. The last one is usually shorter and costs the same."],
  ["Privacy", "The provider reads your question, as with any AI API. A key published on Stellar opens its block and the ones before it for anyone who has the locked text."],
  ["Testnet", "Everything here runs with test money, and the contract has not been audited."],
] as const;

const curl = (service: string, input: Record<string, string>, file?: string) =>
  `curl http://localhost:4020/call/${service} \\\n  -H "content-type: application/json" \\\n  -d '${JSON.stringify(input)}'${file ? ` -o ${file}` : ""}`;

export function Docs() {
  const choices = useChoices();
  const [provider, setProvider] = useState<Provider>();
  const [error, setError] = useState<unknown>();
  useEffect(() => { getJson<Provider>("/provider").then(setProvider, setError); }, []);
  useSection(provider !== undefined);
  const setup = provider && setupOf(choices, provider);
  const waiting = <p>{error === undefined ? "Reading the prices…" : explain(error, "en")}</p>;
  useEffect(() => { document.documentElement.lang = "en"; }, []);
  return (
    <div className="landing docs">
      <Backdrop />
      <Bar lang="en" />
      <main>
        <header className="intro" data-calm>
          <h1>{choices.id ? `Docs for ${choices.name}` : "Pay only for what arrives"}</h1>
          <p>{setup ? `${setup.model.name}, up to ${setup.cap} USDC per run. No API key.` : "No account and no API key."}</p>
        </header>
        <div className="sheet guide">
          <nav aria-label="On this page">
            <ul>{SECTIONS.map(([id, name]) => <li key={id}><a href={`#${id}`}>{name}</a></li>)}</ul>
            <a href={links.code} target="_blank" rel="noreferrer">Source on GitHub</a>
          </nav>
          <div>
            <Section id="start">
              {setup ? stepsOf(setup).map(({ title, file }) => <div key={file.name}><h3>{title}</h3><Code files={[file]} /></div>) : waiting}
            </Section>
            <Section id="services">
              <p>The program of the quick start also calls the services that are not a chat. The answer comes as the service sent it, and <code>x-quarkpay-paid</code> says what it cost. If the call fails, you get an error and pay 0 USDC.</p>
              <Code files={[
                { name: "Image", text: curl("flux-1-schnell", { prompt: "A quiet harbor at dawn" }, "harbor.jpg") },
                { name: "Voice", text: curl("aura-2", { text: "You only pay for what arrives.", language: "english" }, "voice.mp3") },
                { name: "Translation", text: curl("m2m100", { text: "You only pay for what arrives.", from: "english", to: "spanish" }) },
                { name: "Web page", text: curl("read-page", { url: "https://example.com" }) },
                { name: "One that fails", text: curl("read-page", { url: "https://example.com/broken" }) },
              ]} />
              {provider && <Table plain head={["Service", "What it does", "Sold by", "USDC per call"]} rows={provider.services.map(({ id, about, by, price_per_block }) => [id, about, by ?? "QuarkPay", String(Number(price_per_block) / 1e7)])} />}
              <h3>Sell your own API</h3>
              <p>Publish it in the <a href="/console/services">console</a>: describe it, prove that the domain is yours and set a price. A contract made for you sends you 98% of each sale and 2% to QuarkPay. Your API has to answer with text or JSON.</p>
            </Section>
            <Section id="endpoints">{setup ? <Reference provider={provider} setup={setup} /> : waiting}</Section>
            <Section id="flow">
              <p>One file that opens the channel, checks each key and pays block by block. <a href={EXAMPLE} target="_blank" rel="noreferrer">Open it on GitHub</a></p>
              <Code files={[
                { name: "Terminal", text: `git clone ${links.code}\ncd quarkpay && npm install\nnode scripts/first-answer.ts "What is a payment channel?"` },
                { name: "first-answer.ts", text: setup ? example.trim().replace("models[0].id", `"${setup.model.id}"`) : example.trim(), changed: setup && [`"${setup.model.id}"`] },
              ]} />
              <h3>If a key does not arrive</h3>
              <p>The provider can only collect by publishing the key in the contract. Read it with <code>get(id)</code>: if <code>claimed_blocks</code> covers your block, hash <code>last_key</code> once for each block after yours. If it never collects, <code>recover(id)</code> returns the money after the deadline.</p>
            </Section>
            <Section id="errors">
              <p>Every error is <code>{`{"error": "…"}`}</code> with one of these statuses.</p>
              <Table head={["Status", "What happened", "What to do"]} rows={ERRORS} />
              <p>If an answer stops halfway, its last line carries an <code>error</code>. The blocks that did arrive can still be paid for and opened.</p>
            </Section>
            <Section id="contract">
              <p>One contract holds every deposit. It has no owner and nobody can change it.</p>
              <Table head={["Function", "Who calls it", "What it does"]} rows={FUNCTIONS} />
              <p>It publishes three events: <code>opened</code>, <code>key_revealed</code> and <code>recovered</code>. A channel can have up to 1,000 blocks and last up to 7 days.</p>
              <h3>Contract errors</h3>
              <ol className="codes">{CONTRACT_ERRORS.map((name, i) => <li key={name}><span>{i + 1}</span><code>{name}</code></li>)}</ol>
            </Section>
            <Section id="costs">
              <p>Opening a block has no network fee. The fees are for the channel, however many blocks or questions it covers:</p>
              <Table plain head={["Transaction", "Who pays", "Average fee", "In dollars"]} rows={FEES} />
              {setup && <><p>With {setup.model.name} and up to {setup.cap} USDC:</p><Table plain head={["Blocks paid", "Paid for the AI", "Fees, as a share of that"]} rows={sharesOf(setup)} /></>}
              <p>Averages of 636 testnet transactions, read on December 30, 2026, with XLM at $0.11. Mainnet fees can be different.</p>
            </Section>
            <Section id="mpp">
              <p>An <a href="https://github.com/stellar-experimental/one-way-channel" target="_blank" rel="noreferrer">MPP session</a> also takes one deposit and one signed voucher at a time, with few transactions. Choose by how much you trust the provider:</p>
              <Table plain head={["", "MPP session", "QuarkPay"]} rows={COMPARISON} />
              <p>MPP does more and is simpler for the provider, which does not have to lock anything. QuarkPay adds one thing: the contract does not pay without the key. Neither contract is audited.</p>
            </Section>
            <Section id="limits">
              <dl>{LIMITS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
            </Section>
          </div>
          {setup && (
            <aside>
              <SetupPanel setup={setup} provider={provider} onChange={(next) => choose({ ...choices, ...next })}><SetupProject {...choices} /></SetupPanel>
            </aside>
          )}
        </div>
      </main>
    </div>
  );
}

function Section({ id, children }: { id: typeof SECTIONS[number][0]; children: ReactNode }) {
  return <section id={id}><h2>{SECTIONS.find(([key]) => key === id)![1]}</h2>{children}</section>;
}

/** The first column is code, as it names a request or a function, unless the table is plain. */
function Table({ head, rows, plain }: { head: string[]; rows: readonly (readonly string[])[]; plain?: boolean }) {
  return (
    <table className={plain ? "plain" : undefined}>
      <thead><tr>{head.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{rows.map(([first, ...rest]) => (
        <tr key={first}><th scope="row">{plain ? first : <code>{first}</code>}</th>{rest.map((text, i) => <td key={i} data-label={head[i + 1]}>{text}</td>)}</tr>
      ))}</tbody>
    </table>
  );
}
