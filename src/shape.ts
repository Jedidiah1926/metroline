import type { Icon, Line, MapPath, Point, Vec } from "./types";
import { cutExpress, riding } from "./express";
import { crossingNear, hostsOf } from "./geometry";
import { signKind, signSize } from "./icons";
import { refresh } from "./panel";
import { app, commit, lineOf, onlySelected } from "./state";
import { scheduleSave } from "./storage";
import { stationBox } from "./text";
import { toast } from "./toast";
import { clone, round1, roundVec, uid } from "./util";

/** 닫힌 선을 동그라미로 바꾼다. 그 위의 역은 중심에서 본 방향 그대로 옮긴다. */
export function toCircle() {
  const q = onlySelected("path");
  if (!q?.closed) return;
  const X = q.pts.map((p) => p[0]),
    Y = q.pts.map((p) => p[1]),
    r = Math.round((Math.max(...X) - Math.min(...X) + Math.max(...Y) - Math.min(...Y)) / 4),
    c: Vec = [
      Math.round((Math.max(...X) + Math.min(...X)) / 2),
      Math.round((Math.max(...Y) + Math.min(...Y)) / 2),
    ];
  if (r < 10) return;
  commit();
  const on = (p: Point | Vec) => hostsOf(p, { paths: [q] }, 4).length > 0,
    S = app.map.stations.flatMap((s) => s.pts.filter(on)),
    A = app.map.arrows.filter((a) => on([a.x, a.y])),
    out = (x: number, y: number): Vec => {
      const d = Math.hypot(x - c[0], y - c[1]) || 1;
      return [round1(c[0] + ((x - c[0]) * r) / d), round1(c[1] + ((y - c[1]) * r) / d)];
    };
  q.pts = [
    [c[0] - r, c[1] - r, r],
    [c[0] + r, c[1] - r, r],
    [c[0] + r, c[1] + r, r],
    [c[0] - r, c[1] + r, r],
  ];
  for (const p of S) {
    const v = out(p[0], p[1]),
      others = app.map.paths.filter((o) => o.k == "line" && o.line != q.line),
      /* 환승역은 다른 노선과 새로 만나는 곳으로 */
      x = hostsOf(p, { paths: others }, 4).length
        ? crossingNear(v, { paths: [q, ...hostsOf(p, { paths: others }, 4).map((h) => h.q)] }, 90)
        : null;
    [p[0], p[1]] = x ? roundVec(x) : v;
  }
  for (const a of A) [a.x, a.y] = out(a.x, a.y);
  app.vertex = null;
  refresh();
  scheduleSave();
}

/** 고른 꼭짓점에서 선을 둘로 나눈다. */
export function cutPath() {
  const q = onlySelected("path"),
    v = app.vertex;
  if (!q || v == null || q.closed || v < 1 || v > q.pts.length - 2) return;
  commit();
  const o: MapPath = { ...clone(q), id: uid(), pts: clone(q.pts.slice(v)) };
  const was = riding(q);
  q.pts = q.pts.slice(0, v + 1);
  for (const p of [q.pts[v], o.pts[0]]) p.length = 2 as Point["length"];
  app.map.paths.splice(app.map.paths.indexOf(q) + 1, 0, o);
  cutExpress(q, o, was);
  app.vertex = null;
  app.sel = [{ t: "path", id: o.id }];
  refresh();
  scheduleSave();
  toast("구간을 나누고 뒤쪽을 골랐어요");
}

const gap = (a: Point | Vec, b: Point | Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 노선의 끝마다 번호 동그라미를 놓는다. 끝이 없는 순환선은 가장 긴 변의 가운데에 놓는다. */
export function signEnds() {
  const s = app.sel[0],
    l = s?.t == "line" ? lineOf(s.id) : undefined;
  if (!l) return;
  const P = app.map.paths.filter((p) => p.k == "line" && p.line == l.id);
  if (!P.length) {
    toast("먼저 이 노선을 그려 주세요");
    return;
  }
  const z = signSize(l),
    have = app.map.icons.filter((i) => i.kind == signKind(l)),
    spots = P.flatMap((p) => (p.closed ? [] : ends(p, P, z)));
  if (!spots.length && P[0].closed) spots.push(middle(P[0]));
  const fresh = spots.filter((v) => have.every((i) => gap(v, [i.x, i.y]) > z * 2.5));
  if (!fresh.length) {
    toast("이미 끝마다 번호가 있어요");
    return;
  }
  commit();
  app.map.icons.push(...fresh.map((v) => signAt(l, v, z)));
  refresh();
  scheduleSave();
  toast(`번호를 ${fresh.length}곳에 달았어요. 끌어서 옮길 수 있어요`);
}

const signAt = (l: Line, v: Vec, z: number): Icon => ({
  id: uid(),
  kind: signKind(l),
  x: Math.round(v[0]),
  y: Math.round(v[1]),
  size: z,
  color: l.color,
});

/* 선의 두 끝 가운데 같은 노선의 다른 구간과 이어지지 않은 끝의 바깥쪽 */
function ends(p: MapPath, P: MapPath[], z: number): Vec[] {
  const n = p.pts.length;
  return (
    [
      [0, 1],
      [n - 1, n - 2],
    ] as const
  ).flatMap(([i, j]): Vec[] => {
    const a = p.pts[i],
      b = p.pts[j],
      d = gap(a, b) || 1;
    if (hostsOf(a, { paths: P.filter((o) => o !== p) }, 4).length) return [];
    /* 끝 역의 이름이나 다른 노선을 가리지 않을 때까지 조금씩 물러난다 */
    const names = app.map.stations.flatMap((s) => (gap(s.pts[0], a) < 400 ? (stationBox(s) ?? []) : []));
    for (let k = z / 2 + 14; ; k += 8) {
      const v: Vec = [a[0] + ((a[0] - b[0]) / d) * k, a[1] + ((a[1] - b[1]) / d) * k],
        r = z / 2 + 4;
      if (
        k > z / 2 + 200 ||
        (!hostsOf(v, app.map, r, (q) => q.k == "line" && q.line != p.line).length &&
          names.every(
            (t) => v[0] + r < t.x || v[0] - r > t.x + t.w || v[1] + r < t.y || v[1] - r > t.y + t.h,
          ))
      )
        return [[Math.max(r, Math.min(app.map.w - r, v[0])), Math.max(r, Math.min(app.map.h - r, v[1]))]];
    }
  });
}

/* 순환선 위에서 역과 가장 먼 곳 */
function middle(p: MapPath): Vec {
  const h = p.pts.map((a, i): Vec => {
    const b = p.pts[(i + 1) % p.pts.length],
      m = hostsOf([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { paths: [p] }, 1e4)[0];
    return [m.x, m.y];
  });
  const room = (v: Vec) => Math.min(1e4, ...app.map.stations.flatMap((s) => s.pts.map((q) => gap(q, v))));
  return h.sort((a, b) => room(b) - room(a))[0];
}
