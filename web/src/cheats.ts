import { Address, Keypair, Operation, xdr } from "@stellar/stellar-sdk";
import { openBlock, sealBlock } from "../../protocol/block.ts";
import { calls, claimArgs, ContractError, type Claim, type Terms } from "../../protocol/channel.ts";
import { toHex } from "../../protocol/hex.ts";
import { anchorOf, keyOf, newLastKey } from "../../protocol/keychain.ts";
import { signVoucher } from "../../protocol/voucher.ts";
import type { TestAccounts } from "./account.ts";
import { publishedKey, recover } from "./buyer.ts";
import type { Provider } from "./data.ts";
import { Rejected } from "./errors.ts";
import { call, footprintOf, insist, PASSPHRASE, pause, read, usdcOf, type Wallet } from "./network.ts";
import { saveRun } from "./runs.ts";

/**
 * Five ways to cheat, tried for real against the published contract. The cheater
 * is a second test account of this browser, and its answer is a fixed text.
 */
export const CHEATS = ["vanish", "keepKey", "fakeKey", "claimTwice", "otherChannel"] as const;
export type Cheat = (typeof CHEATS)[number];

export type Event =
  | { type: "opened" | "openedOther"; tx: string; amount: bigint; blocks: number }
  | { type: "opensBlock"; text: string }
  | { type: "gone" | "kept" }
  | { type: "collected"; tx: string; amount: bigint }
  | { type: "found"; text: string }
  | { type: "rejected"; tx?: string; reason: string; before: bigint; after: bigint }
  | { type: "waiting"; until: number }
  | { type: "recovered"; tx: string; amount: bigint }
  | { type: "balances"; you: Change; ai: Change };

interface Change { before: bigint; after: bigint }

const PRICE = 100_000n;
const REASONS: Partial<Record<string, string>> = Object.fromEntries(
  Object.entries(ContractError).map(([name, code]) => [String(code), name]),
);

interface Sale { id: Uint8Array; terms: Terms; lastKey: Uint8Array; session: Keypair; tx: string }

async function openSale({ buyer, cheater }: TestAccounts, provider: Provider, blocks: number, seconds: number, session = Keypair.random()): Promise<Sale> {
  const lastKey = newLastKey();
  const terms: Terms = {
    buyer: buyer.address,
    provider: cheater.address,
    token: provider.token,
    session_key: session.rawPublicKey(),
    anchor: anchorOf(lastKey, blocks),
    price_per_block: PRICE,
    max_blocks: blocks,
    deadline: BigInt(Math.floor(Date.now() / 1_000) + seconds),
  };
  const { tx, value } = await call(buyer, calls.open(provider.contract, terms));
  return { id: new Uint8Array(value as Uint8Array), terms, lastKey, session, tx };
}

/** The same call `calls.claim` makes, with the permission of the account that sends it. */
function signedClaim(contract: string, claim: Claim): xdr.Operation {
  const args = claimArgs(claim);
  return Operation.invokeContractFunction({
    contract, function: "claim", args, auth: [
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
            contractAddress: new Address(contract).toScAddress(), functionName: "claim", args,
          })),
          subInvocations: [],
        }),
      }),
    ],
  });
}

/** Sends a claim that must fail and says why the contract refused it. */
async function tryToCollect(cheater: Wallet, contract: string, claim: Claim, resources: xdr.SorobanTransactionData) {
  const operation = signedClaim(contract, claim);
  const before = (await usdcOf(cheater.address)) ?? 0n;
  let reason = "";
  await read(cheater.address, calls.claim(contract, claim)).then(
    () => { throw new Error("The contract accepted a claim that it had to refuse"); },
    (error: unknown) => {
      if (!(error instanceof Rejected) || error.code === undefined) throw error;
      reason = error.code === "signature" ? "InvalidSignature" : REASONS[error.code] ?? error.message;
    },
  );
  const tx = await insist(cheater, operation, resources).then(
    () => { throw new Error("The contract accepted a claim that it had to refuse"); },
    (error: unknown) => (error instanceof Rejected ? error.tx : undefined),
  );
  return { type: "rejected" as const, tx, reason, before, after: (await usdcOf(cheater.address)) ?? 0n };
}

/** Plays the whole attempt, and compares what both accounts had before and after. */
export async function runCheat(cheat: Cheat, accounts: TestAccounts, provider: Provider, text: string, tell: (event: Event) => void): Promise<void> {
  const balances = async () => {
    const [you = 0n, ai = 0n] = await Promise.all([usdcOf(accounts.buyer.address), usdcOf(accounts.cheater.address)]);
    return { you, ai };
  };
  const before = await balances();
  await play(cheat, accounts, provider, text, tell);
  const after = await balances();
  tell({ type: "balances", you: { before: before.you, after: after.you }, ai: { before: before.ai, after: after.ai } });
}

async function play(cheat: Cheat, accounts: TestAccounts, provider: Provider, text: string, tell: (event: Event) => void): Promise<void> {
  const { buyer, cheater } = accounts;
  const { contract } = provider;
  const claimOf = ({ id, lastKey, terms, session }: Sale, channelId = id): Claim => ({
    id: channelId, blocks: 1, key: keyOf(lastKey, terms.max_blocks, 1),
    signature: signVoucher(session, PASSPHRASE, contract, id, 1),
  });
  const opened = (sale: Sale, type: "opened" | "openedOther" = "opened") => {
    tell({ type, tx: sale.tx, amount: PRICE * BigInt(sale.terms.max_blocks), blocks: sale.terms.max_blocks });
  };
  const getBack = async (sale: Sale) => {
    const until = Number(sale.terms.deadline);
    tell({ type: "waiting", until });
    await pause(Math.max(0, until * 1_000 - Date.now()) + 5_000);
    const { tx, value } = await recover(buyer, contract, toHex(sale.id));
    tell({ type: "recovered", tx, amount: BigInt(value as bigint) });
  };
  const stopped = (sale: Sale, reason: string) => saveRun({
    channel: toHex(sale.id), model: "Cheating lab", at: Math.floor(Date.now() / 1_000), keyMs: [], cheat: { name: cheat, reason },
  });

  if (cheat === "vanish") {
    const sale = await openSale(accounts, provider, 3, 40);
    opened(sale);
    const claim = claimOf(sale);
    const sealed = await sealBlock(claim.key, sale.terms.anchor, 1, text);
    tell({ type: "opensBlock", text: await openBlock(claim.key, sale.terms.anchor, 1, sealed) });
    tell({ type: "collected", ...(await call(cheater, calls.claim(contract, claim))), amount: PRICE });
    tell({ type: "gone" });
    await getBack(sale);
    stopped(sale, "Recovered");
  } else if (cheat === "keepKey") {
    const sale = await openSale(accounts, provider, 1, 120);
    opened(sale);
    const claim = claimOf(sale);
    const sealed = await sealBlock(claim.key, sale.terms.anchor, 1, text);
    tell({ type: "kept" });
    tell({ type: "collected", ...(await call(cheater, calls.claim(contract, claim))), amount: PRICE });
    // From here on it only uses what the network shows, not what the cheater knows.
    let key: Uint8Array | undefined;
    for (let tries = 0; !key && tries < 10; tries++) {
      if (tries) await pause(2_000);
      key = await publishedKey(buyer.address, contract, sale.id, 1);
    }
    if (!key) throw new Error("The network has not shown the key yet");
    tell({ type: "found", text: await openBlock(key, sale.terms.anchor, 1, sealed) });
    stopped(sale, "KeyPublished");
  } else if (cheat === "fakeKey") {
    const sale = await openSale(accounts, provider, 1, 40);
    opened(sale);
    const claim = claimOf(sale);
    const resources = await footprintOf(cheater.address, calls.claim(contract, claim));
    const refused = await tryToCollect(cheater, contract, { ...claim, key: newLastKey() }, resources);
    tell(refused);
    await getBack(sale);
    stopped(sale, refused.reason);
  } else if (cheat === "claimTwice") {
    const sale = await openSale(accounts, provider, 1, 120);
    opened(sale);
    const claim = claimOf(sale);
    const resources = await footprintOf(cheater.address, calls.claim(contract, claim));
    tell({ type: "collected", ...(await call(cheater, calls.claim(contract, claim))), amount: PRICE });
    const refused = await tryToCollect(cheater, contract, claim, resources);
    tell(refused);
    stopped(sale, refused.reason);
  } else {
    // Both channels share the session key, so the only difference is the channel.
    const paid = await openSale(accounts, provider, 1, 120);
    opened(paid);
    const sale = await openSale(accounts, provider, 1, 40, paid.session);
    opened(sale, "openedOther");
    tell({ type: "collected", ...(await call(cheater, calls.claim(contract, claimOf(paid)))), amount: PRICE });
    const resources = await footprintOf(cheater.address, calls.claim(contract, claimOf(sale)));
    const stolen = { ...claimOf(sale), signature: claimOf(paid).signature };
    const refused = await tryToCollect(cheater, contract, stolen, resources);
    tell(refused);
    await getBack(sale);
    stopped(sale, refused.reason);
  }
}
