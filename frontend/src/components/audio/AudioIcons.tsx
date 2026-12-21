import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function AudioStrokeIcon({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      width={20}
      height={20}
      {...props}
    >
      {children}
    </svg>
  );
}

export function HeadphonesIcon(props: IconProps) {
  return (
    <AudioStrokeIcon {...props}>
      <path d="M4 13a8 8 0 0 1 16 0" />
      <rect x="3" y="13" width="3.5" height="6" rx="1.5" />
      <rect x="17.5" y="13" width="3.5" height="6" rx="1.5" />
    </AudioStrokeIcon>
  );
}

export function SleepTimerIcon(props: IconProps) {
  return (
    <AudioStrokeIcon {...props}>
      <path d="M12 3a8.5 8.5 0 1 0 8.5 8.5A6.5 6.5 0 0 1 12 3Z" />
      <path d="M15 4h3l-3 3h3" />
    </AudioStrokeIcon>
  );
}

export function Rewind15Icon(props: IconProps) {
  return (
    <AudioStrokeIcon {...props}>
      <path d="M12 5V2L7.5 6 12 10V7a5.5 5.5 0 1 1-5.3 7" />
      <text
        x="12"
        y="16.5"
        textAnchor="middle"
        fontSize="7.5"
        fontWeight="700"
        fill="currentColor"
        stroke="none"
      >
        15
      </text>
    </AudioStrokeIcon>
  );
}

export function Forward15Icon(props: IconProps) {
  return (
    <AudioStrokeIcon {...props}>
      <path d="M12 5V2l4.5 4L12 10V7a5.5 5.5 0 1 0 5.3 7" />
      <text
        x="12"
        y="16.5"
        textAnchor="middle"
        fontSize="7.5"
        fontWeight="700"
        fill="currentColor"
        stroke="none"
      >
        15
      </text>
    </AudioStrokeIcon>
  );
}

export function ListMusicIcon(props: IconProps) {
  return (
    <AudioStrokeIcon {...props}>
      <path d="M4 6h12M4 11h9M4 16h7" />
      <circle cx="17.5" cy="16.5" r="2.5" />
      <path d="M20 16.5V9l-3.5 1" />
    </AudioStrokeIcon>
  );
}
