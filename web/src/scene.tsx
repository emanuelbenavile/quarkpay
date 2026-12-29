import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Q_BOTTOM, Q_TOP } from "./brand.tsx";
import { type Lang, TEXTS } from "./copy.ts";
import { CapIcon, KeyIcon, ReturnIcon, star } from "./icons.tsx";
import { useMatch } from "./media.ts";
import { Answer, Question, useClock, useSeen } from "./tokens.tsx";

// The two halves of a closed block, 74 wide and 140 high.
const TOP = "M-37 0V-33A37 37 0 0 1 37-33V0Z";
const BOTTOM = "M-37 0V33A37 37 0 0 0 37 33V0Z";
const ICONS = [<CapIcon />, <KeyIcon />, <ReturnIcon />];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const c = clamp(v); return c < 0.5 ? 4 * c ** 3 : 1 - (2 - 2 * c) ** 3 / 2; };
const mix = (from: number, to: number, v: number) => from + (to - from) * v;
/** How much of the stretch from `from` to `to` has been scrolled. */
const span = (at: number, from: number, to: number) => clamp((at - from) / (to - from));
type Color = readonly [number, number, number];
const blend = (from: Color, to: Color, v: number) => `rgb(${from.map((c, i) => Math.round(mix(c, to[i]!, v))).join(" ")})`;
const LILAC: Color = [241, 201, 254], PLUM: Color = [138, 63, 170], WHITE: Color = [255, 255, 255];

/**
 * How far the page has scrolled through a tall section whose first child stays on screen, from 0 to 1.
 * It follows the scroll both ways, a little behind it, so a mouse wheel does not make the drawing jump.
 */
function useProgress(still: boolean) {
  const ref = useRef<HTMLElement>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (still) return;
    const section = ref.current!, stage = section.firstElementChild as HTMLElement;
    const goal = () => clamp(-section.getBoundingClientRect().top / (section.offsetHeight - stage.offsetHeight));
    let now = goal(), frame = 0;
    setAt(now);
    const step = () => {
      const gap = goal() - now;
      now = Math.abs(gap) < 0.0005 ? goal() : now + gap * 0.2;
      setAt(now);
      frame = now === goal() ? 0 : requestAnimationFrame(step);
    };
    const wake = () => { frame ||= requestAnimationFrame(step); };
    addEventListener("scroll", wake, { passive: true });
    addEventListener("resize", wake);
    return () => { cancelAnimationFrame(frame); removeEventListener("scroll", wake); removeEventListener("resize", wake); };
  }, [still]);
  return { ref, at: still ? 1 : at };
}

const useStill = () => useMatch("(prefers-reduced-motion: reduce)");

/**
 * The way AI is paid today, as a question, and our answer. It plays by itself, once, as soon as it shows up:
 * nobody can stop halfway and take the question for our promise. The scroll then delivers the answer, one word
 * at a time, as the tokens of a reply, while the old way leaves.
 */
export function PayAndPray({ lang }: { lang: Lang }) {
  const { lines, answer, text } = TEXTS[lang].pray;
  const still = useStill();
  const { ref: section, at } = useProgress(still);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref, 0.2);
  const [started, setStarted] = useState(false);
  useEffect(() => { if (seen) setStarted(true); }, [seen]);
  const now = useClock(started, 2300, still);
  const open = ease(span(now, 1300, 2000));
  const shown = ease(span(now, 1600, 2300));
  const words = answer.split(" ");
  const away = still ? 0 : ease(span(at, 0.05, 0.5));
  return (
    <section className="tall pray" ref={section}>
      <div className="stage" ref={ref}>
        <h2 className="lines">
          {lines.map((line, i) => {
            const struck = ease(span(now, 350 + i * 400, 800 + i * 400));
            return (
              <span key={line} style={{ transform: `translateY(${(i ? 1 : -1) * open * (21 + 14 * away)}svh) scale(${1 - 0.5 * open})`, opacity: 1 - away, color: `rgb(255 255 255 / ${1 - 0.45 * struck})` }}>
                <s>{line}<i style={{ width: `${104 * struck}%`, opacity: struck ? 1 : 0 }} /></s>{" "}
              </span>
            );
          })}
        </h2>
        <div className="answer" data-calm style={{ opacity: shown, transform: `scale(${0.86 + 0.14 * shown + 0.06 * away})` }}>
          <p>
            {words.map((word, i) => {
              const paid = span(at, 0.12 + (i * 0.66) / words.length, 0.12 + ((i + 1) * 0.66) / words.length);
              return <span key={word}><b data-word={word} style={{ "--paid": paid } as CSSProperties}>{word}</b>{" "}</span>;
            })}
          </p>
          <p>{text}</p>
        </div>
      </div>
    </section>
  );
}

/** The points of a path, evenly spread, so that one shape can turn into another. */
function points(d: string, count = 120) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  const length = path.getTotalLength();
  return Array.from({ length: count }, (_, i) => { const { x, y } = path.getPointAtLength((length * i) / count); return [x, y] as const; });
}
let shapes: { from: ReturnType<typeof points>; to: ReturnType<typeof points> }[] | undefined;
/** Half a block on its way to being half of the Q. */
function half(which: 0 | 1, v: number) {
  if (v <= 0) return which ? BOTTOM : TOP;
  if (v >= 1) return which ? Q_BOTTOM : Q_TOP;
  shapes ??= [{ from: points(TOP), to: points(Q_TOP) }, { from: points(BOTTOM), to: points(Q_BOTTOM) }];
  const { from, to } = shapes[which]!;
  return `M${from.map(([x, y], i) => `${mix(x, to[i]![0], v).toFixed(1)} ${mix(y, to[i]![1], v).toFixed(1)}`).join("L")}Z`;
}

/** Where the drawing puts things. A phone gets a narrower one, so its letters stay readable. */
const WIDE = {
  w: 640, h: 576, bar: 56, text: 21, sum: 29, pad: 28, bill: 444, answer: 23,
  coins: [[292, 128], [205, 212], [150, 122], [62, 216], [40, 118]], coin: 36,
  cap: { x: 482, y: 272, k: 0.95, card: 312 }, pay: { x: 520, y: 184, k: 0.54, card: 134 }, card: [318, 100],
  xs: [120, 320, 520], y: 350, block: 1, q: { y: 250, k: 2.9 }, home: [[78, 170], [562, 320]],
};
const NARROW: typeof WIDE = {
  w: 400, h: 520, bar: 48, text: 17, sum: 19, pad: 18, bill: 402, answer: 15.5,
  coins: [[196, 118], [130, 186], [98, 104], [38, 184], [28, 102]], coin: 25,
  cap: { x: 318, y: 236, k: 0.84, card: 268 }, pay: { x: 334, y: 146, k: 0.5, card: 104 }, card: [212, 82],
  xs: [66, 200, 334], y: 312, block: 0.92, q: { y: 222, k: 2.2 }, home: [[44, 150], [356, 290]],
};
const COINS = [0, 1, 2, 3, 4], PAID = 3;
const PAY_AT = 0.27, PAY_EVERY = 0.14;
/** Between two coins kept in the contract. */
const GAP = 45;
/** The rows of dots of a block. */
const PITCH = 8.6, ROWS = Array.from({ length: 17 }, (_, i) => (i - 8) * PITCH);

type Point = readonly [x: number, y: number];
/** A coin only goes through the mouth of the contract: it jumps there and drops, or comes up and jumps out. */
function jump(v: number, out: Point, mouth: Point, inside: Point): Point {
  if (v > 0.6) return [inside[0], mix(mouth[1], inside[1], ease((v - 0.6) / 0.4))];
  const t = v / 0.6;
  return [mix(out[0], mouth[0], t), mix(out[1], mouth[1], t) - 4 * t * (1 - t) * 34];
}

/** A coin with the star of the brand. It turns by getting thinner. */
const Coin = ({ x, y, size, turn }: { x: number; y: number; size: number; turn: number }) => {
  const wide = Math.cos(turn * Math.PI * 2);
  return (
    <g transform={`translate(${x} ${y}) scale(${size * Math.max(0.14, Math.abs(wide))} ${size})`}>
      <circle r="1" fill="url(#coin)" /><circle className="face" r=".78" /><path className="shine" d={star(0.6, 0.1)} />
    </g>
  );
};

/** A piece of the answer. Its dots are the ones of the background, and they grow from the bottom until they touch. */
const Block = ({ paid }: { paid: number }) => (
  <>
    <rect className="glass" x="-37" y="-70" width="74" height="140" rx="37" />
    <g clipPath="url(#block)">
      {ROWS.map((y) => {
        const full = ease((mix(-100, 100, paid) + y) / 50 + 0.5);
        return <path key={y} d={`M${-4 * PITCH} ${y}H${4 * PITCH + 0.1}`} stroke={blend(PLUM, LILAC, full)} strokeWidth={PITCH * mix(0.46, 1.6, full)} strokeLinecap="round" strokeDasharray={`0 ${PITCH}`} />;
      })}
    </g>
    <path className="gleam" d="M-25-38A25 25 0 0 1-9-59" opacity={mix(0.5, 0.9, paid)} />
  </>
);

/** One purchase, told by the scroll: the cap goes in, each coin opens a block, and what was not used comes back. */
export function HowItWorks({ lang }: { lang: Lang }) {
  const t = TEXTS[lang], s = t.story;
  const still = useStill();
  const { ref, at } = useProgress(still);
  const g = useMatch("(max-width: 640px) and (orientation: portrait)") ? NARROW : WIDE;
  const middle = g.w / 2;
  const step = at < 0.2 ? 0 : at < 0.69 ? 1 : 2;
  const usdc = (cents: number) => `${(cents / 100).toFixed(2).replace(".", lang === "en" ? "." : ",")}`;

  // The contract is big while it fills up. Then it steps aside for the blocks, and it leaves once it is empty.
  const aside = ease(span(at, 0.2, 0.26)), gone = ease(span(at, 0.8, 0.85));
  const shut = ease(span(at, 0.17, 0.2)) * (1 - ease(span(at, 0.25, 0.27)));
  const vx = mix(g.cap.x, g.pay.x, aside), vy = mix(g.cap.y, g.pay.y, aside), vk = mix(g.cap.k, g.pay.k, aside);
  const card = mix(g.cap.card, g.pay.card, aside);
  const mouth: Point = [vx, vy - 178 * vk];
  const kept = (i: number): Point => [vx, vy + (2 - i) * GAP * vk];

  const enter = (i: number) => span(at, 0.01 + i * 0.022, 0.08 + i * 0.022);
  const pay = (i: number) => span(at, PAY_AT + i * PAY_EVERY, PAY_AT + i * PAY_EVERY + 0.06);
  const paid = (i: number) => ease(span(at, PAY_AT + i * PAY_EVERY + 0.052, PAY_AT + i * PAY_EVERY + 0.1));
  const leave = (i: number) => span(at, 0.71 + (1 - i) * 0.02, 0.79 + (1 - i) * 0.02);
  const spent = [0, 1, 2].filter((i) => paid(i) > 0.4).length;
  const back = [0, 1].filter((i) => leave(i) > 0.4).length;
  const held = COINS.filter((i) => enter(i) > 0.9).length - [0, 1, 2].filter((i) => pay(i) > 0.4).length - back;
  const gather = ease(span(at, 0.8, 0.87)), turn = ease(span(at, 0.85, 0.94));

  return (
    <section className="tall story" id="how" ref={ref}>
      <div className="stage" data-calm>
        <div className="tell">
          <h2>{t.how}</h2>
          <ol>
            {t.steps.map(({ title, text }, i) => (
              <li key={title} className={i === step || still ? "now" : undefined}>
                {ICONS[i]}
                <div><h3>{title}</h3><p>{text}</p></div>
              </li>
            ))}
          </ol>
        </div>
        <svg viewBox={`0 0 ${g.w} ${g.h}`} role="img" aria-label={s.scene} style={{ fontSize: g.text }}>
          <defs>
            <linearGradient id="coin" x2="1" y2="1"><stop stopColor="#fbe9ff" /><stop offset="1" stopColor="#cf93ec" /></linearGradient>
            <linearGradient id="tube"><stop stopColor="#8d5fb0" stopOpacity=".6" /><stop offset=".3" stopColor="#1b1038" stopOpacity=".82" /><stop offset=".75" stopColor="#1b1038" stopOpacity=".82" /><stop offset="1" stopColor="#8d5fb0" stopOpacity=".5" /></linearGradient>
            <linearGradient id="ring"><stop stopColor="#c9b8e0" /><stop offset=".3" stopColor="#fff" /><stop offset="1" stopColor="#b79fd4" /></linearGradient>
            <clipPath id="block"><rect x="-37" y="-70" width="74" height="140" rx="37" /></clipPath>
          </defs>
          <Question text={s.question} right={g.w} size={g.text} height={g.bar} still={still} />

          {gone < 1 && (
            <g opacity={1 - gone}>
              <rect className="ground" y={card} width={g.card[0]} height={g.card[1]} rx="28" />
              <text className="start" x={g.pad} y={card + g.card[1]! * 0.38}>{s.contract}</text>
              <text className="start sum" x={g.pad} y={card + g.card[1]! * 0.77} style={{ fontSize: g.sum }}>{s.held} {usdc(held)} USDC</text>
              <rect className="tube" x={vx - 50 * vk} y={vy - 150 * vk} width={100 * vk} height={300 * vk} rx={50 * vk} fill="url(#tube)" />
            </g>
          )}

          {turn === 0 ? g.xs.map((x, i) => {
            const rise = ease(span(at, 0.2 + i * 0.012, 0.25 + i * 0.012));
            return rise > 0 && (
              <g key={x} transform={`translate(${mix(x, middle, gather)} ${mix(g.y, g.q.y, gather) + 40 * (1 - rise)}) scale(${g.block})`} opacity={rise}>
                <g className="float" style={{ animationDelay: `${-i * 1.1}s` }}><Block paid={paid(i)} /></g>
              </g>
            );
          }) : (
            <g transform={`translate(${middle} ${g.q.y}) scale(${mix(g.block, g.q.k, turn)})`} fill={blend(LILAC, WHITE, turn)}>
              <path d={half(0, turn)} /><path d={half(1, turn)} />
            </g>
          )}

          {COINS.map((i) => {
            // The last ones in are the first ones out.
            const pays = COINS.length - 1 - i, spends = pays < PAID, wait = g.coins[i]! as unknown as Point;
            const small = 23 * vk, gone = spends ? pay(pays) : leave(i), e = enter(i);
            let spot = jump(e, wait, mouth, kept(i)), size = mix(g.coin, small, e), spin = e * 1.5;
            if (gone > 0) {
              const to: Point = spends ? [g.xs[pays]!, g.y - 30 * g.block] : g.home[i]! as unknown as Point;
              spot = jump(1 - gone, to, mouth, kept(i));
              size = spends ? mix(small, g.coin * 0.75, clamp(gone * 2)) * (1 - ease(span(gone, 0.82, 1))) : mix(small, g.coin * 1.15, gone);
              spin = gone * 2;
            }
            return size > 0.1 && (
              <g key={i} className={e === 0 || gone === 1 ? "float" : undefined} style={{ animationDelay: `${-i * 0.9}s` }}>
                <Coin x={spot[0]} y={spot[1]} size={size} turn={spin} />
              </g>
            );
          })}

          {gone < 1 && (
            <g transform={`translate(${vx} ${vy}) scale(${vk})`} opacity={1 - gone}>
              <path className="gleam" d="M-35-88V84" opacity=".55" />
              {[-112 - 26 * (1 - shut), 112].map((y, i) => (
                <g key={i} transform={`translate(0 ${y})`}>
                  <rect x="-59" y="-13" width="118" height="26" rx="8" fill="url(#ring)" />
                  <rect className="seal" x="-59" y="-2" width="118" height="4" opacity={i ? 1 : mix(0.35, 1, shut)} />
                </g>
              ))}
            </g>
          )}

          <rect className="ground" y={g.bill} width={g.w} height={g.h - g.bill} rx="28" />
          <Answer words={s.words} open={spent} left={g.pad} y={g.bill + (g.h - g.bill) * 0.31} size={g.answer} still={still} />
          <path className="rule" d={`M${g.pad} ${g.bill + (g.h - g.bill) * 0.56}H${g.w - g.pad}`} />
          <text className="start" x={g.pad} y={g.h - 21}>{step === 2 ? s.paid : s.spent} <tspan className="cash">{usdc(spent)}</tspan> USDC</text>
          <text className="end" x={g.w - g.pad} y={g.h - 21} opacity={ease(span(at, 0.75, 0.79))}>{s.back} <tspan className="cash">{usdc(back)}</tspan> USDC</text>
        </svg>
      </div>
    </section>
  );
}
