import type { IconProps } from './types';

export function DeliveryNoteRtlIcon({ size = 16, className }: IconProps) {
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
    <path d={"M5 12V5a2 2 0 0 1 2 -2H17a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-5"} data-part="sheet" />
    <path d={"M15 8h-6"} data-part="mark" />
    <rect x={"3"} y={"14.5"} width={"7"} height={"6.5"} rx={"1.2"} data-part="crate" />
    <path d={"M10 17h-7"} data-part="lid" />
    <circle cx={"14.5"} cy={"13"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
