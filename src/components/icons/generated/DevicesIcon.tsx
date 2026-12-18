import type { IconProps } from './types';

export function DevicesIcon({ size = 16, className }: IconProps) {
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
    <path d={"M4 14.5a2 2 0 0 1-2-2V6A2.5 2.5 0 0 1 4.5 3.5h15A2.5 2.5 0 0 1 22 6v6.5a2 2 0 0 1-2 2"} data-part="screen" />
    <path d={"M2 19h2m16 0h2"} data-part="base" />
    <rect x={"8.1"} y={"10"} width={"7.8"} height={"11"} rx={"1.7"} data-part="phone" />
    <circle cx={"12"} cy={"15"} r={"1.3"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
