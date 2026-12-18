import type { IconProps } from './types';

export function TruckRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M19 16.5L20.5 16.5A1.5 1.5 0 0 0 22 15L22 7A1.5 1.5 0 0 0 20.5 5.5L13 5.5A1.5 1.5 0 0 0 11.5 7L11.5 16.5"} data-part="box" />
    <path d={"M11.5 8L6.8 8A1.5 1.5 0 0 0 5.6 8.6L2 12.9L2 15A1.5 1.5 0 0 0 3.5 16.5L5 16.5"} data-part="cab" />
    <path d={"M15 16.5L9 16.5"} data-part="chassis" />
    <circle cx={"17"} cy={"16.5"} r={"2"} data-part="wheel-1" />
    <circle cx={"7"} cy={"16.5"} r={"2"} data-part="wheel-2" />
    <circle cx={"7"} cy={"12.5"} r={"1.3"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
