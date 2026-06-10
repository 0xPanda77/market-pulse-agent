export function PulseMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 24"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M0 12H14L18 4L26 20L32 8L36 16L40 12H64"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinecap="square"
        strokeLinejoin="miter"
        className="pulse-path"
      />
    </svg>
  )
}
