import type { Box, Line, MapPath, Point, Slab, Station, Vec } from "./types";
import { REACH, hasDots, linesOf, markerPts, pull, seenLines, shownPaths, steady } from "./bundle";
import { expressOn, mergeStops, trackOf } from "./express";
import { crossingNear, hostsOf, project } from "./geometry";
import { linkSegments, mergeLinks } from "./links";
import { refresh } from "./panel";
import { snapStation, touch } from "./snap";
import { app, commit, onlySelected } from "./state";
import { scheduleSave } from "./storage";
import { inSlab, labelSlab, markerBox, nameSlab, placeName, spin, stationBox } from "./text";
import { halfWidth } from "./thru";
import { toast } from "./toast";
import { slashBoxes } from "./transfer";
import { round1, roundVec } from "./util";

export const NEW_NAME = "새 역";

/* 이보다 가까운 역은 같은 환승역으로 본다 */
const SAME = 25;

const gap = (a: Point | Vec, b: Point | Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 그 자리를 지나는 서로 다른 노선 수. */
export const linesAt = (p: Vec) => new Set(hostsOf(p, app.map, 4).map((h) => h.q.line)).size;

/** 역을 놓을 자리. 노선이 만나는 곳이 가까우면 그곳에 붙는다. */
export function snapStop(at: Vec, free?: boolean): Vec {
  const p = free ? at : pull(at, touch(at));
  const tol = Math.max(9 / app.view.k, 12),
    c = free || !seenLines(at, touch(at) + tol).length ? null : crossingNear(p, app.map, tol);
  return c ? roundVec(c) : snapStation(at, free);
}

/* ---- 이름 자리 ---- */

/** 이름이 노선이나 다른 글자를 얼마나 가리는지. 0이면 겹치지 않는다. */
function clutter(s: Station, others: Slab[]) {
  const slab = nameSlab(s),
    b = stationBox(s);
  if (!b || !slab) return 0;
  const nx = Math.max(2, Math.ceil(slab.w / 8)),
    ny = Math.max(2, Math.ceil(slab.h / 8));
  /* 이 역 옆을 지나는 급행선 */
  const tracks = [...new Set(hostsOf(s.pts[0], app.map, 60).map((h) => h.q.id))]
    .flatMap(expressOn)
    .flatMap((e) => {
      const P = trackOf(e)?.P ?? [];
      return P.slice(1).flatMap((c, i) => {
        const a = P[i];
        return Math.min(a[0], c[0]) > b.x + b.w + 9 ||
          Math.max(a[0], c[0]) < b.x - 9 ||
          Math.min(a[1], c[1]) > b.y + b.h + 9 ||
          Math.max(a[1], c[1]) < b.y - 9
          ? []
          : [{ a, b: c, r: e.w / 2 + 3 }];
      });
    });
  tracks.push(...linkSegments());
  let n = 0;
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= ny; j++) {
      const at: Vec = [slab.x + (slab.w * i) / nx, slab.y + (slab.h * j) / ny],
        p = slab.rot ? spin(at, slab.rot) : at;
      if (
        p[0] < 0 ||
        p[1] < 0 ||
        p[0] > app.map.w ||
        p[1] > app.map.h ||
        others.some((o) => inSlab(p, o)) ||
        tracks.some((t) => project(p, t.a, t.b).d < t.r) ||
        hostsOf(p, shownPaths(), 40).some((h) => h.d < halfWidth(h.q))
      )
        n++;
    }
  return n / (nx + 1) / (ny + 1);
}

const markBox = (s: Station): Box => {
  const m = markerBox(s);
  return { x: m.l, y: m.t, w: m.r - m.l, h: m.b - m.t };
};

/** 이름을 가장 덜 겹치는 쪽에 놓는다. keep이면 지금 자리가 괜찮을 때 그대로 둔다. */
export function tidyName(s: Station, keep?: boolean) {
  const boxes = [
    markBox(s),
    ...slashBoxes(s),
    ...app.map.stations.flatMap((o) =>
      o === s || gap(o.pts[0], s.pts[0]) > 600 ? [] : [markBox(o), nameSlab(o) ?? [], slashBoxes(o)].flat(),
    ),
    ...app.map.labels.flatMap((l) => labelSlab(l) ?? []),
  ];
  const now = keep ? clutter(s, boxes) : Infinity,
    { dx, dy, al } = s;
  if (!now) return false;
  const H = hostsOf(s.pts[0], app.map, 4),
    h = H[0],
    flat = h && Math.abs(Math.cos(h.ang)) > Math.abs(Math.sin(h.ang)) * 1.5,
    order = H.some((x) => x.q.line != h.q.line && Math.abs(Math.sin(x.ang - h.ang)) > 0.2)
      ? ["se", "ne", "sw", "nw", "e", "s", "w", "n"]
      : flat
        ? ["s", "n", "se", "ne", "sw", "nw", "e", "w"]
        : ["e", "w", "se", "ne", "sw", "nw", "s", "n"];
  let best = order[0],
    least = Infinity;
  for (const d of order) {
    placeName(s, d);
    const c = clutter(s, boxes);
    if (c < least - 0.001) {
      least = c;
      best = d;
    }
    if (!c) break;
  }
  /* 옮겨도 나아지지 않으면 사람이 정한 자리를 지킨다 */
  if (least > now - 0.03) {
    Object.assign(s, { dx, dy, al });
    return false;
  }
  placeName(s, best);
  return true;
}

/** 고른 역들 가운데 이름이 겹친 것만 다시 놓는다. */
export function tidyNames() {
  const S = app.sel.flatMap((x) => (x.t == "st" ? app.map.stations.filter((s) => s.id == x.id) : []));
  if (!S.length) return;
  commit();
  const n = steady(() => S.filter((s) => tidyName(s, S.length > 1)).length);
  refresh();
  scheduleSave();
  if (S.length > 1) toast(n ? `이름 ${n}개를 옮겼어요` : "겹친 이름이 없어요");
}

/** 역들이 지금 보이는 자리. tidyMoved에 넘긴다. */
export const spots = () => steady(() => new Map(app.map.stations.map((s) => [s.id, markerPts(s).join()])));

/** 그 뒤로 노선을 따라 옮겨 간 역 가운데 이름이 가려진 것만 비켜 놓는다. */
export const tidyMoved = (was: Map<string, string>) =>
  steady(() => {
    for (const s of app.map.stations) if (was.get(s.id) != markerPts(s).join()) tidyName(s, true);
  });

/* ---- 환승역 ---- */

/** 노선이 만나는 곳에 있거나 바로 옆에 있는 보통 역의 새 자리. 아니면 null. */
export function crossingOf(s: Station): Vec | null {
  if (s.mk != "dot" || s.pts.length > 1) return null;
  const p: Vec = [s.pts[0][0], s.pts[0][1]];
  /* 다른 노선은 지나가기만 하면 환승역이 아니다 */
  if (s.skip?.length) {
    const on = new Set(hostsOf(p, app.map, 14).map((h) => h.q.line!));
    if ([...on].filter((l) => !s.skip!.includes(l)).length < 2) return null;
  }
  const c = crossingNear(p, app.map, 14);
  return c ? roundVec(c) : linesAt(p) > 1 ? p : null;
}

/* 이름 자리는 그대로 두고 역만 옮긴다 */
function moveTo(s: Station, pts: Vec[]) {
  s.dx = round1(s.dx + s.pts[0][0] - pts[0][0]);
  s.dy = round1(s.dy + s.pts[0][1] - pts[0][1]);
  s.pts = pts;
}

/** 노선이 만나는 곳의 보통 역을 환승역으로 바꾸고 바꾼 수를 돌려준다. */
export function linkCrossings(S: Station[]) {
  let n = 0;
  for (const s of S) {
    const c = crossingOf(s);
    if (!c) continue;
    moveTo(s, [c]);
    s.mk = "cap";
    tidyName(s, true);
    n++;
  }
  return n;
}

/** 노선을 그리기 전의 모습: 이미 노선이 만나던 역들과, 이 노선이 벌써 지나던 역들. */
export const beforePath = (line?: string) => ({
  met: app.map.stations.filter(crossingOf),
  had: app.map.stations.filter((s) => linesOf(s).some((l) => l.id == line)),
});

/**
 * 새로 그린 노선이 지나는 역들을 환승역으로 바꾼다.
 * pass는 q의 구간마다 역에 서지 않고 지나갈지. 그런 구간의 역은 그대로 두고 새 노선을 서지 않는 노선으로 적는다.
 */
export function linkPath(q: MapPath, { met: was, had }: ReturnType<typeof beforePath>, pass: boolean[] = []) {
  const on = app.map.stations.filter((s) => s.pts.some((p) => hostsOf(p, { paths: [q] }, 14).length)),
    by = pass.some(Boolean) ? on.filter((s) => !had.includes(s) && passesBy(s, q, pass)) : [],
    n = linkCrossings(on.filter((s) => !was.includes(s) && !by.includes(s)));
  for (const s of by)
    if (s.pts.some((p) => hostsOf(p, { paths: [q] }, 4).length) && linesOf(s).length > 1)
      s.skip = [...(s.skip ?? []), q.line!];
  /* 노선이 옆으로 늘어나 가려진 이름을 비켜 놓는다 */
  for (const s of on) tidyName(s, true);
  if (by.length) toast(`역 ${by.length}개는 서지 않고 지나가요. 역의 "서는 노선"에서 바꿀 수 있어요`);
  else if (n) toast(`노선이 만나는 역 ${n}개를 환승역으로 바꿨어요`);
}

/* 역이 놓인 구간이 모두 지나가는 구간인지 */
const passesBy = (s: Station, q: MapPath, pass: boolean[]) =>
  s.pts.every((p) =>
    hostsOf(p, { paths: [q] }, 14).every((h) =>
      h.v != null ? pass[h.v] !== false && pass[(h.v - 1 + pass.length) % pass.length] !== false : pass[h.i],
    ),
  );

/** 고른 역들 가운데 노선이 만나는 곳의 역을 한꺼번에 환승역으로. */
export function linkSelected() {
  commit();
  const n = linkCrossings(
    app.sel.flatMap((x) => (x.t == "st" ? app.map.stations.filter((s) => s.id == x.id) : [])),
  );
  refresh();
  scheduleSave();
  toast(`${n}개를 환승역으로 바꿨어요`);
}

/** 이 역을 환승역으로 만들 때 점을 놓을 자리. 가까이에 다른 노선이 없으면 null. */
export function transferPlan(s: Station): Vec[] | null {
  if (s.pts.length > 1 || hasDots(s)) return null;
  const p: Vec = [s.pts[0][0], s.pts[0][1]];
  if (linesAt(p) > 1) return s.mk == "ring" ? null : [p];
  const c = crossingNear(p, app.map, REACH);
  if (c) return [roundVec(c)];
  const near = new Map<string | undefined, Vec>();
  for (const h of hostsOf(p, app.map, REACH))
    if (!near.has(h.q.line)) near.set(h.q.line, [round1(h.x), round1(h.y)]);
  return near.size > 1 ? sortPts([...near.values()]) : null;
}

const sortPts = (P: Vec[]) => P.sort((p, q) => p[0] - q[0] || p[1] - q[1]);

/* rest를 s에 합친다. 이름은 새로 지은 것을 남긴다 */
function absorb(s: Station, rest: Station[]) {
  const named = s.ko == NEW_NAME && rest.find((o) => o.ko && o.ko != NEW_NAME);
  if (named) for (const k of ["ko", "en", "koSub", "enSub", "note"] as const) s[k] = named[k];
  s.ic = [...new Set([s, ...rest].flatMap((o) => o.ic || []))];
  const tr = [s, ...rest].flatMap((o) => o.tr || []);
  if (tr.length) {
    s.td ??= rest.find((o) => o.td)?.td;
    s.tr = tr.filter((t, i) => tr.findIndex((x) => x.t == t.t && x.c == t.c) == i);
  }
  app.map.stations = app.map.stations.filter((o) => !rest.includes(o));
  const gone = rest.map((o) => o.id);
  mergeStops(gone, s.id);
  mergeLinks(gone, s.id);
}

/* 합치기 전에 서던 노선이 새 자리를 지나지 않으면 옆에서 함께 서게 한다 */
function hold(s: Station, had: Line[]) {
  if (s.pts.length > 1) return;
  s.join = undefined;
  const on = linesOf(s),
    away = [...new Set(had)].filter((l) => !on.includes(l)).map((l) => l.id);
  if (away.length) s.join = away;
  else delete s.join;
}

/** 역 하나를 가까운 노선과 이어 환승역으로 만든다. 그 자리에 있던 다른 역은 합친다. */
export function makeTransfer() {
  const s = onlySelected("st"),
    plan = s && transferPlan(s);
  if (!s || !plan) return;
  commit();
  const rest = app.map.stations.filter(
      (o) => o !== s && o.pts.some((p) => plan.some((q) => gap(p, q) < SAME)),
    ),
    had = [s, ...rest].flatMap(linesOf);
  absorb(s, rest);
  moveTo(s, plan);
  s.mk = "cap";
  /* 지나가기만 하던 노선도 이제 선다 */
  if (linesOf(s).filter((l) => !s.skip?.includes(l.id)).length < 2) delete s.skip;
  hold(s, had);
  tidyName(s, true);
  refresh();
  scheduleSave();
  toast(rest.length ? `옆 역 ${rest.length}개와 묶어 환승역으로 만들었어요` : "환승역으로 만들었어요");
}

/** 고른 역 여러 개를 환승역 하나로 묶는다. */
export function merge() {
  const S = app.sel.flatMap((x) => (x.t == "st" ? app.map.stations.filter((s) => s.id == x.id) : []));
  if (S.length < 2) return;
  commit();
  const a = S[0],
    all = S.flatMap((s) => s.pts.map((p): Vec => [p[0], p[1]])),
    pts = sortPts(all.filter((p, i) => all.findIndex((q) => gap(p, q) < 1) == i)),
    had = S.flatMap(linesOf),
    /* 가까이 모여 있으면 노선이 가장 많이 만나는 곳 하나로. 옆 노선은 그 역의 칸으로 들어온다 */
    c = pts.map((p) => crossingNear(p, app.map, SAME)).find((c) => c),
    hub = [...(c ? [roundVec(c)] : []), ...pts].reduce((a, b) => (linesAt(b) > linesAt(a) ? b : a)),
    one = linesAt(hub) > 0 && pts.every((p) => gap(p, hub) < REACH);
  absorb(a, S.slice(1));
  moveTo(a, one ? [hub] : pts);
  a.mk = S.every((s) => s.mk == "bar") ? "bar" : "cap";
  delete a.ord;
  hold(a, had);
  a.bold = true;
  app.gather = false;
  tidyName(a, true);
  app.sel = [{ t: "st", id: a.id }];
  refresh();
  scheduleSave();
  toast(`역 ${S.length}개를 하나로 합쳤어요`);
}
