import type { IconProps } from './types';

export function PhotoIcon({ size = 16, className }: IconProps) {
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
    <rect x={"3"} y={"5"} width={"18"} height={"14"} rx={"3"} data-part="frame" />
    <path d={"M3.5 16.5l4.8-4.3a1.2 1.2 0 0 1 1.6 0l3.2 3 1.6-1.4a1.2 1.2 0 0 1 1.6 0l4.2 3.7"} data-part="hill" />
    <circle cx={"16.5"} cy={"9.5"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
