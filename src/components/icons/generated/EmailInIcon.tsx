import type { IconProps } from './types';

export function EmailInIcon({ size = 16, className }: IconProps) {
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
    <rect x={"6"} y={"4"} width={"12"} height={"9"} rx={"2.5"} data-part="envelope" />
    <path d={"M6.8 5.3L12 9l5.2-3.7"} data-part="flap" />
    <path d={"M3 11v7a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-7"} data-part="tray" />
    <circle cx={"12"} cy={"17.2"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
