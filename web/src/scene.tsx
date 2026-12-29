import { useEffect, useRef, useState } from "react";
import { Q_BOTTOM, Q_TOP } from "./brand.tsx";
import { type Lang, TEXTS } from "./copy.ts";
import { CapIcon, KeyIcon, ReturnIcon, star } from "./icons.tsx";
import { useMatch } from "./media.ts";

const TOP = "M-60-2V-34A26 26 0 0 1-34-60H34A26 26 0 0 1 60-34V-2H35Q5-7 0-37Q-5-7-35-2Z";
const BOTTOM = "M-60 2V34A26 26 0 0 0-34 60H34A26 26 0 0 0 60 34V2H35Q5 7 0 37Q-5 7-35 2Z";
const ICONS = [<CapIcon />, <KeyIcon />, <ReturnIcon />];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const c = clamp(v); return c < 0.5 ? 4 * c ** 3 : 1 - (2 - 2 * c) ** 3 / 2; };
const mix = (from: number, to: number, v: number) => from + (to - from) * v;
/** How much of the stretch from `from` to `to` has been scrolled. */
const span = (at: number, from: number, to: number) => clamp((at - from) / (to - from));
/** From a locked block to an open one. */
const tint = (v: number) => `rgb(${[mix(58, 255, v), mix(34, 255, v), mix(94, 255, v)].map(Math.round).join(" ")})`;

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

/** The way AI is paid today, struck out by the scroll. The two lines then part like a block and leave ours. */
export function PayAndPray({ lang }: { lang: Lang }) {
  const { lines, answer, text } = TEXTS[lang].pray;
  const { ref, at } = useProgress(useStill());
  const open = ease(span(at, 0.52, 0.78));
  const shown = ease(span(at, 0.62, 0.82));
  return (
    <section className="tall pray" ref={ref}>
      <div className="stage">
        <h2 className="lines">
          {lines.map((line, i) => {
            const struck = ease(span(at, 0.08 + i * 0.21, 0.27 + i * 0.21));
            return (
              <span key={line} style={{ transform: `translateY(${(i ? 1 : -1) * open * 21}svh) scale(${1 - 0.5 * open})`, color: `rgb(255 255 255 / ${1 - 0.45 * struck})` }}>
                <s>{line}<i style={{ width: `${104 * struck}%`, opacity: struck ? 1 : 0 }} /></s>{" "}
              </span>
            );
          })}
        </h2>
        <div className="answer" data-calm style={{ opacity: shown, transform: `scale(${0.86 + 0.14 * shown})` }}>
          <p>{answer}</p>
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

const CIPHER = "x7#k0&f9%a3@e5$";
/** A word on its way from the encrypted text to the real one, letter by letter. */
const decode = (word: string, v: number, seed: number) =>
  [...word].map((letter, i) => (i < v * word.length || letter === " " ? letter : CIPHER[(i * 5 + seed * 7 + Math.floor(v * 24)) % CIPHER.length])).join("");

/** Where the drawing puts things. A phone gets a narrower one, so its letters stay readable. */
const WIDE = { w: 640, h: 560, bubble: 400, xs: [106, 320, 534], y: 222, k: 1.4, word: 27, q: 2, answer: 370, card: 400, coin: 104, pad: 32, text: 21, sum: 30 };
const NARROW = { w: 400, h: 520, bubble: 290, xs: [66, 200, 334], y: 200, k: 1.05, word: 20, q: 1.6, answer: 322, card: 352, coin: 66, pad: 22, text: 17, sum: 23 };
const COINS = [0, 1, 2, 3, 4], PAID = 3;
const PAY_AT = 0.22, PAY_EVERY = 0.15;

/** One purchase, told by the scroll: the cap goes in, each coin opens a block, and what was not used comes back. */
export function HowItWorks({ lang }: { lang: Lang }) {
  const t = TEXTS[lang], s = t.story;
  const still = useStill();
  const { ref, at } = useProgress(still);
  const g = useMatch("(max-width: 640px) and (orientation: portrait)") ? NARROW : WIDE;
  const middle = g.w / 2;
  const step = at < 0.2 ? 0 : at < 0.69 ? 1 : 2;
  const usdc = (cents: number) => `${(cents / 100).toFixed(2).replace(".", lang === "en" ? "." : ",")}`;

  const slot = (i: number) => g.pad + g.coin / 2 + (i * (g.w - 2 * g.pad - g.coin)) / 4;
  const row = g.card + 82;
  const home = (i: number) => g.w - g.coin / 2 - (4 - i) * (g.coin + 8);
  const arrived = COINS.filter((i) => at > 0.06 + i * 0.025).length;
  const spent = [0, 1, 2].filter((i) => at > PAY_AT + i * PAY_EVERY + 0.05).length;
  const back = ease(span(at, 0.7, 0.79));
  const close = ease(span(at, 0.77, 0.83)), gather = ease(span(at, 0.8, 0.88)), turn = ease(span(at, 0.85, 0.94));
  const told = ease(span(at, 0.91, 0.96));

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
          <rect className="ground" x={g.w - g.bubble} width={g.bubble} height="56" rx="28" />
          <text className="said" x={g.w - g.bubble / 2} y="35">{s.question}</text>

          {g.xs.map((x, i) => {
            const t0 = at - PAY_AT - i * PAY_EVERY;
            const open = ease(span(t0, 0.05, 0.09)) * (1 - close);
            const seen = ease(span(t0, 0.05, 0.09));
            const flat = 1 - 0.5 * open;
            const size = mix(g.k, g.q, gather);
            return (
              <g key={x} transform={`translate(${mix(x, middle, gather)} ${g.y})`}>
                <path d={half(0, turn)} fill={tint(seen)} transform={`translate(0 ${-30 * open * size}) scale(${size} ${size * flat})`} />
                <path d={half(1, turn)} fill={tint(seen)} transform={`translate(0 ${30 * open * size}) scale(${size} ${size * flat})`} />
                <text className="word" y={g.word * 0.34} fontSize={g.word} opacity={clamp(open * 2 - 1)}>{decode(s.words[i]!, span(t0, 0.07, 0.13), i)}</text>
              </g>
            );
          })}
          <text className="said" x={middle} y={g.answer} fontSize={g.word} opacity={told}>{s.words.join(" ")}.</text>

          <rect className="ground" y={g.card} width={g.w} height={g.h - g.card} rx="32" />
          <text className="start" x={g.pad} y={g.card + 38}>{s.contract}</text>
          <text className="end" x={g.w - g.pad} y={g.card + 38}>{s.held} {usdc((arrived - spent) * (at < 0.72 ? 1 : 0))} USDC</text>
          <text className="start sum" x={g.pad} y={g.h - 20} fontSize={g.sum}>{at < 0.72 ? s.spent : s.paid} {usdc(spent)} USDC</text>
          <text className="end" x={g.w - g.pad} y={g.h - 20} opacity={back}>{s.back} {usdc(2)}</text>

          {COINS.map((i) => {
            const pays = i < PAID;
            const t0 = at - PAY_AT - i * PAY_EVERY;
            const enter = ease(span(at, 0.01 + i * 0.025, 0.09 + i * 0.025));
            const lift = pays ? ease(span(t0, 0, 0.05)) : 0;
            const shape = pays ? ease(span(t0, 0.02, 0.05)) : 0;
            const away = pays ? lift : back;
            const x = mix(mix(home(i), slot(i), enter), pays ? g.xs[i]! : home(i), away);
            const y = mix(mix(86, row, enter), pays ? g.y : 86, away);
            return (
              <g key={i}>
                <rect className="slot" x={slot(i) - g.coin / 2} y={row - 18} width={g.coin} height="36" rx="18" />
                <g transform={`translate(${x} ${y})`} opacity={pays ? 1 - span(t0, 0.06, 0.08) : 1}>
                  <rect className="coin" x={-g.coin / 2} y="-18" width={g.coin} height="36" rx="18" transform={`scale(${1 - shape})`} />
                  <text className="price" y="6" opacity={1 - shape}>{usdc(1)}</text>
                  <path className="coin" d={star(38, 6)} transform={`scale(${shape * g.k})`} />
                </g>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
