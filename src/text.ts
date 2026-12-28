import type { Box, Icon, Label, Station, TextRun } from "./types";
import { markerPts, marksOf, scaleOf } from "./bundle";
import { iconRatio, underWork } from "./icons";
import { app } from "./state";
import { FONT } from "./util";

const measure = document.createElement("canvas").getContext("2d")!;

export const fontOf = (t: TextRun) => `${t.i ? "italic " : ""}${t.w} ${t.s}px ${FONT}`;

export const widthOf = (t: TextRun) => {
  measure.font = fontOf(t);
  return measure.measureText(t.t).width - t.t.length * t.s * 0.02;
};

export function stationText(s: Station): TextRun[] {
  const r: TextRun[] = [],
    k = s.size > 25 ? 19 : (19 * s.size) / 23,
    b = Math.min(19, Math.max(k, 11)),
    x = s.pts[0][0] + s.dx,
    /* 아직 짓고 있는 역은 이름도 옅게 */
    ink = app.map.paths.some(underWork) && marksOf(s).every((m) => m.wip) ? "#7A7F85" : "#000000";
  let y = s.pts[0][1] + s.dy;
  const add = (text: string, z: number, w: number, c?: string) => {
    for (const t of text.split("\n")) {
      if (!t) continue;
      if (r.length) y += z * 1.09;
      r.push({ t, s: z, w, c: c || ink, x, y, a: s.al });
    }
  };
  add(s.ko, s.size, 700);
  add(s.koSub, b * 0.9, 700);
  add(s.en, b, s.bold ? 600 : 400);
  add(s.enSub, b * 0.74, 400);
  add(s.note, b * 0.92, 700, "#FA1E0E");
  return r;
}

export function labelText(l: Label): TextRun[] {
  const base = { s: l.size, w: l.wt, c: l.color, x: l.x, a: l.al },
    r: TextRun[] = [];
  if (l.ko) r.push({ ...base, t: l.ko, y: l.y });
  if (l.en) r.push({ ...base, t: l.en, y: l.y + (l.ko ? l.size : 0), i: l.it });
  if (l.rot) for (const t of r) t.rot = { a: l.rot, x: l.x, y: l.y };
  return r;
}

export function boxOf(T: TextRun[]): Box | null {
  if (!T.length) return null;
  let x = 1e9,
    X = -1e9;
  for (const t of T) {
    const w = widthOf(t),
      l = t.a == "end" ? t.x - w : t.a == "middle" ? t.x - w / 2 : t.x;
    x = Math.min(x, l);
    X = Math.max(X, l + w);
  }
  const y = T[0].y - T[0].s * 0.88,
    last = T[T.length - 1],
    Y = last.y + last.s * 0.25;
  return { x, y, w: X - x, h: Y - y };
}

/* 역 이름 첫 줄 옆에 붙는 아이콘: 이름이 바뀌거나 움직여도 따라간다 */
export function stationIcons(s: Station): { k: string; z: number; w: number; x: number; y: number }[] {
  const K = s.ic || [];
  if (!K.length) return [];
  const t: TextRun = stationText(s)[0] || {
      t: "",
      s: s.size,
      w: 700,
      c: "",
      x: s.pts[0][0] + s.dx,
      y: s.pts[0][1] + s.dy,
      a: s.al,
    },
    z = t.s * 1.04,
    w = t.t ? widthOf(t) : 0,
    d = t.a == "end" ? -1 : 1,
    x = t.a == "middle" ? t.x + w / 2 : t.x + w * d;
  let g = 6;
  return K.map((k) => {
    const w = z * iconRatio(k),
      o = { k, z, w, x: x + d * (g + w / 2), y: t.y - t.s * 0.35 };
    g += w + 4;
    return o;
  });
}

export function stationBox(s: Station): Box | null {
  const b = boxOf(stationText(s)),
    I = stationIcons(s);
  if (!I.length) return b;
  const X = I.flatMap((i) => [i.x - i.w / 2, i.x + i.w / 2]),
    Y = I.flatMap((i) => [i.y - i.z / 2, i.y + i.z / 2]);
  if (b) {
    X.push(b.x, b.x + b.w);
    Y.push(b.y, b.y + b.h);
  }
  const x = Math.min(...X),
    y = Math.min(...Y);
  return { x, y, w: Math.max(...X) - x, h: Math.max(...Y) - y };
}

export const iconBox = (i: Icon): Box => {
  const w = i.size * iconRatio(i.kind);
  return { x: i.x - w / 2, y: i.y - i.size / 2, w, h: i.size };
};

export function markerBox(s: Station) {
  const P = markerPts(s),
    X = P.map((p) => p[0]),
    Y = P.map((p) => p[1]),
    r =
      s.mk == "dot"
        ? 7 * Math.max(1, scaleOf(s))
        : (s.mk == "cap" ? 17 : s.mk == "bar" ? 13 : 12) * scaleOf(s);
  return { l: Math.min(...X) - r, r: Math.max(...X) + r, t: Math.min(...Y) - r, b: Math.max(...Y) + r };
}

/** 역 표시가 차지하는 네모. */
export function tidyBox(s: Station): Box {
  const k = markerBox(s);
  return { x: k.l, y: k.t, w: k.r - k.l, h: k.b - k.t };
}

/** 이름을 역의 어느 쪽에 둘지. d는 "n", "se" 같은 방위. */
export function placeName(s: Station, d: string) {
  const k = markerBox(s),
    g = 11,
    dx = d.includes("e") ? 1 : d.includes("w") ? -1 : 0,
    dy = d.includes("s") ? 1 : d.includes("n") ? -1 : 0;
  s.al = dx > 0 ? "start" : dx < 0 ? "end" : "middle";
  s.dx = s.dy = 0;
  const b = boxOf(stationText(s)) || { y: 0, h: 0 },
    p = s.pts[0];
  const X = dx > 0 ? k.r + (dy ? 0 : g) : dx < 0 ? k.l - (dy ? 0 : g) : (k.l + k.r) / 2,
    T = dy > 0 ? k.b + g : dy < 0 ? k.t - g - b.h : (k.t + k.b - b.h) / 2;
  s.dx = Math.round(X - p[0]);
  s.dy = Math.round(T - b.y);
}
