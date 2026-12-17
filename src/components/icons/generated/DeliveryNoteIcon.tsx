import type { IconProps } from './types';

export function DeliveryNoteIcon({ size = 16, className }: IconProps) {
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
    <path d={"M19 12V5a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"} data-part="sheet" />
    <path d={"M9 8h6"} data-part="mark" />
    <rect x={"14"} y={"14.5"} width={"7"} height={"6.5"} rx={"1.2"} data-part="crate" />
    <path d={"M14 17h7"} data-part="lid" />
    <circle cx={"9.5"} cy={"13"} r={"1.4"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
