import type { IconProps } from './types';

export function MegaphoneRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M21.01 10.62L13.54 4.64L10.63 16.28L20.04 14.51Z"} data-part="horn" />
    <path d={"M16.24 15.31L14.03 19.19"} data-part="handle" />
    <path d={"M5.24 4.84A5.8 5.8 0 0 0 3.4 12.21"} data-part="sound" />
    <circle cx={"7.43"} cy={"9.3"} r={"1.45"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
