import type { IconProps } from './types';

export function QuoteIcon({ size = 16, className }: IconProps) {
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
    <path d={"M17 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z"} data-part="sheet" />
    <path d={"M9 8.5h6M9 12.5h6"} data-part="mark" />
    <path d={"M8.5 21v1.8l2.8-1.8"} data-part="tail" />
    <circle cx={"15"} cy={"16.2"} r={"1.3"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
