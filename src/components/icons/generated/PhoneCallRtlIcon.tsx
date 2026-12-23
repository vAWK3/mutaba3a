import type { IconProps } from './types';

export function PhoneCallRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M18.8 4h-2.6c-0.6 0 -1.1 0.4 -1.2 1l-0.7 3.2c-0.1 0.5 0.1 1 0.4 1.3L16.3 11c-1.2 2.4 -2.9 4.1 -5.3 5.3l-1.5 -1.6c-0.3 -0.4 -0.8 -0.5 -1.3 -0.4l-3.2 0.7c-0.6 0.1 -1 0.6 -1 1.2v2.6c0 0.9 0.8 1.7 1.8 1.6C13.8 19.8 19.8 13.8 20.4 5.8 20.5 4.8 19.8 4 18.8 4z"} data-part="handset" />
    <path d={"M10 3.5a6.5 6.5 0 0 0 -6.5 6.5"} data-part="wave" />
    <circle cx={"9.6"} cy={"9.6"} r={"1.7"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
