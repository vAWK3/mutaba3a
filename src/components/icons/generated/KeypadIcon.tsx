import type { IconProps } from './types';

export function KeypadIcon({ size = 16, className }: IconProps) {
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
    <rect x={"3"} y={"1.5"} width={"18"} height={"21"} rx={"3"} data-part="body" />
    <path d={"M8 6.5h.01M12 6.5h.01M16 6.5h.01M8 11h.01M12 11h.01M16 11h.01M8 15.5h.01M12 15.5h.01M16 15.5h.01"} data-part="keys" />
    <circle cx={"12"} cy={"19"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
