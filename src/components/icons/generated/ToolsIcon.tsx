import type { IconProps } from './types';

export function ToolsIcon({ size = 16, className }: IconProps) {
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
    <path d={"M3.43 8.02A3.4 3.4 0 1 0 6.77 4.68"} data-part="wrench-head" />
    <path d={"M9.24 10.49L8.25 9.5"} data-part="wrench-handle-a" />
    <path d={"M14.75 16L18.92 20.17"} data-part="wrench-handle-b" />
    <path d={"M16.31 3.7L20.55 7.94L17.58 10.91L13.34 6.67Z"} data-part="hammer-head" />
    <path d={"M15.46 8.79L14.75 9.5"} data-part="hammer-handle-a" />
    <path d={"M8.25 16L4.08 20.17"} data-part="hammer-handle-b" />
    <circle cx={"11.5"} cy={"12.75"} r={"1.5"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
