import type { Box, Icon, Label, MetroMap, Slab, Station, TextRun, Turn, Vec } from "./types";
import { markerPts, marksOf, once, perDraw, scaleOf } from "./bundle";
import { hostsOf } from "./geometry";
import { iconRatio, signText, underWork } from "./icons";
import { app, lineOf } from "./state";
import { halfWidth } from "./thru";
import { FONT, round1 } from "./util";

/* ---- 기울인 네모 ---- */

export function spin([x, y]: Vec, r: Turn, back?: boolean): Vec {
  const a = ((back ? -r.a : r.a) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [r.x + (x - r.x) * c - (y - r.y) * s, r.y + (x - r.x) * s + (y - r.y) * c];
}

const cornersOf = (b: Slab): Vec[] => {
  const P: Vec[] = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h],
  ];
  return b.rot ? P.map((p) => spin(p, b.rot!)) : P;
};

export function inSlab(p: Vec, b: Slab) {
  const q = b.rot ? spin(p, b.rot, true) : p;
  return q[0] >= b.x && q[0] <= b.x + b.w && q[1] >= b.y && q[1] <= b.y + b.h;
}

export const turnOf = (r?: Turn) => (r ? ` transform="rotate(${r.a} ${round1(r.x)} ${round1(r.y)})"` : "");

const measure = document.createElement("canvas").getContext("2d")!;

export const fontOf = (t: TextRun) => `${t.i ? "italic " : ""}${t.w} ${t.s}px ${FONT}`;

export const widthOf = (t: TextRun) => {
  measure.font = fontOf(t);
  return measure.measureText(t.t).width - t.t.length * t.s * 0.02;
};

/* 짓고 있는 구간이 하나라도 있는지. 한 번 그리는 동안에는 한 번만 살핀다 */
let found: Map<MetroMap, boolean> | null = null;
function building() {
  if (!found) perDraw.push((found = new Map()));
  return once(found, app.map, (m) => m.paths.some(underWork));
}

export function stationText(s: Station): TextRun[] {
  const r: TextRun[] = [],
    k = s.size > 25 ? 19 : (19 * s.size) / 23,
    b = Math.min(19, Math.max(k, 11)),
    x = s.pts[0][0] + s.dx,
    /* 아직 짓고 있는 역은 이름도 옅게 */
    ink = building() && marksOf(s).every((m) => m.wip) ? "#7A7F85" : "#000000";
  let y = s.pts[0][1] + s.dy;
  const rot = s.rot ? { a: s.rot, x, y } : undefined,
    o = app.map.halo ? app.map.bg : undefined;
  const add = (text: string, z: number, w: number, c?: string) => {
    for (const t of text.split("\n")) {
      if (!t) continue;
      if (r.length) y += z * 1.09;
      r.push({ t, s: z, w, c: c || ink, x, y, a: s.al, ...(rot && { rot }), ...(o && { o }) });
    }
  };
  const nw = app.map.nw ?? 700;
  add(s.ko, s.size, nw);
  add(s.koSub, b * 0.9, nw);
  add(s.en, b, s.bold ? 600 : 400);
  add(s.enSub, b * 0.74, 400);
  add(s.note, b * 0.92, 700, "#FA1E0E");
  return r;
}

export function labelText(l: Label): TextRun[] {
  const base = { s: l.size, w: l.wt, c: l.color, x: l.x, a: l.al },
    r: TextRun[] = [];
  let y = l.y;
  const add = (text: string, s: number, i?: boolean) => {
    for (const t of text.split("\n")) {
      if (!t) continue;
      const last = r.at(-1);
      if (last) y += last.s * 0.25 + s * 0.75;
      r.push({ ...base, t, y, s, ...(i != null && { i }) });
    }
  };
  add(l.ko, l.size);
  add(l.en, (l.size * (l.es ?? 100)) / 100, l.it);
  if (l.rot) for (const t of r) t.rot = { a: l.rot, x: l.x, y: l.y };
  return r;
}

/** 글자 앞에 붙는 노선 번호의 자리와 크기. */
export function labelSign(l: Label) {
  const n = l.n ? lineOf(l.n) : undefined,
    b = n && boxOf(labelText(l));
  if (!n || !b) return null;
  const z = round1(l.size * 1.4);
  return { l: n, x: round1(b.x - l.size * 0.35 - z / 2), y: round1(b.y + b.h / 2), z };
}

/** 그 번호의 글자. */
export function labelSignText(l: Label): TextRun[] {
  const s = labelSign(l);
  return s
    ? signText(s.l, s.x, s.y, s.z).map((t) => (l.rot ? { ...t, rot: { a: l.rot, x: l.x, y: l.y } } : t))
    : [];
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

/** 이름과 그 옆 아이콘이 차지하는 네모. 이름을 기울였으면 함께 기울어 있다. */
export function nameSlab(s: Station): Slab | null {
  const b = boxOf(stationText(s)),
    I = stationIcons(s);
  const rot = s.rot ? { a: s.rot, x: s.pts[0][0] + s.dx, y: s.pts[0][1] + s.dy } : undefined;
  if (!I.length) return b && (rot ? { ...b, rot } : b);
  const X = I.flatMap((i) => [i.x - i.w / 2, i.x + i.w / 2]),
    Y = I.flatMap((i) => [i.y - i.z / 2, i.y + i.z / 2]);
  if (b) {
    X.push(b.x, b.x + b.w);
    Y.push(b.y, b.y + b.h);
  }
  const x = Math.min(...X),
    y = Math.min(...Y);
  return { x, y, w: Math.max(...X) - x, h: Math.max(...Y) - y, ...(rot && { rot }) };
}

/** 기울인 이름까지 모두 들어가는 반듯한 네모. */
export function stationBox(s: Station): Box | null {
  const b = nameSlab(s);
  if (!b?.rot) return b;
  const P = cornersOf(b),
    x = Math.min(...P.map((p) => p[0])),
    y = Math.min(...P.map((p) => p[1]));
  return { x, y, w: Math.max(...P.map((p) => p[0])) - x, h: Math.max(...P.map((p) => p[1])) - y };
}

export const labelSlab = (l: Label): Slab | null => {
  let b = boxOf(labelText(l));
  const s = labelSign(l);
  if (b && s) {
    const x = s.x - s.z / 2,
      y = Math.min(b.y, s.y - s.z / 2);
    b = { x, y, w: b.x + b.w - x, h: Math.max(b.y + b.h, s.y + s.z / 2) - y };
  }
  return b && l.rot ? { ...b, rot: { a: l.rot, x: l.x, y: l.y } } : b;
};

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

/* 직통 띠를 두른 선 위의 역이면 띠의 바깥까지, 아니면 0 */
const bandAt = (s: Station) =>
  Math.max(0, ...hostsOf(s.pts[0], app.map, 4).map((h) => (h.q.thru?.length ? halfWidth(h.q) : 0)));

/** 이름을 역의 어느 쪽에 둘지. d는 "n", "se" 같은 방위. */
export function placeName(s: Station, d: string) {
  const k = markerBox(s),
    g = Math.max(11, bandAt(s) + 6 - 7 * Math.max(1, scaleOf(s))),
    dx = d.includes("e") ? 1 : d.includes("w") ? -1 : 0,
    dy = d.includes("s") ? 1 : d.includes("n") ? -1 : 0;
  if (s.rot) return placeTilted(s, k, dx, dy);
  s.al = dx > 0 ? "start" : dx < 0 ? "end" : "middle";
  s.dx = s.dy = 0;
  const b = boxOf(stationText(s)) || { y: 0, h: 0 },
    p = s.pts[0];
  const X = dx > 0 ? k.r + (dy ? 0 : g) : dx < 0 ? k.l - (dy ? 0 : g) : (k.l + k.r) / 2,
    T = dy > 0 ? k.b + g : dy < 0 ? k.t - g - b.h : (k.t + k.b - b.h) / 2;
  s.dx = Math.round(X - p[0]);
  s.dy = Math.round(T - b.y);
}

/* 기울인 이름은 줄의 가운데가 역을 향하게 두고, 표시와 떨어질 때까지 글자 방향으로 민다 */
function placeTilted(s: Station, k: ReturnType<typeof markerBox>, dx: number, dy: number) {
  const a = (s.rot! * Math.PI) / 180,
    u: Vec = [Math.cos(a), Math.sin(a)],
    n = Math.hypot(dx, dy) || 1,
    D: Vec = [dx / n, dy / n],
    f = u[0] * D[0] + u[1] * D[1],
    c: Vec = [(k.l + k.r) / 2, (k.t + k.b) / 2];
  s.al = f > 0.3 ? "start" : f < -0.3 ? "end" : "middle";
  s.dx = s.dy = 0;
  const b = nameSlab(s);
  if (!b) return;
  /* 역 쪽을 보는 변(가운데 정렬이면 글자의 한가운데)을 표시의 한가운데에 놓았다가 민다 */
  const P = cornersOf(b),
    m = s.al == "start" ? [P[0], P[3]] : s.al == "end" ? [P[1], P[2]] : [P[0], P[2]],
    out = (q: Vec) => q[0] * D[0] + q[1] * D[1],
    straight = s.al != "middle" && !(dx && dy),
    /* 위아래나 양옆에 둘 때는 가장 가까운 귀퉁이가 역을 가리키게 한다. 90°에서는 변의 가운데가 */
    k0 = straight ? 0.5 + Math.abs(Math.sin(2 * a)) / 2 : 0.5,
    [g, h] = out(m[0]) < out(m[1]) ? m : [m[1], m[0]],
    x = c[0] - (g[0] * k0 + h[0] * (1 - k0)),
    y = c[1] - (g[1] * k0 + h[1] * (1 - k0)),
    go: Vec = straight || s.al == "middle" ? D : f > 0 ? u : [-u[0], -u[1]],
    near = Math.min(...P.map((q) => out([q[0] + x, q[1] + y]))),
    half = ((k.r - k.l) / 2) * Math.abs(D[0]) + ((k.b - k.t) / 2) * Math.abs(D[1]),
    edge = out(c) + Math.max(half * (dx && dy ? 0.8 : 1) + 5, bandAt(s) + 4),
    t = Math.max(0, (edge - near) / out(go));
  s.dx = Math.round(x + go[0] * t);
  s.dy = Math.round(y + go[1] * t);
}

/** 이름을 기울인다. 이름이 있던 쪽은 그대로 둔다. */
export function tilt(s: Station, a: number) {
  const at = { dx: s.dx, dy: s.dy, al: s.al };
  let best = "s",
    least = Infinity;
  for (const d of ["n", "s", "e", "w", "ne", "nw", "se", "sw"]) {
    placeName(s, d);
    const v = Math.hypot(s.dx - at.dx, s.dy - at.dy) + (s.al == at.al ? 0 : 8);
    if (v < least - 0.5) {
      least = v;
      best = d;
    }
  }
  if (a) s.rot = a;
  else delete s.rot;
  placeName(s, best);
}
