import { type RefObject, useEffect, useRef, useState } from "react";

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Fast at first and slow at the end, as things that settle. */
const settle = (v: number) => 1 - (1 - clamp(v)) ** 3;
const mix = (from: number, to: number, v: number) => from + (to - from) * v;

const FONT = '"Funnel Sans", system-ui, sans-serif';
let pen: CanvasRenderingContext2D | null | undefined;
const measure = (text: string, size: number) => {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * size * 0.5;
  pen.font = `600 ${size}px ${FONT}`;
  return pen.measureText(text).width;
};

/** Draws again once the font is here: the tokens are as wide as their letters. */
function useFont() {
  const [, setReady] = useState(false);
  useEffect(() => {
    let here = true;
    document.fonts.load(`600 20px ${FONT}`).then(() => { if (here) setReady(true); }, () => {});
    return () => { here = false; };
  }, []);
}

/** Milliseconds since `on` became true, up to `total`. It goes back to 0 when `on` does, and with `still` it is always over. */
export function useClock(on: boolean, total: number, still: boolean) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!on || still) { setNow(0); return; }
    const from = performance.now();
    let frame = 0;
    const step = () => {
      const past = Math.min(total, performance.now() - from);
      setNow(past);
      if (past < total) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [on, total, still]);
  return still ? total : on ? now : 0;
}

export function useSeen(ref: RefObject<Element | null>, threshold = 0.5) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setSeen(entry!.isIntersecting), { threshold });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [ref, threshold]);
  return seen;
}

/** A text in tokens: where each one is inside the sentence, and where it goes once they are apart. */
function layout(text: string, size: number, pad: number, gap: number) {
  const tokens = text.split(/(?=\s)|(?=[?.])/).map((token) => token.trim());
  const widths = tokens.map((token) => measure(token, size));
  let read = "", x = 0;
  const boxes = tokens.map((token, i) => {
    const start = text.indexOf(token, read.length);
    read = text.slice(0, start + token.length);
    const together = measure(text.slice(0, start), size) + widths[i]! / 2;
    const width = widths[i]! + 2 * pad, apart = x + width / 2;
    x += width + gap;
    return { token, start, width, together, apart };
  });
  return { boxes, sentence: measure(text, size), row: x - gap };
}

const TYPE = 32, SPLIT = 450, READ = 210;

/** The question: it gets typed, splits into tokens, and each one lights up when the AI reads it. */
export function Question({ text, right, size, height, still }: { text: string; right: number; size: number; height: number; still: boolean }) {
  useFont();
  const ref = useRef<SVGGElement>(null);
  const { boxes, sentence, row } = layout(text, size, size * 0.4, size * 0.24);
  const typed = 350 + text.length * TYPE, reads = typed + 250 + SPLIT;
  const now = useClock(useSeen(ref), reads + boxes.length * READ + 300, still);
  const letters = Math.floor((now - 350) / TYPE), split = settle((now - typed - 250) / SPLIT);
  const width = mix(sentence, row, split) + size * mix(2.4, 1.2, split), left = right - width / 2;
  return (
    <g ref={ref}>
      <rect className="ground" x={right - width} width={width} height={height} rx={height / 2} />
      {boxes.map(({ token, start, width: wide, together, apart }, i) => {
        const x = left + mix(together - sentence / 2, apart - row / 2, split), read = settle((now - reads - i * READ) / 200);
        return (
          <g key={i} transform={`translate(${x} ${height / 2})`}>
            <rect className="token" x={-wide / 2} y={-size * 0.8} width={wide} height={size * 1.6} rx={size * 0.45} opacity={split} />
            <rect className="token read" x={-wide / 2} y={-size * 0.8} width={wide} height={size * 1.6} rx={size * 0.45} opacity={read} />
            {/* It starts at its first letter, so typing does not move what is already there. */}
            <text className="start said" x={-wide / 2 + size * 0.4} y={size * 0.34} fontSize={size} style={{ fill: read > 0.5 ? "var(--night)" : undefined }}>{token.slice(0, Math.max(0, letters - start))}</text>
          </g>
        );
      })}
    </g>
  );
}

const CIPHER = "x7#k0&f9%a3@e5$";
/** A word on its way from the encrypted text to the real one, letter by letter. */
const decode = (word: string, v: number, seed: number) =>
  [...word].map((letter, i) => (i < v * word.length ? letter : CIPHER[(i * 5 + seed * 7 + Math.floor(v * 12)) % CIPHER.length])).join("");

const ARRIVE = 260;

/** What one open block says: its tokens arrive one after the other, each from its encrypted letters. Until then it is dots. */
function Piece({ boxes, row, on, size, still }: ReturnType<typeof layout> & { on: boolean; size: number; still: boolean }) {
  const now = useClock(on, 200 + boxes.length * ARRIVE + 200, still);
  return (
    <>
      <rect x="0" y={-size * 0.62} width={row} height={size * 1.24} rx={size * 0.3} fill="url(#locked)" opacity={1 - clamp(now / 250)} />
      {boxes.map(({ token, width, apart }, i) => {
        const v = settle((now - 200 - i * ARRIVE) / ARRIVE);
        return v > 0 && (
          <g key={i} transform={`translate(${apart} 0) scale(${mix(0.7, 1, v)})`} opacity={clamp(v * 3)}>
            <rect className="token read" x={-width / 2} y={-size * 0.72} width={width} height={size * 1.44} rx={size * 0.36} />
            <text className="said" y={size * 0.33} fontSize={size} style={{ fill: "var(--night)" }}>{decode(token, v, i)}</text>
          </g>
        );
      })}
    </>
  );
}

/** The answer in one line, a piece per block. The first `open` ones can be read. */
export function Answer({ words, open, left, y, size, still }: { words: string[]; open: number; left: number; y: number; size: number; still: boolean }) {
  useFont();
  const gap = size * 0.2;
  let x = left;
  return (
    <>
      <defs><pattern id="locked" width={size * 0.31} height={size * 0.31} patternUnits="userSpaceOnUse"><circle className="lock" cx={size * 0.155} cy={size * 0.155} r={size * 0.075} /></pattern></defs>
      {words.map((text, i) => {
        const made = layout(text, size, size * 0.24, gap), from = x;
        x += made.row + gap;
        return <g key={i} transform={`translate(${from} ${y})`}><Piece {...made} on={i < open} size={size} still={still} /></g>;
      })}
    </>
  );
}
