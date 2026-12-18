import type { IconProps } from './types';

export function PriceListRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M 17 8.5 h -5 M 17 12 h -4 M 17 15.5 h -5"} data-part="lines" />
    <path d={"M 8 8.5 h -1.5 M 8 12 h -1.5"} data-part="stubs" />
    <circle cx={"7.2"} cy={"15.5"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
