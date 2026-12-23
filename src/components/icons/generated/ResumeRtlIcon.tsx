import type { IconProps } from './types';

export function ResumeRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M14.5 6.2c0 -1.1 -1.2 -1.7 -2.1 -1.1l-8.2 5.7c-0.8 0.5 -0.8 1.8 0 2.4l8.2 5.7c0.9 0.6 2.1 0 2.1 -1.1z"} data-part="play" />
    <circle cx={"19.7"} cy={"12"} r={"1.7"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
