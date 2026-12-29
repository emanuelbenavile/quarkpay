import { useEffect, useRef, useState } from "react";
import { type Lang, TEXTS } from "./copy.ts";
import { CapIcon, KeyIcon, ReturnIcon, star } from "./icons.tsx";
import { useMatch } from "./media.ts";

const TOP = "M-60-2V-34A26 26 0 0 1-34-60H34A26 26 0 0 1 60-34V-2H35Q5-7 0-37Q-5-7-35-2Z";
const BOTTOM = "M-60 2V34A26 26 0 0 0-34 60H34A26 26 0 0 0 60 34V2H35Q5 7 0 37Q-5 7-35 2Z";
const ICONS = [<CapIcon />, <KeyIcon />, <ReturnIcon />];

/** Where every part of the scene is drawn: a phone gets one block less, so the words stay readable. */
const WIDE = { width: 720, xs: [135, 285, 435, 585] };
const NARROW = { width: 440, xs: [85, 220, 355] };
const PAY_AT = 2, PAY_EVERY = 1.7;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const c = clamp(v); return c < 0.5 ? 4 * c ** 3 : 1 - (2 - 2 * c) ** 3 / 2; };
/** From a locked block to an open one. */
const tint = (v: number) => `rgb(${[[58, 255], [34, 255], [94, 255]].map(([from = 0, to = 0]) => Math.round(from + (to - from) * v)).join(" ")})`;

/** Seconds of the scene. It runs only while it is on screen and nobody paused it. */
function useSeconds(length: number, playing: boolean, still: number) {
  const [seconds, setSeconds] = useState(playing ? 0 : still);
  const ref = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: 0.3 });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !seen) return;
    let frame = 0, before = performance.now();
    const step = (now: number) => {
      // A tab that was hidden comes back with a long gap: the scene goes on from where it was.
      const gap = Math.min(now - before, 100) / 1_000;
      before = now;
      setSeconds((t) => (t + gap) % length);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, seen, length]);
  return { ref, seconds };
}

/** The key opens the block: what happens to the money and to the answer, in one drawing, over the three steps it explains. */
export function HowItWorks({ lang }: { lang: Lang }) {
  const t = TEXTS[lang];
  const { width, xs } = useMatch("(max-width: 640px)") ? NARROW : WIDE;
  const paid = xs.length - 1;
  const paidBy = PAY_AT + paid * PAY_EVERY;
  const end = paidBy + 3.4;
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const { ref, seconds } = useSeconds(end, playing, paidBy);
  const step = seconds < PAY_AT - 0.1 ? 0 : seconds < paidBy ? 1 : 2;
  const middle = width / 2;

  return (
    <>
      <figure className="scene">
        <svg ref={ref} viewBox={`0 0 ${width} 400`} role="img" aria-label={t.scene} style={{ opacity: 1 - clamp((seconds - end + 0.5) / 0.4) }}>
          <rect className="contract" x="20" y="282" width={width - 40} height="64" rx="32" />
          <text className="label" x={middle} y="378">{t.theContract}</text>
          {xs.map((home, i) => {
            const pays = i < paid;
            const t0 = seconds - PAY_AT - i * PAY_EVERY;
            const lift = pays ? ease(t0 / 0.8) : 0;
            const shape = pays ? ease((t0 - 0.35) / 0.45) : 0;
            const open = pays ? ease((t0 - 0.85) / 0.6) : 0;
            const arrive = ease((seconds - 0.2 - (paid - i) * 0.18) / 0.9);
            const leave = pays ? 0 : ease((seconds - paidBy - 0.3) / 1.1);
            const x = (-80 + (home + 80) * arrive) * (1 - leave) - 80 * leave;
            return (
              <g key={home}>
                <g transform={`translate(${home} 134)`}>
                  <path d={TOP} fill={tint(open)} transform={`translate(0 ${-26 * open}) scale(1 ${1 - 0.45 * open})`} />
                  <path d={BOTTOM} fill={tint(open)} transform={`translate(0 ${26 * open}) scale(1 ${1 - 0.45 * open})`} />
                  {pays && <text className="word" y="8" opacity={clamp((open - 0.5) * 2)}>{t.words[i]}</text>}
                </g>
                <g transform={`translate(${x} ${314 - 180 * lift})`} opacity={pays ? 1 - clamp((t0 - 0.95) / 0.3) : 1}>
                  <rect className="coin" x="-56" y="-16" width="112" height="32" rx="16" transform={`scale(${1 - shape})`} />
                  <path className="coin" d={star(35, 5)} transform={`scale(${shape})`} />
                </g>
              </g>
            );
          })}
        </svg>
        <figcaption>
          <button type="button" onClick={() => setPlaying(!playing)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d={playing ? "M3 2H6.5V14H3ZM9.5 2H13V14H9.5Z" : "M3.5 1.5V14.5L14 8Z"} /></svg>
            {playing ? t.pause : t.play}
          </button>
        </figcaption>
      </figure>
      <ol className="steps">
        {t.steps.map(({ title, text }, i) => (
          <li key={title} className={i === step ? "now" : undefined}>
            {ICONS[i]}
            <div><h3>{title}</h3><p>{text}</p></div>
          </li>
        ))}
      </ol>
    </>
  );
}
