import type { IconProps } from './types';

export function SpecialIcon({ size = 16, className }: IconProps) {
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
    <path d={"M12 7.5Q13 13.2 18.5 14.5Q13 15.8 12 21.5Q11 15.8 5.5 14.5Q11 13.2 12 7.5Z"} data-part="star" />
    <circle cx={"12"} cy={"3.2"} r={"1.8"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
