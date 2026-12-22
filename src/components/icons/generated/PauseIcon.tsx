import type { IconProps } from './types';

export function PauseIcon({ size = 16, className }: IconProps) {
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
    <path d={"M7.5 5v14"} data-part="bar-1" />
    <path d={"M16.5 5v14"} data-part="bar-2" />
    <circle cx={"12"} cy={"12"} r={"1.7"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
