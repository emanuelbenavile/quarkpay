import { type ReactNode, useId } from "react";

/** The four-pointed star between the halves of the Q. In every drawing it is the key. */
export const star = (r: number, c = Math.round(r / 0.07) / 100) =>
  `M0-${r}Q${c}-${c} ${r} 0Q${c} ${c} 0 ${r}Q-${c} ${c}-${r} 0Q-${c}-${c} 0-${r}Z`;

/** `holes` are cut out of the drawing, so the tile shows through them. */
function Icon({ children, holes }: { children: ReactNode; holes?: ReactNode }) {
  const id = useId();
  return (
    <span className="icon" aria-hidden="true">
      <svg viewBox="-48 -48 96 96">
        {holes && <mask id={id}><path fill="#fff" d="M-48-48H48V48H-48Z" />{holes}</mask>}
        <g mask={holes ? `url(#${id})` : undefined}>{children}</g>
      </svg>
    </span>
  );
}

const Star = ({ r, x = 0, y = 0 }: { r: number; x?: number; y?: number }) => <path d={star(r)} transform={`translate(${x} ${y})`} />;

export const CapIcon = () => (
  <Icon holes={<Star r={26} />}>
    <path className="white" opacity=".32" d="M-26-40H26A14 14 0 0 1 40-26V-2H-40V-26A14 14 0 0 1-26-40Z" />
    <path className="lilac" d="M-40 2H40V26A14 14 0 0 1 26 40H-26A14 14 0 0 1-40 26Z" />
  </Icon>
);

export const KeyIcon = () => (
  <Icon holes={<Star r={18} x={-18} />}>
    <circle className="lilac" cx="-18" r="27" />
    <path className="white" d="M11-6H40A5 5 0 0 1 45-1V20H34V7H27V16H16V7H11Z" />
  </Icon>
);

export const ReturnIcon = () => (
  <Icon>
    <path fill="none" stroke="#fff" strokeWidth="13" strokeLinecap="round" d="M-12 34H10A24 24 0 0 0 10-14H-20" />
    <path className="white" d="M-14-38V10L-44-14Z" />
    <path className="lilac" d={star(12)} transform="translate(8 10)" />
  </Icon>
);

export const BlockIcon = () => (
  <Icon holes={<><path d="M-48-2H48V2H-48Z" /><Star r={28} /></>}>
    <rect className="white" x="-40" y="-40" width="80" height="80" rx="18" />
  </Icon>
);

export const ReceiptIcon = () => (
  <Icon holes={<><Star r={18} y={-16} /><rect x="-18" y="12" width="36" height="6" rx="3" /></>}>
    <path className="white" d="M-20-44H20A12 12 0 0 1 32-32V42L21.4 34L10.7 42L0 34L-10.7 42L-21.4 34L-32 42V-32A12 12 0 0 1-20-44Z" />
  </Icon>
);

export const VoucherIcon = () => (
  <Icon holes={<Star r={20} />}>
    <path className="white" d="M-32-30H32A12 12 0 0 1 44-18V-9A9 9 0 0 0 44 9V18A12 12 0 0 1 32 30H-32A12 12 0 0 1-44 18V9A9 9 0 0 0-44-9V-18A12 12 0 0 1-32-30Z" />
  </Icon>
);
