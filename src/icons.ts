import type { BuiltinIcon, Line, LineStyle, Logo, MapPath, TextRun } from "./types";
import { app, lineOf, visible } from "./state";
import { esc, round1, round2, uid } from "./util";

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
  bus: [
    "고속버스터미널",
    "#D4620A",
    (c: string) =>
      `<path fill="#fff" d="M3.5 4.5h15.2c1.5 0 2.4.8 2.8 2.2l1.2 4.6c.2.7.3 1.3.3 2v3.2c0 .8-.6 1.4-1.4 1.4H2.4C1.6 17.9 1 17.3 1 16.5V7c0-1.5 1-2.5 2.5-2.5z"/><path fill="${c}" d="M3.3 7h4v4.2h-4zM8.9 7h4v4.2h-4zM14.5 7h4.4l1.1 4.2h-5.5z"/><circle cx="6.5" cy="18" r="2.7" fill="#fff" stroke="${c}" stroke-width="1.6"/><circle cx="17.5" cy="18" r="2.7" fill="#fff" stroke="${c}" stroke-width="1.6"/>`,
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
  bus: "Express Bus Terminal",
};

/* ---- 노선 번호 동그라미 ---- */

export const signKind = (l: Line) => "n-" + l.id;

/** 노선 굵기에 어울리는 동그라미 크기. */
export const signSize = (l: Line) => Math.round(Math.max(36, Math.min(80, l.w * 3.4)));

/** 노선 번호 아이콘이면 그 노선. */
export const signLine = (k: string) => (k.startsWith("n-") ? lineOf(k.slice(2)) : undefined);

/** 동그라미 안에 쓸 말. 적어 두지 않았으면 이름에서 딴다: 2호선은 2, 경의중앙선은 경의 중앙. */
export function signOf(l: Pick<Line, "ko" | "sign">) {
  if (l.sign) return l.sign;
  const n = /^(\d+)호선$/.exec(l.ko.trim());
  if (n) return n[1];
  const t = l.ko.replace(/(호?선|경전철|철도|라인)$/, "").replace(/[\s·・]+/g, "") || l.ko;
  return t.length < 4 ? t : t.slice(0, 2) + " " + t.slice(2, 4);
}

/** 아직 짓고 있는 구간인지. */
export const underWork = (p: MapPath) => !!(p.wip || lineOf(p.line)?.wip);

const signSvg = (l: Line, x: number, y: number, z: number) =>
  `<circle cx="${round1(x)}" cy="${round1(y)}" r="${round1(z / 2)}" fill="${l.color}"/>`;

/** 동그라미 안의 글자. 띄어쓰기가 있으면 두 줄로 쓴다. */
export function signText(l: Line, x: number, y: number, z: number): TextRun[] {
  const W = signOf(l).trim().split(/\s+/).filter(Boolean),
    R = W.length > 2 ? [W[0], W.slice(1).join(" ")] : W,
    /* 한글은 정사각형, 숫자와 로마자는 그 0.6배쯤 차지한다 */
    wide = Math.max(1, ...R.map((t) => [...t].reduce((n, c) => n + (c > "\u2e80" ? 0.92 : 0.62), 0))),
    s = Math.min(z * (R.length > 1 ? 0.36 : 0.62), (z * (R.length > 1 ? 0.76 : 0.84)) / wide),
    [r, g, b] = [1, 3, 5].map((i) => parseInt(l.color.slice(i, i + 2), 16)),
    c = r * 0.3 + g * 0.59 + b * 0.11 > 205 ? "#000000" : "#FFFFFF";
  return R.map((t, i) => ({
    t,
    s: round2(s),
    w: 700,
    c,
    x: round1(x),
    y: round1(y + s * 0.36 + (i - (R.length - 1) / 2) * s * 1.06),
    a: "middle",
  }));
}

/* ---- 건설 중인 선 ---- */

export const wipWidth = (w: number) => Math.max(2, w * 0.3);

/** 아직 짓고 있는 구간: 노선 색의 가는 점선. */
export const wipSvg = (d: string, c: string, w: number) => {
  const t = round2(wipWidth(w));
  return `<path d="${d}" fill="none" stroke-linejoin="round" stroke="${c}" stroke-width="${t}" stroke-dasharray="${round2(t * 2.4)} ${round2(t * 1.7)}"/>`;
};

/** 범례 항목에 쓸 말. 고치지 않았으면 노선이나 아이콘의 이름 */
export const iconNote = (k: string) => {
  const n = app.map.legend.ic?.[k],
    l = k.startsWith("l-") ? lineOf(k.slice(2)) : undefined,
    e = k.startsWith("e-") ? app.map.express.find((e) => "e-" + e.id == k) : undefined;
  return {
    z: n?.z || 1,
    c: n?.c || "#000000",
    ko:
      n?.ko ??
      l?.ko ??
      e?.ko ??
      (k == "wip"
        ? "건설 중"
        : k == "walk"
          ? "환승통로"
          : isBuiltin(k)
            ? ICONS[k][0]
            : (logoOf(k)?.name ?? "")),
    en:
      n?.en ??
      l?.en ??
      e?.en ??
      (k == "wip" ? "Under Construction" : k == "walk" ? "Transfer Passage" : isBuiltin(k) ? ENGLISH[k] : ""),
    on: l ? l.leg : !n?.off,
  };
};

/** 지금 지도에 보이는 아이콘의 종류와 색. 건설 중인 구간이 있으면 "wip"도 들어간다. */
export function usedIcons(): { k: string; c?: string }[] {
  const at = visible.st === false ? [] : app.map.stations.flatMap((s) => s.ic || []),
    free = visible.ico === false ? [] : app.map.icons;
  const wip = visible.line !== false && app.map.paths.some((p) => p.k == "line" && underWork(p));
  const walk = visible.st === false ? undefined : app.map.links.find((l) => l.k != "bar");
  return [...(wip ? ["wip"] : []), ...(walk ? ["walk"] : []), ...iconKinds()].flatMap((k) => {
    if (k == "walk") return [{ k, c: walk!.color }];
    if (k == "wip" || at.includes(k)) return [{ k }];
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
  if (k == "wip") return wipSvg(`M${f(x - z / 2)} ${f(y)}h${f(z)}`, "#6B747D", z / 3);
  if (k == "walk") {
    const round = app.map.links.find((l) => l.k != "bar")?.k != "dash";
    return `<path d="M${f(x - z / 2 + z * 0.06)} ${f(y)}h${f(z * 0.88 + 0.1)}" stroke="${c ?? "#3A3F45"}" stroke-width="${f(z * 0.12)}"${round ? ` stroke-linecap="round" stroke-dasharray="0 ${round2(z * 0.22)}"` : ` stroke-dasharray="${round2(z * 0.24)} ${round2(z * 0.08)}"`}/>`;
  }
  const n = signLine(k);
  if (n) return signSvg(n, x, y, z);
  if (!isBuiltin(k)) return "";
  c ??= ICONS[k][1];
  return `<g transform="translate(${f(x - z / 2)} ${f(y - z / 2)}) scale(${Math.round((z / 32) * 1000) / 1000})"><rect width="32" height="32" rx="7" fill="${c}"/><g transform="translate(4 4)">${ICONS[k][2](c)}</g></g>`;
}

export const iconLabel = (k: string) => {
  const L = logoOf(k);
  return L
    ? `<img src="${L.src}" alt="" style="height:24px;max-width:64px;object-fit:contain;flex:none"><span class="el">${esc(L.name)}</span>`
    : `<svg width="24" height="24" viewBox="0 0 24 24" style="flex:none">${iconSvg(k, 12, 12, 24)}</svg>${isBuiltin(k) ? ICONS[k][0] : k == "wip" ? "건설 중인 구간" : k == "walk" ? "환승통로" : ""}`;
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

/* 실선, 점선, 철도 무늬(테두리 안에 흰 토막), 두 줄(속이 흰 선), 속 점선(안에 연한 토막) */
export const LINE_STYLES: [LineStyle, string][] = [
  ["solid", "실선"],
  ["dash", "점선"],
  ["rail", "철도"],
  ["twin", "두 줄"],
  ["inlay", "속 점선"],
];

/** 속 점선의 연한 토막. 끝이 둥글다. */
export const inlay = (d: string, w: number, dashes: string, x = "") =>
  `<path d="${d}" fill="none" stroke-linejoin="round" stroke="#fff" stroke-opacity=".5" stroke-width="${round2(w * INLAY)}" stroke-dasharray="${dashes}"${x} style="stroke-linecap:round"/>`;

/** 선 굵기에 견준 토막의 굵기. */
export const INLAY = 0.62;

export function lineSvg(d: string, c: string, w: number, sty?: LineStyle) {
  const a = `d="${d}" fill="none" stroke-linejoin="round"`;
  if (sty == "dash")
    return `<path ${a} stroke="${c}" stroke-width="${w}" stroke-dasharray="${w * 1.6} ${w}"/>`;
  if (sty == "rail")
    return `<path ${a} stroke="${c}" stroke-width="${w}"/><path ${a} stroke="#fff" stroke-width="${w * 0.56}" stroke-dasharray="${w * 1.6} ${w * 1.6}"/>`;
  const body = `<path ${a} stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
  if (sty == "inlay")
    return (
      body + inlay(d, w, `${round2(w * 2.3)} ${round2(w * 3.7)}`, ` stroke-dashoffset="${round2(-w * 0.86)}"`)
    );
  return sty == "twin"
    ? body + `<path ${a} stroke="#fff" stroke-width="${round2(w * 0.5)}" stroke-linecap="round"/>`
    : body;
}

export const chipStyle = (l: Line) =>
  l.sty == "dash"
    ? `repeating-linear-gradient(${l.color} 0 6px,transparent 6px 10px)`
    : l.sty == "rail"
      ? `repeating-linear-gradient(#fff 0 5px,${l.color} 5px 10px);box-shadow:inset 0 0 0 2px ${l.color}`
      : l.sty == "twin"
        ? `linear-gradient(90deg,${l.color} 30%,#fff 30% 70%,${l.color} 70%)`
        : l.sty == "inlay"
          ? `linear-gradient(#fff8,#fff8) center/60% 50% no-repeat,${l.color}`
          : l.color;
