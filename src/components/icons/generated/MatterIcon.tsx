import type { IconProps } from './types';

export function MatterIcon({ size = 16, className }: IconProps) {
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
    <path d={"M3 7V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2"} data-part="tab" />
    <path d={"M3 9h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"} data-part="body" />
    <circle cx={"12"} cy={"14.5"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
