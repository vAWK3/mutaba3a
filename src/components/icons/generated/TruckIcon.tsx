import type { IconProps } from './types';

export function TruckIcon({ size = 16, className }: IconProps) {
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
    <path d={"M5 16.5L3.5 16.5A1.5 1.5 0 0 1 2 15L2 7A1.5 1.5 0 0 1 3.5 5.5L11 5.5A1.5 1.5 0 0 1 12.5 7L12.5 16.5"} data-part="box" />
    <path d={"M12.5 8L17.2 8A1.5 1.5 0 0 1 18.4 8.6L22 12.9L22 15A1.5 1.5 0 0 1 20.5 16.5L19 16.5"} data-part="cab" />
    <path d={"M9 16.5L15 16.5"} data-part="chassis" />
    <circle cx={"7"} cy={"16.5"} r={"2"} data-part="wheel-1" />
    <circle cx={"17"} cy={"16.5"} r={"2"} data-part="wheel-2" />
    <circle cx={"17"} cy={"12.5"} r={"1.3"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
