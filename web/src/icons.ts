// 24x24 아웃라인 아이콘 세트. 한 세트, 한 굵기(1.5), currentColor 로 상태를 표현한다.
const P: Record<string, string> = {
  // 도구 8종
  gull: `<path d="M2.5 9.5c3.2-.8 6 .6 9.5 5.5 3.5-4.9 6.3-6.3 9.5-5.5"/><path d="M12 15v2.5"/>`,
  boat: `<path d="M3.5 15h17l-2.6 4.2H6.1z"/><path d="M12 3.5V15"/><path d="M12 5l5.2 8H12"/><path d="M10.5 8.5 7 13h5"/>`,
  lighthouse: `<path d="M9.5 21l1-12h3l1 12"/><path d="M7.5 21h9"/><path d="M10.2 9l.6-3h2.4l.6 3"/><path d="M9.2 6h5.6"/><path d="M12 3.2V6"/><path d="M3 4.5l4 1.2M21 4.5l-4 1.2"/>`,
  wave: `<path d="M2.5 9c2.4-2.2 4.6-2.2 7 0s4.6 2.2 7 0 3.4-1.6 5-.4"/><path d="M2.5 15c2.4-2.2 4.6-2.2 7 0s4.6 2.2 7 0 3.4-1.6 5-.4"/><path d="M12 3v2.2M7 4.2l1 1.6M17 4.2l-1 1.6"/>`,
  altar: `<path d="M12 3c.9 3.4 4.5 5.2 4.5 9.6a4.5 4.5 0 0 1-9 0c0-2 1-3.2 2-4.2.1 1.6 1 2.3 1.6 2.4C10.6 8.3 10.8 5.4 12 3z"/><path d="M6.5 20h11"/>`,
  cloud: `<path d="M7 18.5a4 4 0 0 1-.4-7.98A5.6 5.6 0 0 1 17.4 11.6 3.45 3.45 0 0 1 17 18.5z"/>`,
  gate: `<path d="M5 20.5V11a7 7 0 0 1 14 0v9.5"/><path d="M2.5 20.5h19"/><path d="M9.5 20.5a2.5 2.5 0 0 1 5 0"/><path d="M12 8.2v1.3"/>`,
  seed: `<circle cx="12" cy="12" r="3.8"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>`,
  // 클릭 업그레이드
  hand: `<path d="M8 12V6.2a1.4 1.4 0 0 1 2.8 0V11"/><path d="M10.8 10.5V4.8a1.4 1.4 0 0 1 2.8 0V11"/><path d="M13.6 10.6V6a1.4 1.4 0 0 1 2.8 0v6"/><path d="M16.4 10.5a1.4 1.4 0 0 1 2.8 0V15a6 6 0 0 1-6 6h-1.3a5.3 5.3 0 0 1-4.3-2.2L4.6 14.7a1.5 1.5 0 0 1 2.4-1.8L8 14"/>`,
  glove: `<path d="M7 20.5h9.5V15l2-3.2a1.5 1.5 0 0 0-2.4-1.7L15 11.6V5.5a1.3 1.3 0 0 0-2.6 0V10"/><path d="M12.4 10V4.2a1.3 1.3 0 0 0-2.6 0V10"/><path d="M9.8 10V5.4a1.3 1.3 0 0 0-2.6 0V13"/><path d="M7.2 13l-.9-1.3a1.3 1.3 0 0 0-2.2 1.4L7 20.5"/>`,
  charm: `<path d="M9 3.5h6l1 4H8z"/><path d="M8 7.5c-1.5 2-2 4-2 6.2C6 17.5 8.5 20.5 12 20.5s6-3 6-6.8c0-2.2-.5-4.2-2-6.2"/><path d="M12 11.2l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3L8.7 13.6l2.3-.3z"/>`,
  pray: `<path d="M12 21v-6"/><path d="M12 15c-3 0-5-2.2-5-5.2L9 4.5l3 3.5 3-3.5 2 5.3c0 3-2 5.2-5 5.2z"/>`,
  promise: `<path d="M3 17h18"/><path d="M6.5 17a5.5 5.5 0 0 1 11 0"/><path d="M12 6.5V4M5.3 9.6 3.7 8M18.7 9.6 20.3 8"/>`,
  beat: `<path d="M2.5 12h3.5l2-5.5 3.2 11 2.8-8 1.7 2.5h6.3"/>`,
  hands: `<path d="M12 20.5C7 17 4 13.7 4 10a4.2 4.2 0 0 1 8-1.7A4.2 4.2 0 0 1 20 10c0 3.7-3 7-8 10.5z"/>`,
  vow: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.2"/><path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3"/>`,
  // 일반
  moon: `<path d="M20 14.6A8.2 8.2 0 0 1 9.4 4 8.2 8.2 0 1 0 20 14.6z"/>`,
  sun: `<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>`,
  users: `<circle cx="9.5" cy="8.2" r="3.2"/><path d="M3.8 20v-1.2a4.3 4.3 0 0 1 4.3-4.3h2.8a4.3 4.3 0 0 1 4.3 4.3V20"/><path d="M15.7 5.2a3.2 3.2 0 0 1 0 6M20.2 20v-1.2a4.3 4.3 0 0 0-3-4.1"/>`,
  userplus: `<circle cx="9.5" cy="8.2" r="3.2"/><path d="M3.8 20v-1.2a4.3 4.3 0 0 1 4.3-4.3h2.8a4.3 4.3 0 0 1 4.3 4.3V20"/><path d="M19 7.5v5M16.5 10h5"/>`,
  user: `<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/>`,
  mail: `<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.6 7.4 8.4 6 8.4-6"/>`,
  lock: `<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>`,
  crown: `<path d="M4 8l3.6 4L12 5.8l4.4 6.2L20 8l-1.6 10H5.6z"/>`,
  pen: `<path d="M4 20l1-4.2L16.6 4.2a2 2 0 0 1 2.8 2.8L7.8 18.6z"/><path d="m14.6 6.2 3.2 3.2"/>`,
  spark: `<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>`,
  home: `<path d="M4 11l8-7 8 7"/><path d="M6 9.8V20h4.5v-5.5h3V20H18V9.8"/>`,
  x: `<path d="M6 6l12 12M18 6 6 18"/>`,
  check: `<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  copy: `<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>`,
  download: `<path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>`,
  share: `<circle cx="6.5" cy="12" r="2.3"/><circle cx="17.5" cy="6" r="2.3"/><circle cx="17.5" cy="18" r="2.3"/><path d="m8.5 10.9 7-3.8M8.5 13.1l7 3.8"/>`,
  eye: `<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>`,
  tap: `<path d="M9 11.5V5.5a1.5 1.5 0 0 1 3 0v5"/><path d="M12 10.5a1.5 1.5 0 0 1 3 0V12"/><path d="M15 11.8a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.8a5.5 5.5 0 0 1-4.5-2.3L4.6 15a1.5 1.5 0 0 1 2.4-1.8L9 15.5"/><path d="M4.5 4.5l1.3 1.3M2.5 8.5h1.8M9.5 2.5v1.8"/>`,
};

export type IconName = keyof typeof P | string;

export function icon(name: IconName, size = 20, cls = ""): string {
  const body = P[name] ?? "";
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

export const GEN_ICONS = ["gull", "boat", "lighthouse", "wave", "altar", "cloud", "gate", "seed"];
export const CLICK_ICONS = ["hand", "glove", "charm", "pray", "promise", "beat", "hands", "vow"];
