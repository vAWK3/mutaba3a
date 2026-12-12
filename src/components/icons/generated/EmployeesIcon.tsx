import type { IconProps } from './types';

export function EmployeesIcon({ size = 16, className }: IconProps) {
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
    <g data-part="person">
      <circle cx={"12"} cy={"6.5"} r={"3"} />
      <path d={"M4.5 20.5a7.5 7.5 0 0 1 15 0"} />
    </g>
    <path d={"M10.9 13.6h2.2a.4.4 0 0 1 .38.52l-.45 1.38 1.12 3.5a.6.6 0 0 1-.13.58l-1.6 1.7a.6.6 0 0 1-.84 0l-1.6-1.7a.6.6 0 0 1-.13-.58l1.12-3.5-.45-1.38a.4.4 0 0 1 .38-.52z"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
