/** The app's mark: an A drawn as an apex node, two legs and a dot. It takes the colour of the text around it. */
export function Logo({ size = 24 }: Readonly<{ size?: number }>) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <path
        d="M32 15 12 54M32 15l20 39"
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="32" cy="15" r="8.5" fill="currentColor" />
      <circle cx="32" cy="43" r="5.5" fill="currentColor" />
    </svg>
  );
}
