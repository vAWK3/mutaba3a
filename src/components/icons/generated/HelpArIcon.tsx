import type { IconProps } from './types';

export function HelpArIcon({ size = 16, className }: IconProps) {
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
    <circle cx={"12"} cy={"12"} r={"9"} data-part="circle" />
    <path d={"M14.75 9a2.75 2.75 0 1 0 -3.9 2.5c.7.33 1.15 1 1.15 1.8v.2"} data-part="mark" />
    <circle cx={"12"} cy={"17"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
