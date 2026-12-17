import type { IconProps } from './types';

export function SuggestedIcon({ size = 16, className }: IconProps) {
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
    <path d={"M18 5.5h-5a5 5 0 0 0-5 5v3"} data-part="mark" />
    <path d={"M5.5 12 8 14.5 10.5 12"} data-part="head" />
    <circle cx={"8"} cy={"19"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
