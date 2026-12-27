import type { MapPath, Point, Vec } from "./types";
import { shownPath, steady } from "./bundle";
import { intersect } from "./geometry";
import { app, commit } from "./state";
import { reattach, ride, riders, twins } from "./riders";
import { round1 } from "./util";

/* 옆 노선으로 볼 거리와, 맞춰 줄 어긋남의 한도 */
const BESIDE = 40;
const MOST = 30;

const sub = (a: Point | Vec, b: Point | Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const gap = (a: Point | Vec, b: Point | Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 높이가 어긋난 두 노선의 모서리. */
export interface Uneven {
  q: MapPath;
  i: number;
  o: MapPath;
  j: number;
  /** 두 모서리에서 함께 달리는 쪽 */
  u: Vec;
  /** 지금 보이는 두 모서리 */
  a: Vec;
  b: Vec;
}

/* 꼭짓점 i에서 뻗는 두 다리. 꺾이지 않았으면 비어 있다 */
function legs(q: MapPath, pts: Point[], i: number) {
  const n = pts.length,
    r = [i - 1, i + 1].flatMap((k) => {
      if (!q.closed && (k < 0 || k >= n)) return [];
      const to = (k + n) % n,
        d = sub(pts[to], pts[i]),
        len = Math.hypot(...d);
      return len > 1 ? [{ to, len, u: [d[0] / len, d[1] / len] as Vec }] : [];
    });
  return r.length == 2 && Math.abs(cross(r[0].u, r[1].u)) > 0.17 ? r : [];
}

/** 선 q의 모서리 가운데, 옆 노선의 모서리와 높이가 어긋난 곳들. */
export function unevenOf(q: MapPath): Uneven[] {
  if (q.k != "line") return [];
  return steady(() => {
    const Q = shownPath(q).pts;
    return Q.flatMap((p, i): Uneven[] => {
      const A = legs(q, Q, i);
      let best: { side: number; e: Uneven } | null = null;
      if (A.length)
        for (const o of app.map.paths) {
          if (o.k != "line" || o.line == q.line) continue;
          const O = shownPath(o).pts;
          O.forEach((v, j) => {
            if (gap(p, v) > BESIDE + MOST) return;
            const B = legs(o, O, j);
            for (const [k, x] of A.entries())
              for (const [l, y] of B.entries()) {
                /* 한쪽 다리는 같은 쪽으로 나란하고, 다른 다리는 갈라져야 한다 */
                if (Math.abs(cross(x.u, y.u)) > 0.05 || dot(x.u, y.u) < 0) continue;
                if (dot(A[1 - k].u, B[1 - l].u) > 0.98) continue;
                const d = sub(v, p),
                  t = dot(d, x.u),
                  side = Math.abs(cross(x.u, d));
                if (side > BESIDE || side < 1 || Math.abs(t) < 0.3 || Math.abs(t) > MOST) continue;
                if (Math.min(x.len, y.len) < Math.abs(t) + 5 || (best && best.side <= side)) continue;
                best = { side, e: { q, i, o, j, u: x.u, a: [p[0], p[1]], b: [v[0], v[1]] } };
              }
          });
        }
      return best ? [(best as { e: Uneven }).e] : [];
    });
  });
}

/* 갈라지는 다리의 저쪽 끝을 함께 밀 수 있으면 그 끝이 미끄러질 방향. 그러면 다리의 각도가 그대로다 */
function slide(q: MapPath, i: number, u: Vec) {
  const L = legs(q, q.pts, i),
    leg = L.find((x) => Math.abs(cross(x.u, u)) > 0.1);
  if (!leg) return null;
  const n = q.pts.length,
    w = q.pts[leg.to],
    k = leg.to + (leg.to - i == 1 || leg.to - i == 1 - n ? 1 : -1),
    past = q.closed || (k >= 0 && k < n) ? q.pts[(k + n) % n] : null;
  /* 역이 있거나 다른 선과 맞닿은 끝은 그대로 둔다 */
  const held =
    !past ||
    app.map.stations.some((s) => s.pts.some((p) => gap(p, w) < 4)) ||
    twins(q, w).some(([id]) => id != q.id);
  const dir = past && sub(past, w);
  return {
    to: leg.to,
    u: leg.u,
    w: [w[0], w[1]] as Vec,
    dir: held || !dir || Math.abs(cross(leg.u, dir)) < 1 ? null : dir,
  };
}

/** 모서리 하나를 옆 노선의 모서리와 같은 높이로 옮긴다. */
function level(e: Uneven) {
  /* 각도를 지키며 옮길 수 있는 쪽을 움직인다 */
  const mine = slide(e.q, e.i, e.u),
    other = slide(e.o, e.j, e.u),
    flip = !mine?.dir && !!other?.dir,
    q = flip ? e.o : e.q,
    i = flip ? e.j : e.i,
    leg = flip ? other : mine,
    goal = dot(flip ? e.a : e.b, e.u),
    R = riders(),
    v0: Vec = [q.pts[i][0], q.pts[i][1]],
    /* 같은 노선의 다른 선이 맞닿아 있으면 함께 */
    ends = twins(q, q.pts[i]).filter(
      ([id, k]) => id != q.id && app.map.paths.some((p) => p.id == id && p.line == q.line && k >= 0),
    );
  let t = 0;
  for (let n = 0; n < 8; n++) {
    const d = goal - dot([shownPath(q).pts[i][0], shownPath(q).pts[i][1]], e.u);
    if (Math.abs(d) < 0.06) break;
    t += d;
    const v: Vec = [round1(v0[0] + e.u[0] * t), round1(v0[1] + e.u[1] * t)];
    [q.pts[i][0], q.pts[i][1]] = v;
    for (const [id, k] of ends) {
      const p = app.map.paths.find((p) => p.id == id)!.pts[k];
      [p[0], p[1]] = v;
    }
    const w = leg?.dir && intersect(v, leg.u, leg.w, leg.dir);
    if (w && gap(w, leg.w) < MOST * 3) [q.pts[leg.to][0], q.pts[leg.to][1]] = [round1(w[0]), round1(w[1])];
  }
  ride(R);
}

/** 선의 i번째 모서리를, i가 없으면 어긋난 모서리를 모두 맞춘다. 맞춘 수를 돌려준다. */
export function alignCorners(q: MapPath, i?: number) {
  const all = unevenOf(q).filter((e) => i == null || e.i == i);
  if (!all.length) return 0;
  commit();
  for (const { i } of all) {
    const e = unevenOf(q).find((x) => x.i == i);
    if (e) level(e);
  }
  reattach();
  return all.length;
}
