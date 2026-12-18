import type { IconProps } from './types';

export function FeesRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M10 8L10 5.2L15.5 3L21 5.2L21 11C21 15.2 18.5 18.2 15.3 19.8L14.1 19.4"} data-part="shield" />
    <path d={"M6.9 9.3L2.9 12.6L2.9 19.5A1.5 1.5 0 0 0 4.4 21L9.4 21A1.5 1.5 0 0 0 10.9 19.5L10.9 12.6Z"} data-part="tag" />
    <circle cx={"6.9"} cy={"14.6"} r={"1.3"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
