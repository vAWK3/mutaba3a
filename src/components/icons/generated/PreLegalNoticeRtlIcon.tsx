import type { IconProps } from './types';

export function PreLegalNoticeRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M13 21H18a2 2 0 0 0 2 -2V5a2 2 0 0 0 -2 -2h-10a2 2 0 0 0 -2 2v5"} data-part="page" />
    <path d={"M16 7.5h-6"} data-part="letterhead" />
    <path d={"M16 12h-3"} data-part="line" />
    <circle cx={"7.5"} cy={"16.5"} r={"4.5"} data-part="seal" />
    <circle cx={"7.5"} cy={"16.5"} r={"1.7"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
