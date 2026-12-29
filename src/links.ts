import type { Link, LinkStyle, MetroMap, Station, Vec } from "./types";
import { markerPts, once, perDraw, scaleOf } from "./bundle";
import { refresh } from "./panel";
import { app, commit, onlySelected } from "./state";
import { scheduleSave } from "./storage";
import { tidyName } from "./stations";
import { toast } from "./toast";
import { clone, round1, round2, uid } from "./util";

/* 이름이 다른 두 역을 잇는 환승통로. 역을 옮기면 저절로 따라온다 */

export const LINK_STYLES: [LinkStyle, string][] = [
  ["bar", "대롱"],
  ["open", "비치는 대롱"],
  ["solid", "실선"],
  ["dot", "동그란 점선"],
  ["dash", "짧은 점선"],
  ["tick", "촘촘한 점선"],
];

/** 이음 고리의 치수. 굵기 13인 선에서의 값이다. */
export const BAR = { out: 13.4, in: 10.8, dot: 6.3, w: 13, edge: 2.6 };

/** 검은 테두리를 두른 통로인지 */
export const isTube = (k: LinkStyle) => k == "bar" || k == "open";

const stationOf = (id: string) => app.map.stations.find((s) => s.id == id);

/* 역 표시의 바깥 반지름과, 대롱의 흰 속이 시작되는 곳 */
const edgeOf = (s: Station, z = scaleOf(s)): [number, number] =>
  s.mk == "cap"
    ? [17.5 * z, 10 * z]
    : s.mk == "bar"
      ? [BAR.out * z, 8.4 * z]
      : s.mk == "ring"
        ? [13.25 * z, 7 * z]
        : [6.5 * z, 0];

export interface Joint {
  a: Station;
  b: Station;
  /** 이어지는 두 점과 그 사이의 거리, 방향 */
  p: Vec;
  q: Vec;
  len: number;
  u: Vec;
  /** 굵기와 배율 */
  w: number;
  /** 대롱의 테두리 굵기 */
  e: number;
  z: number;
}

/** 두 역에서 서로 가장 가까운 점끼리 잇는다. 역이 없거나 겹쳐 있으면 null. */
export function jointOf(l: Link): Joint | null {
  const a = stationOf(l.a),
    b = stationOf(l.b);
  if (!a || !b) return null;
  let best: { p: Vec; q: Vec; d: number } | null = null;
  for (const p of markerPts(a))
    for (const q of markerPts(b)) {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (!best || d < best.d - 0.01) best = { p, q, d };
    }
  if (!best || best.d < 1) return null;
  const { p, q, d } = best,
    z = Math.min(scaleOf(a), scaleOf(b));
  return {
    a,
    b,
    p,
    q,
    len: d,
    u: [(q[0] - p[0]) / d, (q[1] - p[1]) / d],
    z,
    e: l.e ?? round1((l.k == "open" && a.mk == "cap" && b.mk == "cap" ? 4.5 : BAR.edge) * z),
    /* 비치는 대롱은 역의 테두리와 나란히 이어지게 역만큼 굵게 */
    w:
      (l.w ?? (l.k == "open" ? round1(2 * Math.min(edgeOf(a)[0], edgeOf(b)[0])) : 0)) ||
      round1((l.k == "bar" ? BAR.w : l.k == "solid" ? 4 : l.k == "tick" ? 6.5 : 5) * z),
  };
}

const cut = (j: Joint, from: number, to: number) =>
  `M${round1(j.p[0] + j.u[0] * from)} ${round1(j.p[1] + j.u[1] * from)}L${round1(j.p[0] + j.u[0] * to)} ${round1(j.p[1] + j.u[1] * to)}`;

/* 비치는 대롱의 두 테두리 */
function rails(j: Joint) {
  const h = Math.max(0, (j.w - j.e) / 2);
  return [h, -h].map((o) => cut({ ...j, p: [j.p[0] - j.u[1] * o, j.p[1] + j.u[0] * o] }, 0, j.len)).join("");
}

/** 역 표시보다 먼저 그리는 부분: 대롱의 테두리나 실선, 점선. */
export function linkUnder(l: Link): string {
  const j = jointOf(l);
  if (!j) return "";
  const { len, w, z } = j;
  if (l.k == "bar")
    return `<path d="${cut(j, 0, len)}" stroke="#000" stroke-width="${round2(w)}" stroke-linecap="round"/>`;
  if (l.k == "open") return `<path d="${rails(j)}" stroke="#000" stroke-width="${round2(j.e)}"/>`;
  if (l.k == "solid") return `<path d="${cut(j, 0, len)}" stroke="${l.color}" stroke-width="${round2(w)}"/>`;
  /* 촘촘한 점선은 고리에 바로 붙인다 */
  const space = l.k == "tick" ? 0 : 3 * z,
    from = edgeOf(j.a)[0] + space,
    to = len - edgeOf(j.b)[0] - space;
  if (to - from < w) return "";
  if (l.k == "dot") {
    /* 양 끝에 점이 꼭 오게 간격을 맞춘다 */
    const L = to - from - w,
      n = Math.max(1, Math.round(L / (w * 1.9)));
    return `<path d="${cut(j, from + w / 2, to - w / 2 + 0.1)}" stroke="${l.color}" stroke-width="${round2(w)}" stroke-linecap="round" stroke-dasharray="0 ${round2(L / n)}"/>`;
  }
  /* 토막의 길이와, 토막에 견준 틈 */
  const [long, open] = l.k == "tick" ? [0.5, 1] : [1.6, 0.65],
    n = Math.max(1, Math.round(((to - from) / w / long + open) / (1 + open))),
    d = (to - from) / (n + (n - 1) * open);
  return `<path d="${cut(j, from, to)}" stroke="${l.color}" stroke-width="${round2(w)}" stroke-dasharray="${round2(d)} ${round2(d * open)}"/>`;
}

/** 역 표시 위에 덧그려 두 고리의 속을 하나로 트는 부분. */
export function linkOver(l: Link): string {
  const j = l.k == "bar" ? jointOf(l) : null;
  if (!j) return "";
  const a = edgeOf(j.a)[1],
    b = edgeOf(j.b)[1],
    w = Math.max(1, j.w - 2 * (l.e ?? BAR.edge * j.z));
  return j.len - a - b > 0
    ? `<path d="${cut(j, a, j.len - b)}" stroke="#fff" stroke-width="${round2(w)}"/>`
    : "";
}

/** 통로를 누를 수 있는 자리. 비치는 대롱은 속의 노선을 가리지 않게 테두리만. */
export const jointData = (j: Joint, l: Link) => (l.k == "open" ? rails(j) : cut(j, 0, j.len));
export const jointGrip = (j: Joint, l: Link) => (l.k == "open" ? j.e : j.w);

/** 이 역에 이어진 통로들과 건너편 역. */
export const linksAt = (s: Station) =>
  app.map.links.flatMap((l) => {
    const o = l.a == s.id ? stationOf(l.b) : l.b == s.id ? stationOf(l.a) : undefined;
    return o ? [{ l, o }] : [];
  });

/* ---- 고치기 ---- */

const done = () => {
  refresh();
  scheduleSave();
};

/** 다음에 누르는 역과 잇기를 기다린다. */
export function startLink(k: LinkStyle) {
  if (!onlySelected("st")) return;
  app.gather = false;
  app.linking = k;
  refresh();
}

/* 대롱이나 실선, 촘촘한 점선이 닿는 역은 색 점이 든 고리로 바꾼다. 여러 노선의 캡슐은 그대로 둔다 */
function fitEnds(l: Link) {
  for (const s of [stationOf(l.a), stationOf(l.b)]) {
    if (!s) continue;
    if (isTube(l.k) ? s.mk != "cap" : (l.k == "solid" || l.k == "tick") && s.mk == "dot") s.mk = "bar";
    tidyName(s, true);
  }
}

/** 두 역을 잇는다. 이미 이어져 있으면 모양만 바꾼다. */
export function connect(a: string, b: string, k: LinkStyle) {
  app.linking = null;
  if (a == b || !stationOf(a) || !stationOf(b)) {
    refresh();
    return;
  }
  commit();
  let l = app.map.links.find((l) => (l.a == a && l.b == b) || (l.a == b && l.b == a));
  if (l) {
    l.k = k;
    delete l.w;
    delete l.e;
  } else
    app.map.links.push(
      (l = { id: uid(), a, b, k, color: k == "solid" || k == "tick" ? "#000000" : "#3A3F45" }),
    );
  fitEnds(l);
  app.sel = [{ t: "lk", id: l.id }];
  app.tab = "prop";
  done();
  toast("두 역을 이었어요");
}

/** 고른 통로의 모양을 바꾼다. 모양마다 알맞은 굵기가 달라 굵기는 처음으로 돌린다. */
export function restyle(l: Link, k: LinkStyle) {
  l.k = k;
  delete l.w;
  delete l.e;
  fitEnds(l);
}

/** 없어진 역의 통로를 지운다. */
export function pruneLinks() {
  app.map.links = app.map.links.filter((l) => stationOf(l.a) && stationOf(l.b));
}

/** 합쳐진 역의 통로를 남은 역으로 옮긴다. 합친 역끼리 잇던 것은 없앤다. */
export function mergeLinks(from: string[], to: string) {
  const f = (id: string) => (from.includes(id) ? to : id),
    seen = new Set<string>();
  app.map.links = app.map.links.filter((l) => {
    l.a = f(l.a);
    l.b = f(l.b);
    const k = [l.a, l.b].sort().join();
    if (l.a == l.b || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** 함께 복제한 역끼리는 통로도 복제한다. ids는 원래 id에서 새 id로. */
export function copyLinks(ids: Map<string, string>) {
  for (const l of [...app.map.links]) {
    const a = ids.get(l.a),
      b = ids.get(l.b);
    if (a && b) app.map.links.push({ ...clone(l), id: uid(), a, b });
  }
}

/** 이름이 피해야 할 통로들. 한 번 그리는 동안에는 한 번만 센다. */
export function linkSegments() {
  if (!found) perDraw.push((found = new Map()));
  return once(found, app.map, segments);
}

type Segment = { a: Vec; b: Vec; r: number };
let found: Map<MetroMap, Segment[]> | null = null;

const segments = (m: MetroMap) =>
  m.links.flatMap((l): Segment[] => {
    const j = jointOf(l);
    return j ? [{ a: j.p, b: j.q, r: j.w / 2 + 2 }] : [];
  });
