import type { IconProps } from './types';

export function TableIcon({ size = 16, className }: IconProps) {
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
    <rect x={"4"} y={"4.5"} width={"16"} height={"15"} rx={"2.5"} data-part="frame" />
    <path d={"M4 10h16"} data-part="header-rule" />
    <path d={"M10 10v9.5"} data-part="column-rule" />
    <circle cx={"7"} cy={"7.25"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
