import type { IconProps } from './types';

export function BellIcon({ size = 16, className }: IconProps) {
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
    <path d={"M12 3v1.5M5 17c1-.8 1.6-2 1.6-3.4V10a5.4 5.4 0 0 1 10.8 0v3.6c0 1.4.6 2.6 1.6 3.4"} data-part="body" />
    <path d={"M4 17h16"} data-part="rim" />
    <circle cx={"12"} cy={"20.4"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
