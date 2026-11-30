// Quiet Proof's own line icons (24 × 24 grid, rounded strokes, drawn for this app). Inline SVG: no icon font, no CDN,
// works offline. icon(name) returns SVG markup; it is decorative (aria-hidden), so always pair it with visible text
// or an aria-label on the button.
const P = {
  passport: `<rect x="5" y="3" width="14" height="18" rx="2.5"/><circle cx="12" cy="10" r="3"/><path d="M9 16.5h6"/>`,
  portfolio: `<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17.5l5-4.5 3.5 3 3-2.5 4.5 4"/>`,
  confirm: `<path d="M20.5 11.5V7a2 2 0 0 0-2-2h-13a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2H12"/><path d="M3.8 7.2 12 12.5l8.2-5.3"/><path d="m15 18.2 2.2 2.2 4.3-4.3"/>`,
  extras: `<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="3.25"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>`,
  add: `<path d="M12 5v14M5 12h14"/>`,
  download: `<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 14.5v3a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-3"/>`,
  upload: `<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4.5 14.5v3a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-3"/>`,
  lock: `<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/><path d="M12 14.5v2"/>`,
  cloud: `<path d="M7.5 18.5h9.5a4 4 0 0 0 .6-7.95A5.8 5.8 0 0 0 6.6 9.3a4.6 4.6 0 0 0 .9 9.2z"/>`,
  log: `<path d="M6.5 3.5h11v17l-2.75-1.8L12 20.5l-2.75-1.8-2.75 1.8z"/><path d="M9.5 8h5M9.5 11.5h5M9.5 15h3"/>`,
  dark: `<path d="M19.5 14.6A7.8 7.8 0 1 1 9.4 4.5a6.3 6.3 0 0 0 10.1 10.1z"/>`,
  light: `<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>`,
  chip: `<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>`,
  flask: `<path d="M9.5 3.5h5M10.5 3.5v6L5.2 18.2a1.5 1.5 0 0 0 1.3 2.3h11a1.5 1.5 0 0 0 1.3-2.3L13.5 9.5v-6"/><path d="M7.5 15h9"/>`,
  close: `<path d="M6 6l12 12M18 6 6 18"/>`,
  check: `<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  checkCircle: `<circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.3 2.6 2.6 5-5.2"/>`,
  warning: `<path d="M10.3 4.6 3.2 17a2 2 0 0 0 1.7 3h14.2a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4M12 17h.01"/>`,
  error: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8v5M12 16.2h.01"/>`,
  info: `<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8h.01"/>`,
  doc: `<path d="M7 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M13.5 3.5V8.5h5M9 13h6M9 16.5h4"/>`,
  link: `<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`,
  copy: `<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>`,
  open: `<path d="M13.5 4.5h6v6M19.5 4.5 11 13"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>`,
  mail: `<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M4 7l8 5.5L20 7"/>`,
  refresh: `<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.3h-4.3"/>`,
  wallet: `<path d="M4.5 7.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V7a2 2 0 0 1 2-2h10"/><path d="M16 13.5h.01"/>`,
  calendar: `<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>`,
  alarm: `<circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 2M4.5 5.5l2.5-2M19.5 5.5l-2.5-2"/>`,
  news: `<rect x="3.5" y="5" width="13" height="14" rx="1.5"/><path d="M16.5 8.5h3a1 1 0 0 1 1 1V17a2 2 0 0 1-2 2h-2M6.5 8.5h7M6.5 12h7M6.5 15.5h4"/>`,
  compass: `<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>`,
  search: `<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>`,
  pause: `<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>`,
  hourglass: `<path d="M7 3.5h10M7 20.5h10M8 3.5c0 4 8 4.5 8 8.5s-8 4.5-8 8.5M16 3.5c0 4-8 4.5-8 8.5s8 4.5 8 8.5"/>`,
  camera: `<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>`,
  phone: `<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>`,
  key: `<circle cx="8" cy="14" r="4"/><path d="M11 11.5 19.5 3M16 6.5l2.5 2.5"/>`,
  print: `<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/>`,
  eye: `<path d="M2.8 12c2.2-4 5.3-6 9.2-6s7 2 9.2 6c-2.2 4-5.3 6-9.2 6s-7-2-9.2-6z"/><circle cx="12" cy="12" r="3"/>`,
  person: `<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>`,
  home: `<path d="M4 11.5 12 5l8 6.5"/><path d="M6 10v9.5h12V10"/><path d="M10 19.5v-5h4v5"/>`,
  globe: `<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5s1.2-6.1 3.6-8.5z"/>`,
  shield: `<path d="M12 3 19 5.8v5.6c0 4.4-2.9 8-7 9.6-4.1-1.6-7-5.2-7-9.6V5.8z"/><path d="m9 12 2.2 2.2L15.5 10"/>`,
  wifiOff: `<path d="M3.5 9a12.5 12.5 0 0 1 5-2.7M14.2 6.1A12.6 12.6 0 0 1 20.5 9M6.5 12.3a8 8 0 0 1 3-1.7M14.8 10.9a8 8 0 0 1 2.7 1.4M9.6 15.6a3.8 3.8 0 0 1 4.8 0"/><circle cx="12" cy="19" r=".9" fill="currentColor"/><path d="M4 4l16 16"/>`,
  code: `<path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13"/>`,
};

/** SVG markup for one icon. `cls` adds classes (e.g. "icon lg"). Unknown names render nothing. */
export function icon(name, cls = "icon") {
  const p = P[name];
  if (!p) return "";
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
}

/** Product mark: a shield with a check (our own drawing). */
export function logo(size = 28) {
  // An open "Q" with a small $ inside and a small shield with a lock closing it (our own drawing).
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path d="M21.2 22.8A11 11 0 1 1 25.4 15.4" fill="none" stroke="var(--primary)" stroke-width="2.4" stroke-linecap="round"/><path d="M19.6 19.6 22 22" stroke="var(--primary)" stroke-width="2.4" stroke-linecap="round"/><path transform="translate(14.5 13.5) scale(1.15)" d="M1.6-1.6c-.3-.6-.9-.9-1.6-.9-.9 0-1.5.4-1.5 1.1 0 1.5 3.2.8 3.2 2.4 0 .7-.7 1.1-1.6 1.1-.8 0-1.4-.4-1.6-1M0-3.3v.8M0 2.3v.8" fill="none" stroke="var(--primary)" stroke-width="1" stroke-linecap="round"/><g transform="translate(24.2 24)"><path d="M0-6.2 5-4.4v3.6c0 3.2-2.1 5.8-5 7.1-2.9-1.3-5-3.9-5-7.1v-3.6z" fill="#ffb95c"/><rect x="-1.9" y="-1" width="3.8" height="3.2" rx=".7" fill="#3b2800"/><path d="M-1.1-1v-1.1a1.1 1.1 0 0 1 2.2 0V-1" fill="none" stroke="#3b2800" stroke-width=".8"/></g>
  </svg>`;
}

export const ICON_NAMES = Object.keys(P);
