import type { IconProps } from './types';

export function RegisteredMailIcon({ size = 16, className }: IconProps) {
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
    <rect x={"3"} y={"3"} width={"18"} height={"11"} rx={"2.5"} data-part="envelope" />
    <path d={"M3.5 4.5l8.5 5 8.5-5"} data-part="flap" />
    <path d={"M8 14v7.500l2-1.200 2 1.200 2-1.200 2 1.200V14"} data-part="slip" />
    <circle cx={"12"} cy={"17"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
