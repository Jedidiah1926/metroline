import type { Box, Station, TextRun, Transfer, Vec } from "./types";
import { markerPts, marksOf, scaleOf, shownPaths } from "./bundle";
import { expressAt, stopSize } from "./express";
import { hostsOf } from "./geometry";
import { signOf } from "./icons";
import { refresh } from "./panel";
import { METRO } from "./metro";
import { app, commit, lineOf, onlySelected } from "./state";
import { scheduleSave } from "./storage";
import { stationBox, tidyBox, widthOf } from "./text";
import { round1 } from "./util";

/* 지도에 그리지 않은 환승 노선을, 역을 가로지르는 짧은 선과 번호로 알려 준다 */

/** 번호가 놓이는 방위. 짧은 선은 그 반대쪽까지 이어진다. */
export const WAYS: Record<string, Vec> = {
  sw: [-Math.SQRT1_2, Math.SQRT1_2],
  nw: [-Math.SQRT1_2, -Math.SQRT1_2],
  ne: [Math.SQRT1_2, -Math.SQRT1_2],
  se: [Math.SQRT1_2, Math.SQRT1_2],
  w: [-1, 0],
  e: [1, 0],
  s: [0, 1],
  n: [0, -1],
};

export interface Slashes {
  lines: { a: Vec; b: Vec; w: number; c: string }[];
  T: TextRun[];
  /** 번호들을 두르는 네모 */
  box: Box | null;
}

/* "1", "9"처럼 짧은 번호. 이름보다 크게 쓴다 */
const brief = (t: Transfer) => /^[\x21-\x7e]{1,2}$/.test(t.t);

const middle = (s: Station): Vec => {
  const P = markerPts(s);
  return [P.reduce((n, p) => n + p[0], 0) / P.length, P.reduce((n, p) => n + p[1], 0) / P.length];
};

/** 역 가운데에서 짧은 선 끝까지의 길이. 급행선이 옆에 있으면 그 너머까지 간다. */
export function reachOf(s: Station, u: Vec): number {
  if (s.tl) return s.tl;
  let r = 34 * scaleOf(s);
  if (app.map.express.length) {
    const h = hostsOf(s.pts[0], app.map, 14)[0],
      side = h ? u[0] * -Math.sin(h.ang) + u[1] * Math.cos(h.ang) : 0;
    if (Math.abs(side) > 0.3)
      for (const { e } of expressAt(s))
        if (e.off * side > 0 && Math.abs(e.off) < 60)
          r = Math.max(r, (Math.abs(e.off) + stopSize(e) + 5) / Math.abs(side));
  }
  return round1(r);
}

/** 역의 짧은 선과 번호. */
export function slashesOf(s: Station, way = s.td): Slashes {
  const tr = s.tr ?? [],
    r: Slashes = { lines: [], T: [], box: null };
  if (!tr.length) return r;
  const u = WAYS[way ?? "sw"] ?? WAYS.sw,
    c = middle(s),
    w = round1(Math.max(4, Math.max(0, ...marksOf(s).flatMap((m) => m.l?.w ?? [])) * 0.66 || 8.5)),
    L = reachOf(s, u),
    /* 목록의 첫 노선이 왼쪽이나 위에 오게 */
    n: Vec = u[1] ? [-Math.abs(u[1]), (u[0] * u[1] > 0 ? 1 : -1) * Math.abs(u[0])] : [0, -1];
  tr.forEach((t, i) => {
    const k = ((tr.length - 1) / 2 - i) * w,
      o: Vec = [c[0] + n[0] * k, c[1] + n[1] * k],
      back = t.h ? 0 : (s.tl ?? round1(34 * scaleOf(s)));
    r.lines.push({
      a: [o[0] + u[0] * L, o[1] + u[1] * L],
      b: [o[0] - u[0] * back, o[1] - u[1] * back],
      w,
      c: t.c,
    });
  });
  /* 짧은 번호는 한 줄에 나란히, 긴 이름은 한 줄에 하나씩 */
  const rows: Transfer[][] = [];
  for (const t of tr) {
    if (!t.t) continue;
    const last = rows.at(-1);
    if (last && brief(t) && last.every(brief)) last.push(t);
    else rows.push([t]);
  }
  if (!rows.length) return r;
  const run = (t: Transfer): TextRun => ({
      t: t.t,
      s: round1(s.size * (brief(t) ? 1.02 : 0.76)),
      w: 700,
      c: t.c,
      x: 0,
      y: 0,
      a: "start",
    }),
    M = rows.map((R) => {
      const T = R.map(run),
        W = T.map(widthOf),
        g = T[0].s * 0.28;
      return { T, W, g, w: W.reduce((a, b) => a + b, 0) + g * (T.length - 1), h: T[0].s * 1.04 };
    }),
    bw = Math.max(...M.map((m) => m.w)),
    bh = M.reduce((a, m) => a + m.h, 0),
    side = ((tr.length - 1) / 2) * w,
    e: Vec = [c[0] + u[0] * L, c[1] + u[1] * L],
    /* 비스듬하면 선 끝의 옆에, 곧으면 선 끝의 앞에 놓는다 */
    slant = u[0] && u[1],
    gx = slant ? side * Math.abs(n[0]) + w * 0.7 : w * 0.5 + 5,
    gy = slant ? -w * 0.2 : w * 0.5 + 5,
    x = u[0] < 0 ? e[0] - gx - bw : u[0] > 0 ? e[0] + gx : e[0] - bw / 2,
    y = u[1] > 0 ? e[1] + gy : u[1] < 0 ? e[1] - gy - bh : e[1] - bh / 2;
  let top = y;
  for (const m of M) {
    let at = u[0] < 0 ? x + bw - m.w : u[0] > 0 ? x : x + (bw - m.w) / 2;
    m.T.forEach((t, i) => {
      t.x = round1(at);
      t.y = round1(top + t.s * 0.84);
      at += m.W[i] + m.g;
    });
    top += m.h;
    r.T.push(...m.T);
  }
  r.box = { x, y, w: bw, h: bh };
  return r;
}

export const slashSvg = (s: Station) =>
  slashesOf(s)
    .lines.map(
      (l) =>
        `<path d="M${round1(l.a[0])} ${round1(l.a[1])}L${round1(l.b[0])} ${round1(l.b[1])}" stroke="${l.c}" stroke-width="${l.w}" stroke-linecap="round"/>`,
    )
    .join("");

/** 이름이 피해야 할 자리: 번호와, 역 밖으로 나온 짧은 선. */
export function slashBoxes(s: Station): Box[] {
  if (!s.tr?.length) return [];
  const { lines, box } = slashesOf(s),
    c = middle(s),
    out = 14 * scaleOf(s);
  return [
    ...(box ? [box] : []),
    ...lines.flatMap((l) =>
      [l.a, l.b].flatMap((p) => {
        const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
        if (d < out + 4) return [];
        const m: Vec = [
          (p[0] + c[0] + ((p[0] - c[0]) / d) * out) / 2,
          (p[1] + c[1] + ((p[1] - c[1]) / d) * out) / 2,
        ];
        return [p, m].map((q) => ({ x: q[0] - l.w / 2, y: q[1] - l.w / 2, w: l.w, h: l.w }));
      }),
    ),
  ];
}

/* ---- 고치기 ---- */

const cross = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** 번호를 다른 것과 가장 덜 겹치는 쪽에 둔다. */
export function placeSlashes(s: Station) {
  const own = stationBox(s),
    c = middle(s),
    others = app.map.stations.flatMap((o) =>
      o === s || Math.hypot(o.pts[0][0] - c[0], o.pts[0][1] - c[1]) > 500
        ? []
        : [stationBox(o) ?? [], slashBoxes(o), tidyBox(o)].flat(),
    ),
    h = hostsOf(s.pts[0], app.map, 14)[0],
    paths = shownPaths(),
    score = (way: string) => {
      const S = slashesOf(s, way),
        b = S.box,
        u = WAYS[way];
      if (!b) return 0;
      let n = 0;
      /* 노선과 나란하면 겹쳐서 보이지 않는다 */
      if (h && Math.abs(u[0] * -Math.sin(h.ang) + u[1] * Math.cos(h.ang)) < 0.5) n += 5;
      const size = b.w * b.h || 1;
      if (own) {
        n += (2 * cross(own, b)) / size;
        const l = S.lines[0];
        for (const p of [l.a, l.b]) n += cross(own, { x: p[0] - 5, y: p[1] - 5, w: 10, h: 10 }) / 100;
      }
      for (const o of others) n += cross(o, b) / size;
      if (b.x < 0 || b.y < 0 || b.x + b.w > app.map.w || b.y + b.h > app.map.h) n += 2;
      for (let i = 0; i < 9; i++) {
        const p: Vec = [b.x + (b.w * (i % 3)) / 2, b.y + (b.h * Math.floor(i / 3)) / 2],
          k = hostsOf(p, paths, 30)[0];
        if (k && k.d < (lineOf(k.q.line)?.w ?? 13) / 2 + 2) n += 0.15;
      }
      return n;
    };
  let best = "sw",
    least = Infinity;
  for (const way of Object.keys(WAYS)) {
    const n = score(way);
    if (n < least - 0.01) {
      least = n;
      best = way;
    }
  }
  s.td = best;
}

const done = () => {
  refresh();
  scheduleSave();
};

/** 고를 수 있는 노선들: 이 지도의 노선과, 수도권 노선. */
export function transferChoices(s: Station) {
  const on = new Set(marksOf(s).map((m) => m.l?.id)),
    has = (t: string, c: string) => s.tr?.some((x) => x.t == t && x.c == c),
    make = (k: string, l: { ko: string; color: string; sign?: string }) => ({
      k,
      ko: l.ko,
      t: signOf(l).replace(/\s+/g, ""),
      c: l.color,
    });
  const mine = app.map.lines.filter((l) => !on.has(l.id)).map((l) => make("l-" + l.id, l)),
    names = new Set(app.map.lines.map((l) => l.ko)),
    metro = METRO.filter((l) => !names.has(l.ko)).map((l, i) => make("m-" + i, l));
  return { mine: mine.filter((x) => !has(x.t, x.c)), metro: metro.filter((x) => !has(x.t, x.c)) };
}

/** 고른 역에 환승 노선을 하나 더한다. k는 transferChoices의 k이고, "+"면 빈 것을 넣는다. */
export function addTransfer(k: string) {
  const s = onlySelected("st");
  if (!s) return;
  const { mine, metro } = transferChoices(s),
    x = [...mine, ...metro].find((x) => x.k == k);
  if (!x && k != "+") return;
  commit();
  const first = !s.tr?.length;
  s.tr = [...(s.tr ?? []), { t: x?.t ?? "1", c: x?.c ?? "#0052A4" }];
  if (first) {
    if (s.mk == "dot") s.mk = "ring";
    placeSlashes(s);
  }
  done();
}

export function dropTransfer(i: number) {
  const s = onlySelected("st");
  if (!s?.tr?.[i]) return;
  commit();
  s.tr.splice(i, 1);
  if (!s.tr.length) {
    delete s.tr;
    delete s.td;
    delete s.tl;
  }
  done();
}

/** 번호를 둘 쪽을 고른다. "auto"면 덜 겹치는 쪽. */
export function turnSlashes(way: string) {
  const s = onlySelected("st");
  if (!s?.tr) return;
  commit();
  if (way == "auto") {
    delete s.tl;
    placeSlashes(s);
  } else s.td = way;
  done();
}

/** 번호를 끌어 방향과 길이를 바꾼다. */
export function dragSlashes(s: Station, p: Vec) {
  const c = middle(s),
    v: Vec = [p[0] - c[0], p[1] - c[1]],
    dot = (w: string) => v[0] * WAYS[w][0] + v[1] * WAYS[w][1],
    way = Object.keys(WAYS).reduce((a, b) => (dot(b) > dot(a) + 0.01 ? b : a));
  s.td = way;
  delete s.tl;
  const at = reachOf(s, WAYS[way]),
    b = slashesOf(s).box,
    /* 끄는 곳은 번호의 가운데이므로 그만큼 뺀다 */
    more = b
      ? Math.max(0, (b.x + b.w / 2 - c[0]) * WAYS[way][0] + (b.y + b.h / 2 - c[1]) * WAYS[way][1] - at)
      : 0,
    n = Math.round(Math.min(200, Math.max(18 * scaleOf(s), dot(way) - more)));
  /* 알아서 정한 길이와 비슷하면 그대로 둔다 */
  if (Math.abs(n - at) > 5) s.tl = n;
}
