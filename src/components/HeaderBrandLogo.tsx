interface HeaderBrandLogoProps {
  logoUrl?: string | null;
  size?: number;
}

/**
 * Renders the user-provided brand logo asset from `public/` at clean
 * circular proportions without altering the emblem.
 */
export function HeaderBrandLogo({ logoUrl, size = 36 }: HeaderBrandLogoProps) {
  const src = logoUrl || '/brand-logo.png';

  return (
    <span className="brand-logo-frame" style={{ width: size, height: size }}>
      <img
        src={src}
        alt="ChatBuddy logo"
        width={size}
        height={size}
        className="brand-logo-img"
      />
    </span>
  );
}
