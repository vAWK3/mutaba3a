import type { IconProps } from './types';

export function WhatsappRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M 16 19.3 A 8.8 8.8 0 1 1 19.3 16 L 20.6 20.6 z"} data-part="bubble" />
    <path d={"M 15.6 8.2 c -0.2 3.6 -3 6.6 -6.6 7"} data-part="handset" />
    <path d={"M 15.6 8.2 l -0.9 -1.5"} data-part="ear" />
    <circle cx={"7.3"} cy={"15.6"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
