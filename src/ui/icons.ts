/** Original line icons for the command bar (24x24, stroke = currentColor). */
const S = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const sheep = (x: number, y: number, s = 1) => `<ellipse cx="${x}" cy="${y}" rx="${3.2 * s}" ry="${2.3 * s}" fill="currentColor" stroke="none"/><circle cx="${x + 3.2 * s}" cy="${y - 0.8 * s}" r="${1.2 * s}" fill="currentColor" stroke="none"/>`;

export const ICONS: Record<string, string> = {
  gather: S(`${sheep(5, 7, 0.8)}${sheep(18, 6, 0.8)}${sheep(6, 18, 0.8)}<path d="M9 9l2.5 2.5M15 8.5l-2 2.5M9.5 16l2-2"/><circle cx="12.5" cy="12.5" r="1.6" fill="currentColor"/>`),
  drive: S(`${sheep(15, 12, 1.1)}<path d="M2 12h6M5 9l3 3-3 3"/><path d="M20.5 12h2" opacity=".6"/>`),
  comeBye: S(`<path d="M12 4a8 8 0 1 1-7.4 5"/><path d="M4.2 4.5l.4 4.6 4.5-.8"/>${sheep(12, 13, 0.8)}`),
  awayToMe: S(`<path d="M12 4a8 8 0 1 0 7.4 5"/><path d="M19.8 4.5l-.4 4.6-4.5-.8"/>${sheep(11, 13, 0.8)}`),
  walkUp: S(`<path d="M12 21V8M7 13l5-5 5 5"/>${sheep(11, 4, 0.7)}`),
  hold: S(`<rect x="6" y="6" width="12" height="12" rx="2"/>`),
  lieDown: S(`<path d="M3 17h18"/><path d="M6 13h9a3 3 0 0 1 3 3v1"/><path d="M12 4v5M9.5 6.5L12 9l2.5-2.5"/>`),
  getBack: S(`<path d="M20 12H5M10 7l-5 5 5 5"/>${sheep(19, 6, 0.6)}`),
  shed: S(`${sheep(5, 8, 0.75)}${sheep(5, 17, 0.75)}<path d="M11 12h10M17 8l4 4-4 4"/><path d="M11 12l-2-3M11 12l-2 3"/>`),
  recall: S(`<circle cx="7" cy="6" r="2.2"/><path d="M7 8.5v6M4 11h6M7 14.5l-2.5 5M7 14.5l2.5 5"/><path d="M21 12h-8M16 9l-3 3 3 3"/>`),
  move: S(`<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>`),
  stop: S(`<circle cx="12" cy="12" r="8"/><path d="M8 8l8 8"/>`),
  sabotage: S(`<path d="M14.5 5.5l4 4-9 9H5.5v-4z"/><path d="M12.5 7.5l4 4"/>`),
  guard: S(`<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>`),
  gateOpen: S(`<path d="M4 20V5M20 20V5"/><path d="M4 8l7 3M4 15l7 3"/>`),
  gateClose: S(`<path d="M4 20V5M20 20V5M4 9h16M4 15h16M4 9l16 6"/>`),
  fence: S(`<path d="M5 20V6l1.5-2L8 6v14M16 20V6l1.5-2L19 6v14M3 10h18M3 15h18"/>`),
};
