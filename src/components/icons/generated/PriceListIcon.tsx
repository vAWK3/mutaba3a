import type { IconProps } from './types';

export function PriceListIcon({ size = 16, className }: IconProps) {
  return (
    <svg
    width={size}
    height={size}
    viewBox={"0 0 24 24"}
    fill={"none"}
    stroke={"currentColor"}
    strokeWidth={2}
    strokeLinecap={"round"}
    strokeLinejoin={"round"}
    className={className}
    >
    <rect x={"3"} y={"3.5"} width={"18"} height={"17"} rx={"3.5"} data-part="card" />
    <path d={"M7 8.5h5M7 12h4M7 15.5h5"} data-part="lines" />
    <path d={"M16 8.5h1.5M16 12h1.5"} data-part="stubs" />
    <circle cx={"16.8"} cy={"15.5"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
