import React from "react";

/**
 * The Hermes Bots mark as a one-colour icon (winged helmet with a visor and a scarf line),
 * drawn with `currentColor` like the other tab icons so it follows the active/inactive colour.
 */
export const BotsLogoIcon: React.FC<{ size?: number; className?: string; strokeWidth?: number }> = ({
  size = 20,
  className,
  strokeWidth = 1.7,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* helmet */}
    <path d="M7 14.6c0-4.1 2.7-7.4 6.6-7.4h1c2.6 0 4.7 2 4.7 4.6v1.9c0 2.2-1.8 4-4 4h-3.4c-2.9 0-4.9-1.2-4.9-3.1Z" />
    {/* visor */}
    <rect x="12.4" y="10.2" width="6.6" height="3.2" rx="1.6" fill="currentColor" stroke="none" />
    {/* wing */}
    <path d="M2.6 3.8c4.2-.3 7.3 1.3 8.6 4.4-3.9.2-6.8-1.1-8.6-4.4Z" fill="currentColor" />
    <path d="M3.4 8c2.7-.3 4.5.3 5.6 1.9-2.4.2-4.3-.4-5.6-1.9Z" fill="currentColor" />
    {/* scarf */}
    <path d="M3.6 20.2c3.7-2.6 9.1-2.9 14.4-.4" />
  </svg>
);
