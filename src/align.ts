import type { MapPath, Point, Vec } from "./types";
import { shownPath, steady } from "./bundle";
import { app, commit } from "./state";
import { reattach } from "./riders";
import { canLift, crookedOf, doLift, straighten } from "./straight";
import { toast } from "./toast";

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
      return best && way((best as { e: Uneven }).e) ? [(best as { e: Uneven }).e] : [];
    });
  });
}

/* 각도를 그대로 둔 채 높이를 맞출 방법. 고른 노선을, 안 되면 옆 노선을 민다 */
function way(e: Uneven) {
  const d = dot(sub(e.b, e.a), e.u);
  for (const free of [false, true])
    for (const [q, i, k] of [
      [e.q, e.i, d],
      [e.o, e.j, -d],
    ] as const) {
      const lift = { i, u: e.u, d: k };
      if (canLift(q, lift, free)) return { q, lift, free };
    }
  return null;
}

/** 선의 i번째 모서리를, i가 없으면 어긋난 모서리를 모두 맞춘다. 맞춘 수를 돌려준다. */
export function alignCorners(q: MapPath, i?: number) {
  const all = unevenOf(q).filter((e) => i == null || e.i == i);
  if (!all.length) return 0;
  commit();
  for (const { i } of all) {
    const e = unevenOf(q).find((x) => x.i == i),
      w = e && way(e);
    if (w) doLift(w.q, w.lift, w.free);
  }
  reattach();
  return all.length;
}

/** 기운 구간을 편다. 환승역 사이에 끼어 펴지 못한 곳이 있으면 알린다. */
export function unbend(q: MapPath) {
  const n = straighten(q),
    left = crookedOf(q).length;
  if (n) reattach();
  if (left) toast(`${n ? `${n}곳을 폈고 ` : ""}${left}곳은 환승역에 묶여 있어 펴지 못했어요`);
}
