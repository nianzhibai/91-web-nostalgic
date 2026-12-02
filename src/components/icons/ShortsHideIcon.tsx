import type { SVGProps } from "react";

type ShortsHideIconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

/**
 * Solid eye-off icon with a pure-geometry diagonal cutout so multiple mounted
 * Shorts slides never collide on SVG mask IDs.
 */
export function ShortsHideIcon({ size = 30, ...props }: ShortsHideIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="M8.4 5.6C9.6 5.2 10.8 5 12 5c4.2 0 7.8 2.2 10.4 6.4.22.37.22.83 0 1.2-.9 1.5-2 2.8-3.3 3.7l-3.75-3.75A3.4 3.4 0 0 0 11.45 8.65L8.4 5.6Z" />
      <path d="M15.6 18.4C14.4 18.8 13.2 19 12 19c-4.2 0-7.8-2.2-10.4-6.4-.22-.37-.22-.83 0-1.2.9-1.5 2-2.8 3.3-3.7l3.75 3.75a3.4 3.4 0 0 0 3.9 3.9l3.05 3.05Z" />
      <path
        d="M3.2 3.2L20.8 20.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}
