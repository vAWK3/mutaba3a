import type { IconProps } from './types';

export function PrivacyIcon({ size = 16, className }: IconProps) {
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
    <path d={"M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"} data-part="shield" />
    <circle cx={"12"} cy={"11.5"} r={"2.2"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
