import type { IconProps } from './types';

export function BriefcaseIcon({ size = 16, className }: IconProps) {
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
    <rect x={"3"} y={"8"} width={"18"} height={"12.5"} rx={"2.5"} data-part="body" />
    <path d={"M9 8V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8"} data-part="handle" />
    <path d={"M3 13.5h4.5m9 0H21"} data-part="seam" />
    <circle cx={"11.5"} cy={"14.25"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
