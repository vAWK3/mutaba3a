import type { IconProps } from './types';

export function BooksCheckIcon({ size = 16, className }: IconProps) {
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
    <path d={"M14 7V4.5A1.5 1.5 0 0 0 12.5 3h-8A1.5 1.5 0 0 0 3 4.5V17l1.75-1.2L6.5 17l1.75-1.2L10 17"} data-part="slip-back" />
    <g data-part="slip-front">
      <path d={"M10 7h11v14l-1.83-1.2L17.33 21l-1.83-1.2L13.67 21l-1.84-1.2L10 21z"} />
      <path d={"M13.5 10.5h4"} />
    </g>
    <g data-part="tick">
      <path d={"M15 17.5l3.5-4"} />
      <circle cx={"13"} cy={"15.5"} r={"1.4"} fill={"currentColor"} stroke={"none"} />
    </g>
    </svg>
  );
}
