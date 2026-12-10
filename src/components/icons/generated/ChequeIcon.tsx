import type { IconProps } from './types';

export function ChequeIcon({ size = 16, className }: IconProps) {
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
    <rect x={"2"} y={"6"} width={"20"} height={"12"} rx={"2.5"} data-part="body" />
    <path d={"M5.5 10h6"} data-part="amount" />
    <path d={"M8.5 15c1-2 1.9-2 2.8 0s1.8 2 2.8 0"} data-part="signature" />
    <circle cx={"17.6"} cy={"14.5"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
