interface ChatBuddyLogoProps {
  size?: number;
}

export function ChatBuddyLogo({ size = 34 }: ChatBuddyLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="cb-logo-svg"
    >
      <defs>
        <linearGradient id="cb-brand-grad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="12" fill="url(#cb-brand-grad)" />
      <path
        d="M12.5 17.5C12.5 14.4624 14.9624 12 18 12H22C25.0376 12 27.5 14.4624 27.5 17.5V20.5C27.5 23.5376 25.0376 26 22 26H18.4L14.2 29.2C13.7 29.58 13 29.22 13 28.6V25.2C12.68 24.45 12.5 23.62 12.5 22.75V17.5Z"
        fill="white"
        fillOpacity="0.96"
      />
      <circle cx="17.25" cy="19" r="1.5" fill="#4F46E5" />
      <circle cx="22.75" cy="19" r="1.5" fill="#7C3AED" />
      <path
        d="M17.5 22C18.3 22.85 19.3 23.25 20 23.25C20.7 23.25 21.7 22.85 22.5 22"
        stroke="#5B21B6"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
