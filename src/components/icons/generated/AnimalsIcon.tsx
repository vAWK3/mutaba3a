import type { IconProps } from './types';

export function AnimalsIcon({ size = 16, className }: IconProps) {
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
    <path d={"M7.8 11.49A2.9 2.9 0 1 1 6.51 6.85A3 3 0 0 1 12 4.94A3 3 0 0 1 17.49 6.85A2.9 2.9 0 1 1 16.2 11.49"} data-part="wool" />
    <path d={"M7.8 12V16.4a4.2 4.2 0 0 0 8.4 0V12"} data-part="face" />
    <path d={"M8.1 14.2 3.4 15.6M15.9 14.2l4.7 1.4"} data-part="ears" />
    <circle cx={"10.75"} cy={"15.15"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
