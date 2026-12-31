import { type ReactNode, useEffect } from "react";
import example from "../../scripts/first-answer.ts?raw";
import { Backdrop } from "./backdrop.tsx";
import { Bar } from "./bar.tsx";
import { Copy } from "./copy-button.tsx";
import { links } from "./data.ts";
import { CLIENT, PROXY } from "./snippets.ts";
import { useSection } from "./router.tsx";

const base = location.origin;
const EXAMPLE = `${links.code}/blob/main/scripts/first-answer.ts`;

const SECTIONS = [
  ["start", "Quick start"],
  ["app", "Use it from your app"],
  ["flow", "The full flow"],
  ["endpoints", "Endpoints"],
  ["errors", "Errors"],
  ["contract", "The contract"],
  ["limits", "Limits"],
] as const;

const ENDPOINTS = [
  ["GET /provider", "", "The contract, the provider's account, the token, and the models with their price per block."],
  ["POST /quotes", "model, max_blocks (1 to 100), seconds (120 to 3600, optional, 900 by default)", "A signed quote and the anchor: the hash that every key of this channel leads to."],
  ["POST /answers/:anchor", "quote, channel, number, first_block, max_blocks (1 to 20), messages, temperature (0 to 2, optional, 0.6 by default), signature", "One line of JSON for each locked block, then a last line with the number of blocks. Each block is sent once the one before it is paid."],
  ["POST /answers/:anchor/vouchers", "blocks, signature, last (optional)", "The key of that block. With last, nothing else of that answer is written."],
  ["GET /channels", "", "Every channel of this contract, from its events on Stellar."],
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

const LIMITS = [
  ["Quality", "The contract proves that the key is right, not that the text is. If a block is wrong, stop signing: you lose that block, not the deposit."],
  ["The size of a block", "Up to 100 tokens. The last one is usually shorter and costs the same."],
  ["Privacy", "The provider reads your question, as with any AI API. A key published on Stellar opens its block and the ones before it for anyone who has the locked text."],
  ["Testnet", "Everything here runs with test money, and the contract has not been audited."],
] as const;

export function Docs() {
  useSection();
  useEffect(() => { document.documentElement.lang = "en"; }, []);
  return (
    <div className="landing docs">
      <Backdrop />
      <Bar lang="en" />
      <main>
        <header className="intro" data-calm>
          <h1>Pay for AI one block at a time</h1>
          <p>No account and no API key. You lock a deposit, the answer arrives locked, and each voucher you sign opens one block.</p>
        </header>
        <div className="sheet guide">
          <nav aria-label="On this page">
            <ul>{SECTIONS.map(([id, name]) => <li key={id}><a href={`#${id}`}>{name}</a></li>)}</ul>
            <a href={links.code} target="_blank" rel="noreferrer">Source on GitHub</a>
          </nav>
          <div>
            <Section id="start">
              <p>See the models and their prices:</p>
              <Code text={`curl ${base}/provider`} />
              <p>Ask for a quote. It is free, and it fixes the price, the number of blocks and the deadline of the channel:</p>
              <Code text={`curl ${base}/quotes \\\n  -d '{"model":"llama-3.1-8b","max_blocks":4}'`} />
              <p>Buy a whole answer on testnet. The script creates an account, gets test money and pays for each block:</p>
              <Code text={`git clone ${links.code}\ncd quarkpay && npm install\nnode scripts/first-answer.ts "What is a payment channel?"`} />
            </Section>
            <Section id="app">
              <p>If your app already uses OpenAI's format, start this on your machine. The cap is the most it can spend, in test USDC:</p>
              <Code text={PROXY} />
              <p>Then change the base URL of your client. The rest of your code stays the same:</p>
              <Code text={CLIENT} />
              <p>It opens a channel for several questions, checks each key and signs one voucher per block. Your app gets plain text, block by block. If a block does not open, your app gets an error and nothing more is signed. What you do not use comes back when the deposit expires.</p>
              <p>It does not support tools, images, audio or JSON mode. <a href={`${links.code}#use-it-from-your-app`} target="_blank" rel="noreferrer">See every option</a></p>
            </Section>
            <Section id="flow">
              <p>This is that script, complete. It uses the <code>protocol</code> folder of the repository, which signs vouchers, checks keys and opens blocks.</p>
              <Code text={example.trim()} />
              <p><a href={EXAMPLE} target="_blank" rel="noreferrer">Open this file on GitHub</a></p>
              <h3>If a key does not arrive</h3>
              <p>The provider can only collect by publishing the key in the contract. Read it with <code>get(id)</code>: if <code>claimed_blocks</code> covers your block, hash <code>last_key</code> once for each block after yours and you have the key you paid for.</p>
              <p>If the provider never collects, call <code>recover(id)</code> after the deadline and the money comes back.</p>
            </Section>
            <Section id="endpoints">
              <p>Bodies and answers are JSON. An answer from the AI is a stream with one JSON value per line.</p>
              <Table head={["Request", "Body", "Returns"]} rows={ENDPOINTS} />
              <p>A voucher is cumulative: one for block 3 also pays for blocks 1 and 2. <code>signature</code> is the ed25519 signature of your session key, in hex.</p>
              <p>A channel takes several questions, one at a time. Each one has a <code>number</code> higher than the last, starts at the block after the last one paid, and is signed with the same key. <a href={`${links.code}/blob/main/protocol/question.ts`} target="_blank" rel="noreferrer">See what it signs</a></p>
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
            <Section id="limits">
              <dl>{LIMITS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
            </Section>
          </div>
        </div>
      </main>
    </div>
  );
}

function Section({ id, children }: { id: typeof SECTIONS[number][0]; children: ReactNode }) {
  return <section id={id}><h2>{SECTIONS.find(([key]) => key === id)![1]}</h2>{children}</section>;
}

function Code({ text }: { text: string }) {
  return <div className="code"><pre tabIndex={0}><code>{text}</code></pre><Copy text={text} /></div>;
}

/** The first column is code when it names a request or a function. */
function Table({ head, rows }: { head: string[]; rows: readonly (readonly string[])[] }) {
  return (
    <table>
      <thead><tr>{head.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{rows.map(([first, ...rest]) => (
        <tr key={first}><th scope="row"><code>{first}</code></th>{rest.map((text, i) => <td key={i} data-label={head[i + 1]}>{text}</td>)}</tr>
      ))}</tbody>
    </table>
  );
}
