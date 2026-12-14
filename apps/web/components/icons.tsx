/** Icônes de la maquette : 16 px, trait 1,2 (docs/07 §3). */
const PATHS = {
  home: <path d="M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5H9.8V10H6.2v3.5H3a.5.5 0 0 1-.5-.5z" />,
  lives: (
    <>
      <rect x="2" y="3.5" width="12" height="9" rx="2.2" />
      <path d="M6.8 6.2v3.6L10 8z" />
    </>
  ),
  articles: (
    <>
      <path d="M2.5 8.3V3a.5.5 0 0 1 .5-.5h5.3L13.6 8 8 13.6z" />
      <circle cx="5.4" cy="5.4" r=".9" />
    </>
  ),
  money: (
    <>
      <rect x="2" y="4" width="12" height="8.5" rx="2" />
      <path d="M2 7h12M10.5 10h1.5" />
    </>
  ),
  import: <path d="M8 10.5V3M5 5.7 8 2.7l3 3M3 10.5V12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.5" />,
  back: <path d="M13 8H3.5M7 4.5 3.5 8 7 11.5" />,
  theme: <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" />,
  settings: (
    <>
      <circle cx="8" cy="8" r="2" />
      <path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" />
    </>
  ),
  signOut: <path d="M6.5 2.5H4a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h2.5M10 5l3 3-3 3M13 8H6.5" />,
  external: (
    <path d="M9.5 2.5h4v4M13.5 2.5 8 8M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />
  ),
  check: <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  mail: (
    <>
      <rect x="2" y="3.5" width="12" height="9" rx="2" />
      <path d="m2.5 4.5 5.5 4 5.5-4" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="block flex-none"
    >
      {PATHS[name]}
    </svg>
  );
}
