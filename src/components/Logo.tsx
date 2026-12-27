export function BrandMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="4 6 40 40" style={{ flex: 'none' }} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="nonzero"
        d="M4 6 24 26 44 6V16L24 36L4 16ZM7 40H41C42.66 40 44 41.34 44 43C44 44.66 42.66 46 41 46H7C5.34 46 4 44.66 4 43C4 41.34 5.34 40 7 40Z"
      />
    </svg>
  )
}
