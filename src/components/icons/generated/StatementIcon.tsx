import type { IconProps } from './types';

export function StatementIcon({ size = 16, className }: IconProps) {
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
    <rect x={"4"} y={"3"} width={"16"} height={"18"} rx={"2.5"} data-part="page" />
    <path d={"M4 8h16"} data-part="header" />
    <path d={"M7.5 12h5M16 12h.5M7.5 16h5"} data-part="lines" />
    <circle cx={"16.3"} cy={"16"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
