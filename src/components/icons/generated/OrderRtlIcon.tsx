import type { IconProps } from './types';

export function OrderRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M15 3H17a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2h2"} data-part="sheet" />
    <rect x={"9"} y={"1.5"} width={"6"} height={"3.5"} rx={"1.2"} data-part="clip" />
    <path d={"M15 11h-6M15 15h-3"} data-part="mark" />
    <circle cx={"8.5"} cy={"15"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
