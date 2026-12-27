import type { BuiltinIcon, Line, LineStyle, Logo } from "./types";
import { app, visible } from "./state";
import { esc, uid } from "./util";

/* [이름, 바탕색, 그림] */
export const ICONS = {
  air: [
    "공항",
    "#2350C4",
    () =>
      `<path fill="#fff" d="M12 2c1 0 1.6 1.2 1.6 2.6V9L21 13.6V16l-7.4-2.3v4.1l2.4 1.9v1.8l-4-1.2-4 1.2v-1.8l2.4-1.9v-4.1L3 16v-2.4L10.4 9V4.6C10.4 3.2 11 2 12 2z"/>`,
  ],
  port: [
    "항구",
    "#0E7C86",
    () =>
      `<path fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M12 7.4V21M8 11h8M3.6 13.6C4 18 7.5 20.6 12 21c4.5-.4 8-3 8.4-7.4"/><circle cx="12" cy="5" r="2.4" fill="none" stroke="#fff" stroke-width="2.2"/>`,
  ],
  hsr: [
    "고속열차",
    "#C2187A",
    (c: string) =>
      `<path fill="#fff" d="M1.5 6.5H11c5 0 9 3.5 11.2 7.6.6 1.3-.1 2.4-1.5 2.4H1.5z"/><path fill="${c}" d="M13 8.9c2.3.4 4.2 1.6 5.5 3.1H13zM8 8.9h2.8V12H8zM3.2 8.9H6V12H3.2z"/><path stroke="#fff" stroke-width="1.8" stroke-linecap="round" d="M2.5 20h19"/>`,
  ],
  rail: [
    "일반철도",
    "#3A3F45",
    (c: string) =>
      `<path stroke="#fff" stroke-width="2.2" stroke-linecap="round" d="M8 17l-2.5 4M16 17l2.5 4M7 19.2h10"/><rect x="5" y="2.5" width="14" height="14.5" rx="3" fill="#fff"/><path fill="${c}" d="M7.5 5.5h9V10h-9z"/><circle cx="8.7" cy="13.5" r="1.3" fill="${c}"/><circle cx="15.3" cy="13.5" r="1.3" fill="${c}"/>`,
  ],
} satisfies Record<string, [string, string, (c: string) => string]>;

export const isBuiltin = (k: string): k is BuiltinIcon => Object.hasOwn(ICONS, k);

/* 직접 올린 로고: 지도(map.logos)에 한 번만 담고, 아이콘은 "u-…" id로 가리킨다 */
const logoOf = (k: string) => app.map.logos.find((l) => l.id === k);

export const iconKinds = (): string[] => [...Object.keys(ICONS), ...app.map.logos.map((l) => l.id)];

export const iconRatio = (k: string) => logoOf(k)?.ar || 1;

const ENGLISH: Record<BuiltinIcon, string> = {
  air: "Airport",
  port: "Port",
  hsr: "High-speed Rail",
  rail: "Railway",
};

/** 범례에 쓸 아이콘의 뜻. 고치지 않았으면 기본 이름 */
export const iconNote = (k: string) => {
  const n = app.map.legend.ic?.[k];
  return {
    ko: n?.ko ?? (isBuiltin(k) ? ICONS[k][0] : (logoOf(k)?.name ?? "")),
    en: n?.en ?? (isBuiltin(k) ? ENGLISH[k] : ""),
    on: !n?.off,
  };
};

/** 지금 지도에 보이는 아이콘의 종류와 색. */
export function usedIcons(): { k: string; c?: string }[] {
  const at = visible.st === false ? [] : app.map.stations.flatMap((s) => s.ic || []),
    free = visible.ico === false ? [] : app.map.icons;
  return iconKinds().flatMap((k) => {
    if (at.includes(k)) return [{ k }];
    const i = free.find((i) => i.kind == k);
    return i ? [{ k, c: i.color }] : [];
  });
}

export const LOGO_SRC = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+\/=]+$/;

/* PNG로 내보낼 때는 그림 속 그림이 빠지지 않도록 로고를 캔버스에 따로 그린다 */
export function iconSvg(k: string, x: number, y: number, z: number, c?: string): string {
  const f = (v: number) => Math.round(v * 10) / 10,
    L = logoOf(k);
  if (L) {
    const w = z * L.ar,
      b = { x: f(x - w / 2), y: f(y - z / 2), w: f(w), h: f(z) };
    if (app.logoSink) {
      app.logoSink.push({ src: L.src, ...b });
      return "";
    }
    return `<image x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none" xlink:href="${L.src}"/>`;
  }
  if (!isBuiltin(k)) return "";
  c ??= ICONS[k][1];
  return `<g transform="translate(${f(x - z / 2)} ${f(y - z / 2)}) scale(${Math.round((z / 32) * 1000) / 1000})"><rect width="32" height="32" rx="7" fill="${c}"/><g transform="translate(4 4)">${ICONS[k][2](c)}</g></g>`;
}

export const iconLabel = (k: string) => {
  const L = logoOf(k);
  return L
    ? `<img src="${L.src}" alt="" style="height:24px;max-width:64px;object-fit:contain;flex:none"><span class="el">${esc(L.name)}</span>`
    : `<svg width="24" height="24" viewBox="0 0 24 24" style="flex:none">${iconSvg(k, 12, 12, 24)}</svg>${isBuiltin(k) ? ICONS[k][0] : ""}`;
};

/* 로고는 작게 줄여 담아 저장 공간을 아낀다 */
export async function readLogo(f: File): Promise<Logo> {
  const u = URL.createObjectURL(f);
  try {
    const i = await new Promise<HTMLImageElement>((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = no;
      i.src = u;
    });
    const w = i.naturalWidth || 320,
      h = i.naturalHeight || 320,
      vec = /svg/.test(f.type);
    let m = vec ? 320 : Math.min(320, Math.max(w, h)),
      src = "";
    for (; ; m *= 0.75) {
      const k = m / Math.max(w, h),
        c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      const x = c.getContext("2d")!;
      x.imageSmoothingQuality = "high";
      x.drawImage(i, 0, 0, c.width, c.height);
      src = c.toDataURL("image/png");
      if (src.length > 120000) {
        const q = c.toDataURL("image/webp", 0.9);
        if (q.length < src.length) src = q;
      }
      if (src.length <= 120000 || m < 64) break;
    }
    return {
      id: "u-" + uid(),
      name: f.name.replace(/\.[^.]*$/, "").slice(0, 40) || "로고",
      src,
      ar: Math.min(8, Math.max(0.125, Math.round((w / h) * 1000) / 1000)),
    };
  } finally {
    URL.revokeObjectURL(u);
  }
}

/* 실선, 점선, 철도 무늬(테두리 안에 흰 토막) */
export const LINE_STYLES: [LineStyle, string][] = [
  ["solid", "실선"],
  ["dash", "점선"],
  ["rail", "철도 무늬"],
];

export function lineSvg(d: string, c: string, w: number, sty?: LineStyle) {
  const a = `d="${d}" fill="none" stroke-linejoin="round"`;
  if (sty == "dash")
    return `<path ${a} stroke="${c}" stroke-width="${w}" stroke-dasharray="${w * 1.6} ${w}"/>`;
  if (sty == "rail")
    return `<path ${a} stroke="${c}" stroke-width="${w}"/><path ${a} stroke="#fff" stroke-width="${w * 0.56}" stroke-dasharray="${w * 1.6} ${w * 1.6}"/>`;
  return `<path ${a} stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
}

export const chipStyle = (l: Line) =>
  l.sty == "dash"
    ? `repeating-linear-gradient(${l.color} 0 6px,transparent 6px 10px)`
    : l.sty == "rail"
      ? `repeating-linear-gradient(#fff 0 5px,${l.color} 5px 10px);box-shadow:inset 0 0 0 2px ${l.color}`
      : l.color;
