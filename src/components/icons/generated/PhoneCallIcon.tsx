import type { IconProps } from './types';

export function PhoneCallIcon({ size = 16, className }: IconProps) {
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
    <path d={"M5.2 4h2.6c.6 0 1.1.4 1.2 1l.7 3.2c.1.500-.1 1-.4 1.300L7.7 11c1.200 2.4 2.900 4.100 5.300 5.300l1.5-1.600c.3-.400.800-.500 1.300-.400l3.2.700c.6.100 1 .600 1 1.200v2.600c0 .900-.800 1.700-1.800 1.600C10.200 19.800 4.200 13.800 3.600 5.800 3.500 4.800 4.200 4 5.2 4z"} data-part="handset" />
    <path d={"M14 3.5a6.5 6.5 0 0 1 6.5 6.5"} data-part="wave" />
    <circle cx={"14.4"} cy={"9.6"} r={"1.7"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
