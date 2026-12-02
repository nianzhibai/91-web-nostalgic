import type { SVGProps } from "react";

type ShortsShareIconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

/** Solid curved forward-share arrow matching the filled Shorts action rail icons. */
export function ShortsShareIcon({ size = 30, ...props }: ShortsShareIconProps) {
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
      <path d="M13.5 7.2V4.5c0-.82.97-1.26 1.6-.72l6.15 5.48c.47.42.47 1.06 0 1.48l-6.15 5.48c-.63.54-1.6.1-1.6-.72v-2.7C9.2 12.8 6 14.5 3.6 18.8c-.38.66-1.36.36-1.3-.38C2.7 11.2 7.2 7.2 13.5 7.2Z" />
    </svg>
  );
}
