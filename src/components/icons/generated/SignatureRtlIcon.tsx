import type { IconProps } from './types';

export function SignatureRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M20.5 16c-1.6 -3.2 -3.6 -8.6 -2.8 -10.4 0.9 -2 3.2 4.7 1.6 8 -1.2 2.4 -3.7 -2.6 -5.6 -2.9 -1.6 -0.3 -0.6 2.6 -2.1 2.6 -1.3 0 -2.5 -1.7 -4 -2.6"} data-part="stroke" />
    <path d={"M21 20.5h-18"} data-part="baseline" />
    <circle cx={"4.4"} cy={"10.6"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
