/** One line-icon set for the app's chrome, drawn to match the tool and component icons. */
const PATHS = {
  boards: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z',
  components: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
  calculator:
    'M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM8 7h8M8.500 12h.010M12 12h.010M15.500 12h.010M8.500 16h.010M12 16h.010M15.500 16h.010',
  search: 'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20',
  export: 'M12 15V4M8 8l4-4 4 4M5 13v6h14v-6',
  send: 'M20.500 3.500L10 14M20.500 3.500l-6.500 17-3.500-6.500L4 10.500z',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.500v2M12 19.500v2M4.500 4.500l1.400 1.400M18.100 18.100l1.400 1.400M2.500 12h2M19.500 12h2M4.500 19.500l1.400-1.400M18.100 5.900l1.400-1.400',
  moon: 'M20 14.500A8 8 0 019.500 4 8 8 0 1020 14.500z',
  auto: 'M4 5h16v11H4zM9 20h6M12 16v4',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  reset: 'M4 12a8 8 0 102.500-5.800M4 4.500v4.500h4.500',
  colours:
    'M12 3a9 9 0 000 18c1.200 0 1.800-.8 1.800-1.700 0-1-.8-1.300-.8-2.300 0-.9.700-1.500 1.700-1.500H17a4 4 0 004-4C21 7 17 3 12 3zM7.500 11h.010M10 7.500h.010M14.500 7.500h.010',
  notes: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  timer: 'M12 6a8 8 0 100 16 8 8 0 000-16zM12 10v4l2.500 1.500M9.500 2h5',
  close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M6 9l6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: Readonly<{ name: IconName; size?: number }>) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <path
        d={PATHS[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.800"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
