import type { IconProps } from './types';

export function CollectionFileIcon({ size = 16, className }: IconProps) {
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
    <path d={"M7 3h10"} data-part="paper-1" />
    <path d={"M5 6.5h14"} data-part="paper-2" />
    <path d={"M3 11.5a1.500 1.500 0 0 1 1.500-1.500H9l2 2h8.500a1.500 1.500 0 0 1 1.500 1.500V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"} data-part="folder" />
    <circle cx={"12"} cy={"16.5"} r={"1.6"} fill={"currentColor"} stroke={"none"} data-part="nuqta" />
    </svg>
  );
}
