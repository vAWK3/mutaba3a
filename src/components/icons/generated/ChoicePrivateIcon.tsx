import type { IconProps } from './types';

export function ChoicePrivateIcon({ size = 16, className }: IconProps) {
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
    <path d={"M8 8V3h9v5"} data-part="receipt" />
    <path d={"M10.5 5.5h4"} data-part="lines" />
    <path d={"M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"} data-part="wallet" />
    <path d={"M21 12h-4a2 2 0 0 0 0 4h4"} data-part="clasp" />
    <circle cx={"17"} cy={"14"} r={"1"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
