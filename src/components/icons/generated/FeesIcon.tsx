import type { IconProps } from './types';

export function FeesIcon({ size = 16, className }: IconProps) {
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
    <path d={"M14 8L14 5.2L8.5 3L3 5.2L3 11C3 15.2 5.5 18.2 8.7 19.8L9.9 19.4"} data-part="shield" />
    <path d={"M17.1 9.3L21.1 12.6L21.1 19.5A1.5 1.5 0 0 1 19.6 21L14.6 21A1.5 1.5 0 0 1 13.1 19.5L13.1 12.6Z"} data-part="tag" />
    <circle cx={"17.1"} cy={"14.6"} r={"1.3"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
