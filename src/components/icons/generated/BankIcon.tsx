import type { IconProps } from './types';

export function BankIcon({ size = 16, className }: IconProps) {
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
    <path d={"M3 10 12 4l9 6"} data-part="roof" />
    <path d={"M6.5 13.5v5M12 13.5v5M17.5 13.5v5"} data-part="columns" />
    <path d={"M3 21h18"} data-part="base" />
    <circle cx={"12"} cy={"8.6"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
