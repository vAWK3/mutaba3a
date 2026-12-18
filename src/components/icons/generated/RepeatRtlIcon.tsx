import type { IconProps } from './types';

export function RepeatRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M 19.5 9.3 A 8 8 0 0 0 5.1 8 M 4.5 14.7 A 8 8 0 0 0 18.9 16"} data-part="cycle" />
    <path d={"M 8.4 7.1 l -3.3 0.9 -0.9 -3.3 M 15.6 16.9 l 3.3 -0.9 0.9 3.3"} data-part="arrow" />
    <circle cx={"12"} cy={"12"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
