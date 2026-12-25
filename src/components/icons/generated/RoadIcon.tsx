import type { IconProps } from './types';

export function RoadIcon({ size = 16, className }: IconProps) {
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
    <path d={"M3 21L9 3"} data-part="edge-left" />
    <path d={"M21 21L15 3"} data-part="edge-right" />
    <path d={"M12 4v1.5M12 18.500v1.5"} data-part="lane" />
    <circle cx={"12"} cy={"12"} r={"2.25"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
