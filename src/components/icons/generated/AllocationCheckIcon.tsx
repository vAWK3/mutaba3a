import type { IconProps } from './types';

export function AllocationCheckIcon({ size = 16, className }: IconProps) {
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
    <path d={"M19 11V8l-5-5H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"} data-part="page" />
    <path d={"M14 3v5h5"} data-part="corner" />
    <path d={"M10 10.3l-1 4.4M14 10.3l-1 4.4M8.2 12.5h7"} data-part="number" />
    <path d={"M13 18.2l2 2 5-5.6"} data-part="tick" />
    <circle cx={"10.8"} cy={"18.2"} r={"1.3"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
