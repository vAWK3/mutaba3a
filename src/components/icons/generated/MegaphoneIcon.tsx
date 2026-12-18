import type { IconProps } from './types';

export function MegaphoneIcon({ size = 16, className }: IconProps) {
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
    <path d={"M2.99 10.62L10.46 4.64L13.37 16.28L3.96 14.51Z"} data-part="horn" />
    <path d={"M7.76 15.31L9.97 19.19"} data-part="handle" />
    <path d={"M18.76 4.84A5.8 5.8 0 0 1 20.6 12.21"} data-part="sound" />
    <circle cx={"16.57"} cy={"9.3"} r={"1.45"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
