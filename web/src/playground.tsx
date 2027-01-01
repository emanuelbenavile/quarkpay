import { type ComponentProps, useRef, useState, useSyncExternalStore } from "react";
import { KINDS, type Kind } from "../../protocol/request.ts";
import { readyToPay, stepNow, watchStep } from "./account.ts";
import { Ask } from "./ask.tsx";
import type { OpenChannel } from "./buyer.ts";
import { Call } from "./call.tsx";
import { KIND_NAMES } from "./catalog.ts";
import { Tabs } from "./code.tsx";
import type { Provider } from "./data.ts";
import type { Money } from "./funds.tsx";
import type { Guest } from "./guest.ts";
import type { Wallet } from "./network.ts";

type Payer = Pick<ComponentProps<typeof Call>, "wallet" | "provider" | "prepare" | "preparing" | "balance" | "onMoved">;

/** The models that write, and every other service, by what they deliver. */
function Desk(payer: Payer) {
  const { models, services } = payer.provider;
  // The deposits live here, so that going from one kind to another does not forget them.
  const channels = useRef<OpenChannel[]>([]);
  const [kind, setKind] = useState<Kind>(() => asked(services));
  const [outside, setOutside] = useState(false);
  const mine = services.filter((one) => one.kind === kind);
  const kinds = KINDS.filter((one) => one === "text" || services.some((service) => service.kind === one));
  const ask = kind === "text" && !(outside && mine.length);
  return (
    <>
      <div className="kinds">
        <Tabs label="What to buy" value={kind} onChange={setKind} tabs={kinds.map((value) => ({ value, title: KIND_NAMES[value] }))} />
        {kind === "text" && mine.length > 0 && (
          <span className="choice">
            <button type="button" aria-pressed={!outside} onClick={() => setOutside(false)}>{models.length} open models</button>
            <button type="button" aria-pressed={outside} onClick={() => setOutside(true)}>{mine.length} from other sellers</button>
          </span>
        )}
      </div>
      {ask
        ? <Ask {...payer} channels={channels.current} lang="en" desk />
        : <Call key={kind} {...payer} channels={channels.current} services={mine} />}
    </>
  );
}

/** The kind in the address, so that other pages can link to it. */
function asked(services: Provider["services"]): Kind {
  const wanted = new URLSearchParams(location.search).get("kind");
  return services.find(({ kind }) => kind === wanted)?.kind ?? "text";
}

export function Playground({ provider, wallet, money }: { provider: Provider; wallet: Wallet; money: Money }) {
  return (
    <>
      <Desk wallet={wallet} provider={provider} balance={money.balance ?? (money.balance === null ? 0n : undefined)} onMoved={money.look} />
      <p className="note">
        Your wallet signs twice per deposit: to open it, and to take back what you did not use. In between, a key that lives in this page
        signs each request and one payment per block, and it can never spend more than your deposit. Reloading the page forgets that key.
      </p>
    </>
  );
}

const STEPS = {
  account: "Step 1 of 2: creating your test account on Stellar. Both steps take about 20 seconds.",
  money: "Step 2 of 2: adding 1 test USDC",
};

/** Without signing in: the account is lent by the page, and made when somebody asks the first question. */
export function GuestPlayground({ provider, guest }: { provider: Provider; guest: Guest }) {
  const step = useSyncExternalStore(watchStep, stepNow);
  const prepare = async (needed: bigint) => {
    const ready = await readyToPay(needed);
    void guest.look();
    return ready;
  };
  return (
    <>
      <Desk
        wallet={guest.wallet} balance={guest.balance} onMoved={guest.look} provider={provider}
        prepare={prepare} preparing={step ? STEPS[step] : "Looking at your test account"}
      />
      <p className="note">This account lives in your browser and its money is not real. The payments are real transactions on Stellar testnet.</p>
    </>
  );
}
