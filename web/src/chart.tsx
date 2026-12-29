import { useEffect, useRef, useState } from "react";

export interface Series { name: string; color: string }
export interface Bar { label: string; title: string; values: number[] }

const HEIGHT = 232;
const LEFT = 36;
const BOTTOM = 26;
const TOP = 10;

/** Stacked columns. `values` follow the order of `series`. */
export function StackedBars({ series, bars, unit }: { series: Series[]; bars: Bar[]; unit: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number>();

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const total = (bar: Bar) => bar.values.reduce((a, b) => a + b, 0);
  const step = niceStep(Math.max(1, ...bars.map(total)) / 4);
  const top = Math.max(step, Math.ceil(Math.max(...bars.map(total)) / step) * step);
  const plot = HEIGHT - TOP - BOTTOM;
  const y = (value: number) => TOP + plot * (1 - value / top);
  const slot = (width - LEFT) / bars.length;
  const thick = Math.min(24, slot * 0.7);
  const every = Math.ceil(56 / slot);
  const shown = active === undefined ? undefined : bars[active];

  return (
    <div className="chart" ref={box}>
      <svg width={width} height={HEIGHT} role="img" aria-label={`${unit} over time. The same numbers are in the table below.`}>
        {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((value) => (
          <g key={value}>
            <line x1={LEFT} x2={width} y1={y(value)} y2={y(value)} className={value ? "grid" : "baseline"} />
            <text x={LEFT - 8} y={y(value) + 4} textAnchor="end">{value}</text>
          </g>
        ))}
        {bars.map((bar, i) => {
          const x = LEFT + slot * i + (slot - thick) / 2;
          let below = 0;
          const last = bar.values.findLastIndex((value) => value > 0);
          return (
            <g key={bar.title} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(undefined)}>
              <rect x={LEFT + slot * i} y={TOP} width={slot} height={plot} className={active === i ? "slot active" : "slot"} />
              {bar.values.map((value, s) => {
                if (!value) return null;
                const bottom = y(below) - (below ? 2 : 0);
                below += value;
                return <path key={s} d={column(x, y(below), thick, bottom, s === last ? 4 : 0)} fill={series[s]!.color} />;
              })}
              {(bars.length - 1 - i) % every === 0 && <text x={x + thick / 2} y={HEIGHT - 8} textAnchor="middle">{bar.label}</text>}
            </g>
          );
        })}
      </svg>
      {shown && (
        <div className="tooltip" style={{ left: Math.min(Math.max(LEFT + slot * (active! + 0.5), 90), width - 90) }}>
          <strong>{shown.title}</strong>
          {series.map(({ name, color }, s) => (
            <span key={name}><i style={{ background: color }} />{name}<b>{shown.values[s]}</b></span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Legend({ series }: { series: Series[] }) {
  return <ul className="legend">{series.map(({ name, color }) => <li key={name}><i style={{ background: color }} />{name}</li>)}</ul>;
}

function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  return ([1, 2, 5, 10].find((n) => n * power >= rough) ?? 10) * power;
}

/** A column with a flat base and rounded top corners. */
function column(x: number, top: number, width: number, bottom: number, round: number): string {
  const r = Math.min(round, width / 2, Math.max(0, bottom - top));
  return `M${x} ${bottom}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${bottom}Z`;
}
