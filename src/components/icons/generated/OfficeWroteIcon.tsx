import type { IconProps } from './types';

export function OfficeWroteIcon({ size = 16, className }: IconProps) {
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
    <path d={"M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"} data-part="page" />
    <path d={"M13.5 3v3.5a2 2 0 0 0 2 2H19"} data-part="fold" />
    <path d={"M8 15.5c1-2.4 2.1-2.4 2.8 0s1.8 2.4 2.8 0"} data-part="stroke" />
    <circle cx={"16.2"} cy={"15.5"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
