import type { IconProps } from './types';

export function SortUpIcon({ size = 16, className }: IconProps) {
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
    <path d={"M12 15.5V4M7 9l5-5 5 5"} data-part="arrow" />
    <circle cx={"12"} cy={"20.4"} r={"1.8"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
