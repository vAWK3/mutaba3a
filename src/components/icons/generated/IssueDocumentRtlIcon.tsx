import type { IconProps } from './types';

export function IssueDocumentRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M5 11V5a2 2 0 0 1 2 -2H17a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-6"} data-part="sheet" />
    <path d={"M7 15v6M10 18h-6"} data-part="mark" />
    <circle cx={"14.5"} cy={"9"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
