import type { IconProps } from './types';

export function CardIcon({ size = 16, className }: IconProps) {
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
    <rect x={"2"} y={"5"} width={"20"} height={"14"} rx={"3"} data-part="body" />
    <path d={"M2 10h20"} data-part="stripe" />
    <circle cx={"7"} cy={"15"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
