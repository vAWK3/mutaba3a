import type { IconProps } from './types';

export function RepeatIcon({ size = 16, className }: IconProps) {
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
    <path d={"M4.5 9.3A8 8 0 0 1 18.9 8M19.5 14.7A8 8 0 0 1 5.1 16"} data-part="cycle" />
    <path d={"M15.6 7.1l3.3.9.9-3.3M8.4 16.9l-3.3-.9-.9 3.3"} data-part="arrow" />
    <circle cx={"12"} cy={"12"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
