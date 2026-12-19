import type { Tool } from '../../editor/tools';

const PATHS: Record<Tool | 'keep', string> = {
  select: 'M5 3l13 8-6 1.5L9 18z',
  hand: 'M7 12V6.5a1.5 1.5 0 013 0V11V4.5a1.5 1.5 0 013 0V11V5.5a1.5 1.5 0 013 0V12V8.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1a6 6 0 01-5-3l-3-5a1.6 1.6 0 012.6-1.7z',
  rectangle: 'M4 6h16v12H4z',
  diamond: 'M12 3l9 9-9 9-9-9z',
  ellipse: 'M12 5c5 0 9 3.1 9 7s-4 7-9 7-9-3.1-9-7 4-7 9-7z',
  line: 'M4 19L20 5',
  arrow: 'M4 19L19 5M11 5h8v8',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  freedraw: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  keep: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3',
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        d={PATHS[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.700"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
