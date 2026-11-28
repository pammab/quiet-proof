// Original flat illustrations (inline SVG, theme-aware through the .il-* classes in tokens.css). Decorative only:
// every use sits next to text that says the same thing.
const svg = (w, h, body, cls = "illus") =>
  `<svg class="${cls}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" focusable="false">${body}</svg>`;

/** A passport card with a seal: the income passport. */
export const passportCard = () => svg(220, 140, `
  <rect x="6" y="10" width="208" height="124" rx="22" class="il-bg"/>
  <rect x="26" y="24" width="150" height="96" rx="14" class="il-card"/>
  <rect x="26" y="24" width="150" height="22" rx="14" class="il-soft"/><rect x="26" y="36" width="150" height="10" class="il-soft"/>
  <circle cx="56" cy="74" r="14" class="il-soft"/><circle cx="56" cy="70" r="5" class="il-main" opacity=".55"/>
  <path d="M46 84a10 7 0 0 1 20 0z" class="il-main" opacity=".55"/>
  <rect x="80" y="62" width="70" height="7" rx="3.5" class="il-line"/><rect x="80" y="76" width="52" height="7" rx="3.5" class="il-line"/>
  <rect x="40" y="100" width="62" height="7" rx="3.5" class="il-line"/>
  <circle cx="176" cy="104" r="24" class="il-main"/><circle cx="176" cy="104" r="18" fill="none" stroke="var(--on-primary)" stroke-width="1.5" stroke-dasharray="3 3" opacity=".7"/>
  <path d="m167 104 6 6 12-12" class="il-on-main" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`);

/** A document closed with a seal: a client confirmation. */
export const sealedDoc = () => svg(220, 140, `
  <rect x="6" y="10" width="208" height="124" rx="22" class="il-bg"/>
  <path d="M70 18h60l22 22v78a6 6 0 0 1-6 6H70a6 6 0 0 1-6-6V24a6 6 0 0 1 6-6z" class="il-card"/>
  <path d="M130 18v16a6 6 0 0 0 6 6h16" class="il-soft"/>
  <rect x="78" y="50" width="54" height="7" rx="3.5" class="il-line"/><rect x="78" y="64" width="60" height="7" rx="3.5" class="il-line"/>
  <rect x="78" y="78" width="40" height="7" rx="3.5" class="il-line"/>
  <path d="M132 104l-8 26 10-6 8 8 4-26z" class="il-warm"/><path d="M146 104l8 26-10-6-8 8-4-26z" class="il-soft"/>
  <circle cx="139" cy="100" r="17" class="il-main"/>
  <path d="m132 100 5 5 9-9" class="il-on-main" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`);

/** A work sample with blurred and blacked-out words: the confidential portfolio. */
export const redaction = () => svg(220, 140, `
  <defs><filter id="il-soften" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="2.2"/></filter></defs>
  <rect x="6" y="10" width="208" height="124" rx="22" class="il-bg"/>
  <rect x="30" y="22" width="160" height="100" rx="12" class="il-card"/>
  <rect x="44" y="36" width="58" height="34" rx="8" class="il-soft"/>
  <path d="m50 64 12-12 9 8 8-6 17 10z" class="il-main" opacity=".6"/>
  <rect x="112" y="38" width="62" height="8" rx="4" class="il-ink"/>
  <rect x="112" y="54" width="42" height="7" rx="3.5" class="il-line"/>
  <rect x="44" y="82" width="40" height="8" rx="4" class="il-line"/>
  <rect x="90" y="82" width="56" height="9" rx="4.5" class="il-blur" filter="url(#il-soften)"/>
  <rect x="44" y="98" width="30" height="8" rx="2" class="il-ink"/>
  <rect x="80" y="98" width="70" height="7" rx="3.5" class="il-line"/>
  <circle cx="176" cy="104" r="16" class="il-main"/>
  <path d="M169 104c2.4-3.4 4.8-5 7-5s4.6 1.6 7 5c-2.4 3.4-4.8 5-7 5s-4.6-1.6-7-5z" fill="none" stroke="var(--on-primary)" stroke-width="2"/>
  <path d="M168 112 184 96" stroke="var(--on-primary)" stroke-width="2.2" stroke-linecap="round"/>`);

/** A laptop with a lock on the screen: private AI stays on your device. */
export const laptopLock = () => svg(220, 140, `
  <rect x="6" y="10" width="208" height="124" rx="22" class="il-bg"/>
  <rect x="50" y="26" width="120" height="78" rx="10" class="il-card"/>
  <rect x="58" y="34" width="104" height="62" rx="6" class="il-soft"/>
  <path d="M34 108h152l-8 12a6 6 0 0 1-5 3H47a6 6 0 0 1-5-3z" class="il-line"/>
  <rect x="96" y="108" width="28" height="4" rx="2" class="il-card"/>
  <rect x="96" y="58" width="28" height="24" rx="5" class="il-main"/>
  <path d="M102 58v-5a8 8 0 0 1 16 0v5" fill="none" stroke="var(--primary)" stroke-width="3.5"/>
  <circle cx="110" cy="69" r="3" fill="var(--on-primary)"/><path d="M110 70v6" stroke="var(--on-primary)" stroke-width="2.4" stroke-linecap="round"/>`);

/** A sign-in box whose password field is crossed out: no account, no bank password. */
export const noPassword = () => svg(220, 140, `
  <rect x="6" y="10" width="208" height="124" rx="22" class="il-bg"/>
  <rect x="44" y="22" width="132" height="98" rx="14" class="il-card"/>
  <rect x="58" y="36" width="60" height="8" rx="4" class="il-ink" opacity=".75"/>
  <rect x="58" y="54" width="104" height="18" rx="9" class="il-soft"/>
  <rect x="58" y="80" width="104" height="18" rx="9" class="il-soft"/>
  <g class="il-line"><circle cx="72" cy="89" r="3.2"/><circle cx="83" cy="89" r="3.2"/><circle cx="94" cy="89" r="3.2"/><circle cx="105" cy="89" r="3.2"/></g>
  <path d="M52 112 168 46" stroke="var(--error)" stroke-width="5" stroke-linecap="round" opacity=".85"/>
  <circle cx="174" cy="106" r="17" class="il-main"/>
  <path d="m167 106 5 5 9-9" class="il-on-main" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`);

/** A code window with an open eye: the source is public, anyone can read it. */
export const openCode = () => svg(220, 140, `
  <rect x="6" y="10" width="208" height="124" rx="22" class="il-bg"/>
  <rect x="30" y="20" width="150" height="100" rx="12" class="il-card"/>
  <rect x="30" y="20" width="150" height="18" rx="12" class="il-soft"/><rect x="30" y="30" width="150" height="8" class="il-soft"/>
  <circle cx="44" cy="29" r="3" class="il-line"/><circle cx="54" cy="29" r="3" class="il-line"/><circle cx="64" cy="29" r="3" class="il-line"/>
  <path d="m56 58-10 10 10 10M84 58l10 10-10 10" fill="none" stroke="var(--primary)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="104" y="56" width="58" height="7" rx="3.5" class="il-line"/><rect x="104" y="70" width="44" height="7" rx="3.5" class="il-line"/>
  <rect x="46" y="92" width="70" height="7" rx="3.5" class="il-line"/>
  <circle cx="178" cy="104" r="18" class="il-main"/>
  <path d="M168 104c2.6-3.8 5.8-5.8 10-5.8s7.4 2 10 5.8c-2.6 3.8-5.8 5.8-10 5.8s-7.4-2-10-5.8z" fill="none" stroke="var(--on-primary)" stroke-width="2.2"/>
  <circle cx="178" cy="104" r="2.6" fill="var(--on-primary)"/>`);

/**
 * The welcome screen's hero: a passport card guarded by a shield, with coins, a small income chart and a signed-link
 * pill around it, on soft shapes in the area colours (each colour in its own corner, never in a row).
 */
export const welcomeHero = () => svg(360, 260, `
  <circle cx="286" cy="70" r="58" fill="var(--blue-container)"/>
  <rect x="14" y="146" width="132" height="102" rx="44" fill="var(--green-container)"/>
  <circle cx="58" cy="40" r="16" fill="var(--amber-container)"/>
  <circle cx="330" cy="214" r="12" fill="var(--coral-container)"/>
  <path d="M126 222c44 30 104 30 142-4" fill="none" stroke="var(--primary)" stroke-width="2.4" stroke-dasharray="1 7" stroke-linecap="round" opacity=".7"/>
  <rect x="92" y="60" width="188" height="128" rx="18" fill="var(--il-card)" stroke="var(--outline-variant)" stroke-width="1.5"/>
  <path d="M92 78a18 18 0 0 1 18-18h152a18 18 0 0 1 18 18v12H92z" fill="var(--primary)"/>
  <rect x="140" y="70" width="64" height="8" rx="4" fill="var(--on-primary)" opacity=".85"/>
  <rect x="212" y="70" width="40" height="8" rx="4" fill="var(--on-primary)" opacity=".45"/>
  <circle cx="132" cy="126" r="21" fill="var(--primary-container)"/>
  <circle cx="132" cy="120" r="7" fill="var(--primary)" opacity=".6"/><path d="M118 138a14 9 0 0 1 28 0z" fill="var(--primary)" opacity=".6"/>
  <rect x="166" y="106" width="92" height="8" rx="4" fill="var(--surface-highest)"/>
  <rect x="166" y="122" width="62" height="8" rx="4" fill="var(--surface-highest)"/>
  <rect x="166" y="150" width="12" height="20" rx="3" fill="var(--green)" opacity=".45"/>
  <rect x="184" y="142" width="12" height="28" rx="3" fill="var(--green)" opacity=".65"/>
  <rect x="202" y="146" width="12" height="24" rx="3" fill="var(--green)" opacity=".55"/>
  <rect x="220" y="136" width="12" height="34" rx="3" fill="var(--green)"/>
  <circle cx="258" cy="156" r="14" fill="var(--primary)"/>
  <path d="m251 156 5 5 9-9" fill="none" stroke="var(--on-primary)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M60 64 92 76v24c0 20-13 36-32 44-19-8-32-24-32-44V76z" fill="var(--primary)" stroke="var(--il-card)" stroke-width="4" stroke-linejoin="round"/>
  <path d="m46 104 10 10 19-20" fill="none" stroke="var(--on-primary)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <g stroke="var(--amber)" stroke-width="2">
    <path d="M70 214v10a24 8 0 0 0 48 0v-10" fill="var(--amber-container)"/><ellipse cx="94" cy="214" rx="24" ry="8" fill="var(--amber-container)"/>
    <path d="M70 200v10a24 8 0 0 0 48 0v-10" fill="var(--amber-container)"/><ellipse cx="94" cy="200" rx="24" ry="8" fill="var(--amber-container)"/>
    <path d="M70 186v10a24 8 0 0 0 48 0v-10" fill="var(--amber-container)"/><ellipse cx="94" cy="186" rx="24" ry="8" fill="var(--amber-container)"/>
  </g>
  <rect x="240" y="196" width="104" height="34" rx="17" fill="var(--il-card)" stroke="var(--outline-variant)" stroke-width="1.5"/>
  <circle cx="258" cy="213" r="11" fill="var(--blue)"/>
  <path d="M254 214.5l7-7M252.5 211l-1.5 1.5a3 3 0 0 0 4.2 4.2l1.5-1.5M259.5 216l1.5-1.5a3 3 0 0 0-4.2-4.2l-1.5 1.5" fill="none" stroke="var(--on-blue)" stroke-width="1.8" stroke-linecap="round"/>
  <rect x="276" y="208" width="52" height="8" rx="4" fill="var(--surface-highest)"/>
  <path d="M300 28l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="var(--blue)" opacity=".7"/>
  <path d="M30 196l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" fill="var(--green)" opacity=".7"/>`, "illus wl-illus");

/**
 * Donut chart: tasks on this device vs cloud requests, labelled directly. Counts come from the privacy log (code).
 * Colour is never the only signal: the legend repeats each count in text.
 */
export function donut(device, cloud) {
  const total = device + cloud;
  const r = 34, c = 2 * Math.PI * r;
  const devLen = total ? (device / total) * c : 0;
  const ring = total
    ? `<circle cx="48" cy="48" r="${r}" fill="none" stroke="var(--secondary-container)" stroke-width="14"/>
       <circle cx="48" cy="48" r="${r}" fill="none" stroke="var(--primary)" stroke-width="14" stroke-dasharray="${devLen.toFixed(2)} ${(c - devLen).toFixed(2)}" transform="rotate(-90 48 48)"/>`
    : `<circle cx="48" cy="48" r="${r}" fill="none" stroke="var(--surface-highest)" stroke-width="14"/>`;
  const pct = total ? Math.round((device / total) * 100) : 0;
  return `<div class="donut">
    <svg viewBox="0 0 96 96" width="96" height="96" aria-hidden="true" focusable="false">${ring}
      <text x="48" y="46" text-anchor="middle" class="donut-num">${total ? pct + "%" : "–"}</text>
      <text x="48" y="60" text-anchor="middle" class="donut-cap">on device</text></svg>
    <ul class="donut-legend">
      <li><i class="sw sw-device"></i><b>${device}</b> ran on this device</li>
      <li><i class="sw sw-cloud"></i><b>${cloud}</b> went to the cloud</li>
    </ul></div>`;
}
