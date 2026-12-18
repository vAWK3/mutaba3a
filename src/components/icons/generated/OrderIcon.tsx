import type { IconProps } from './types';

export function OrderIcon({ size = 16, className }: IconProps) {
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
    <path d={"M9 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-2"} data-part="sheet" />
    <rect x={"9"} y={"1.5"} width={"6"} height={"3.5"} rx={"1.2"} data-part="clip" />
    <path d={"M9 11h6M9 15h3"} data-part="mark" />
    <circle cx={"15.5"} cy={"15"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
