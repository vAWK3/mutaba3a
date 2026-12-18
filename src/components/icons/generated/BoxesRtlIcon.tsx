import type { IconProps } from './types';

export function BoxesRtlIcon({ size = 16, className }: IconProps) {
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
    <rect x={"5.5"} y={"12.25"} width={"16"} height={"8"} rx={"1.5"} data-part="carton-bottom" />
    <rect x={"2.5"} y={"3.75"} width={"11"} height={"8.5"} rx={"1.5"} data-part="carton-top" />
    <circle cx={"8"} cy={"8"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
