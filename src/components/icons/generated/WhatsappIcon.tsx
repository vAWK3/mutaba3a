import type { IconProps } from './types';

export function WhatsappIcon({ size = 16, className }: IconProps) {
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
    <path d={"M8 19.3A8.8 8.8 0 1 0 4.7 16L3.4 20.6z"} data-part="bubble" />
    <path d={"M8.4 8.2c.2 3.6 3 6.6 6.6 7"} data-part="handset" />
    <path d={"M8.4 8.2l.9-1.5"} data-part="ear" />
    <circle cx={"16.7"} cy={"15.6"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
