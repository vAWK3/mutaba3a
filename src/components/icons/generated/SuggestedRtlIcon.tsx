import type { IconProps } from './types';

export function SuggestedRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M6 5.5h5a5 5 0 0 1 5 5v3"} data-part="mark" />
    <path d={"M18.5 12 16 14.5 13.5 12"} data-part="head" />
    <circle cx={"16"} cy={"19"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
