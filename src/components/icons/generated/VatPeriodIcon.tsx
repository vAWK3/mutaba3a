import type { IconProps } from './types';

export function VatPeriodIcon({ size = 16, className }: IconProps) {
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
    <g data-part="grid">
      <path d={"M6 5h12a3 3 0 0 1 3 3v7l-6 6H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z"} />
      <path d={"M3 10h18"} />
    </g>
    <path d={"M8 3v4M16 3v4"} data-part="binding" />
    <path d={"M15 21v-3a3 3 0 0 1 3-3h3"} data-part="fold" />
    <circle cx={"8.5"} cy={"15.5"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
