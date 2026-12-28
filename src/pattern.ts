import type { Line, MapPath, Vec } from "./types";
import { shownPath } from "./bundle";
import { corner, hostsOf, pathData, segsOf } from "./geometry";
import { inlay, inlayWidth, lineSvg, underWork, wipColor, wipSvg } from "./icons";
import { round1, round2 } from "./util";

/*
 * 점선과 철도 무늬는 한 노선이 갈라지는 곳에서 토막끼리 겹치거나 끊겨 보인다.
 * 그래서 갈라지는 곳마다 무늬를 나누어, 그 자리가 늘 노선 색으로 이어지게 토막을 놓는다.
 */

const NEAR = 1.5;

/** 선을 이루는 곧은 부분과 둥근 모서리. from은 선의 처음부터 잰 길이 */
interface Part {
  from: number;
  len: number;
  a: Vec;
  b: Vec;
  /** 둥근 모서리면 꼭짓점과 반지름 */
  arc?: { p: Vec; r: number; at: (t: number) => Vec };
}
type Span = [number, number];

const gap = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function partsOf(q: MapPath): Part[] {
  const K = q.pts.map((_, i) => corner(q.pts, i, q.closed)),
    r: Part[] = [];
  let from = 0;
  const add = (p: Omit<Part, "from">) => {
    if (p.len < 0.01) return;
    r.push({ ...p, from });
    from += p.len;
  };
  for (const [i, j] of segsOf(q)) {
    const a: Vec = K[i]?.e ?? [q.pts[i][0], q.pts[i][1]],
      b: Vec = K[j]?.s ?? [q.pts[j][0], q.pts[j][1]],
      k = K[j];
    add({ a, b, len: gap(a, b) });
    if (k)
      add({
        a: k.s,
        b: k.e,
        len: k.R * Math.abs(k.da),
        arc: { p: [q.pts[j][0], q.pts[j][1]], r: k.R, at: k.at },
      });
  }
  return r;
}

/* 점 p가 선 위에 있으면 거기까지의 길이 */
function place(P: Part[], p: Vec): number | null {
  let best: { d: number; at: number } | null = null;
  for (const { a, b, len, from } of P) {
    const l = gap(a, b) || 1,
      t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l)),
      d = gap(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    if (d < NEAR && (!best || d < best.d)) best = { d, at: from + t * len };
  }
  return best && best.at;
}

/* 처음부터 v만큼 간 곳 */
function pointAt(P: Part[], v: number): Vec {
  const x = P.filter((x) => x.from <= v).at(-1) ?? P[0],
    t = Math.min(1, (v - x.from) / x.len);
  return x.arc ? x.arc.at(t) : [x.a[0] + (x.b[0] - x.a[0]) * t, x.a[1] + (x.b[1] - x.a[1]) * t];
}

/* P 가운데 Q와 겹쳐 달리는 부분들 */
function shared(P: Part[], Q: Part[]): Span[] {
  const r: Span[] = [];
  for (const x of P)
    for (const y of Q) {
      if (!x.arc != !y.arc) continue;
      if (x.arc && y.arc) {
        if (gap(x.arc.p, y.arc.p) < NEAR && Math.abs(x.arc.r - y.arc.r) < NEAR)
          if (Math.min(gap(x.a, y.a), gap(x.a, y.b)) < NEAR && Math.min(gap(x.b, y.a), gap(x.b, y.b)) < NEAR)
            r.push([x.from, x.from + x.len]);
        continue;
      }
      const u = [(x.b[0] - x.a[0]) / x.len, (x.b[1] - x.a[1]) / x.len],
        on = (p: Vec) => (p[0] - x.a[0]) * u[0] + (p[1] - x.a[1]) * u[1],
        off = (p: Vec) => Math.abs((p[0] - x.a[0]) * u[1] - (p[1] - x.a[1]) * u[0]),
        lo = Math.max(0, Math.min(on(y.a), on(y.b))),
        hi = Math.min(x.len, Math.max(on(y.a), on(y.b)));
      if (off(y.a) < NEAR && off(y.b) < NEAR && hi - lo > 3) r.push([x.from + lo, x.from + hi]);
    }
  r.sort((a, b) => a[0] - b[0]);
  const m: Span[] = [];
  for (const s of r) {
    const last = m.at(-1);
    if (last && s[0] < last[1] + NEAR) last[1] = Math.max(last[1], s[1]);
    else m.push([...s]);
  }
  return m;
}

/** 노선 하나를 이루는 선들을 그린다. */
export function lineSvgs(l: Line, paths: MapPath[]): string {
  const later = paths.filter(underWork);
  return (
    later
      .map(shownPath)
      .map((q) => wipSvg(pathData(q.pts, q.closed), wipColor(l.color), l.w))
      .join("") + bodies(l, later.length ? paths.filter((q) => !underWork(q)) : paths)
  );
}

function bodies(l: Line, paths: MapPath[]): string {
  const S = paths.map(shownPath),
    plain = (q: MapPath) => lineSvg(pathData(q.pts, q.closed), l, l.w);
  if ((l.sty == "twin" || l.sty == "pale") && S.length > 1) {
    /* 테두리를 모두 그린 뒤에 속을 비워야 갈라지는 곳이 막히지 않는다 */
    const T = S.map((q) => plain(q).split(/(?<=\/>)/));
    return T.map((t) => t[0]).join("") + T.map((t) => t[1]).join("");
  }
  if ((l.sty != "rail" && l.sty != "dash" && l.sty != "inlay") || (S.length < 2 && l.sty != "inlay"))
    return S.map(plain).join("");
  const soft = l.sty == "inlay",
    rail = l.sty == "rail" || soft,
    /* 토막 하나와 빈 곳 하나를 더한 길이 */
    pitch = l.w * (soft ? 6 : 3.2),
    w = l.w,
    P = S.map(partsOf);
  let under = "",
    over = "";
  S.forEach((q, n) => {
    const total = P[n].reduce((t, x) => t + x.len, 0),
      cuts: number[] = [],
      hide: Span[] = [],
      along: Span[] = [];
    P.forEach((Q, m) => {
      if (m == n || !Q.length || !P[n].length) return;
      const both = shared(P[n], Q),
        /* 두 선이 한곳에서 함께 출발하는 끝은 갈라지는 곳이 아니다 */
        same = (e: Vec, v: number) =>
          !S[m].closed &&
          !q.closed &&
          (v < NEAR || v > total - NEAR) &&
          Math.min(gap(e, Q[0].a), gap(e, Q.at(-1)!.b)) < NEAR &&
          both.some((s) => s[0] - NEAR < v && v < s[1] + NEAR);
      if (!S[m].closed)
        for (const e of [Q[0].a, Q.at(-1)!.b]) {
          const v = place(P[n], e);
          if (v != null && !same(e, v)) cuts.push(v);
        }
      if (!q.closed)
        for (const [e, v] of [
          [P[n][0].a, 0],
          [P[n].at(-1)!.b, total],
        ] as [Vec, number][])
          if (place(Q, e) != null && !same(e, v)) cuts.push(v);
      for (const s of both) {
        cuts.push(...s.filter((v) => !same(pointAt(P[n], v), v)));
        along.push(s);
        /* 겹쳐 달리는 곳의 무늬는 앞의 선이 한 번만 그린다 */
        if (m < n) hide.push(s);
      }
    });
    if (!soft && !cuts.length && !hide.length) {
      const [a, b = ""] = plain(q).split(/(?<=\/>)/);
      under += a;
      over += b;
      return;
    }
    const at = [...cuts, 0, total].sort((a, b) => a - b).filter((v, i, A) => !i || v - A[i - 1] > NEAR),
      joint = (v: number) => soft || q.closed || cuts.some((c) => Math.abs(c - v) <= NEAR);
    at[at.length - 1] = total;
    /* 칠하는 토막들. 철도 무늬는 흰 토막, 점선은 노선 색 토막 */
    const on: Span[] = [],
      put = (a: number, b: number) => {
        const last = on.at(-1);
        if (last && a - last[1] < 0.01) last[1] = b;
        else if (b - a > 0.01) on.push([a, b]);
      };
    /* 비스듬히 갈라지는 동안에는 옆 선의 흰 토막과 붙지 않게 잘라 낸다 */
    const others = { paths: S.filter((o) => o !== q) },
      close = (v: number) =>
        !along.some((s) => s[0] <= v && v <= s[1]) && hostsOf(pointAt(P[n], v), others, w * 0.6).length > 0,
      trim = (a: number, b: number): Span => {
        if (!cuts.some((c) => c > a - w * 8 && c < b + w * 8)) return [a, b];
        while (a < b && close(a)) a += w / 8;
        while (a < b && close(b)) b -= w / 8;
        return b - a < w * 0.4 ? [a, a] : [a, b];
      };
    at.slice(1).forEach((b, i) => {
      const a = at[i],
        len = b - a;
      if (hide.some((s) => s[0] < (a + b) / 2 && (a + b) / 2 < s[1])) return;
      if (rail) {
        /* 갈라지는 쪽은 바탕 반 토막으로, 혼자 끝나는 쪽은 흰 토막으로 */
        const free = Number(!joint(a)) + Number(!joint(b)),
          k = Math.max(1, Math.round(len / pitch + free / 4)),
          step = len / (k - free / 4),
          lead = joint(a) ? step / 4 : 0;
        if (len < w * 1.6) return;
        for (let t = 0; t < k; t++)
          put(...trim(a + lead + t * step, Math.min(b, a + lead + t * step + step / 2)));
      } else {
        /* 갈라지는 쪽에는 토막의 한가운데가, 혼자 끝나는 쪽에는 토막의 끝이 온다 */
        const part = 0.8 / 2.6,
          free = (Number(!joint(a)) + Number(!joint(b))) * part,
          k = Math.max(1, Math.round(len / (w * 2.6) - free)),
          step = len / (k + free),
          half = step * part,
          lead = joint(a) ? 0 : half;
        for (let t = 0; t <= k; t++)
          put(Math.max(a, a + lead + t * step - half), Math.min(b, a + lead + t * step + half));
      }
    });
    const d = pathData(q.pts, q.closed),
      seq = [0];
    let now = 0;
    for (const [a, b] of on) {
      seq.push(a - now, b - a);
      now = b;
    }
    seq.push(total + w);
    const dashes = seq.map(round2).join(" "),
      /* 갈라지는 끝은 둥글게 메워 틈이 없게 */
      caps = (q.closed ? [] : [0, total])
        .filter(joint)
        .map((v) => (v ? P[n].at(-1)!.b : P[n][0].a))
        .map(
          (p) =>
            `<path d="M${round1(p[0])} ${round1(p[1])}h0" stroke="${l.color}" stroke-width="${w}" stroke-linecap="round"/>`,
        )
        .join(""),
      base = `<path d="${d}" fill="none" stroke-linejoin="round" stroke="${l.color}" stroke-width="${w}"`;
    under += caps + base + (rail ? "/>" : ` stroke-dasharray="${dashes}"/>`);
    if (soft) {
      /* 둥근 끝만큼 토막을 줄인다. 길이가 0인 토막도 점으로 보이므로 첫 토막부터 시작한다 */
      const r = (w * inlayWidth(l)) / 2,
        S = on.filter(([a, b]) => b - a > r * 2.2),
        D = S.flatMap(([a, b], i) => [b - a - r * 2, (S[i + 1]?.[0] ?? total * 2 + a) - b + r * 2]);
      if (D.length)
        over += inlay(l, d, w, D.map(round2).join(" "), ` stroke-dashoffset="${round2(-S[0][0] - r)}"`);
    } else if (rail && on.length)
      over += `<path d="${d}" fill="none" stroke-linejoin="round" stroke="#fff" stroke-width="${w * 0.56}" stroke-dasharray="${dashes}"/>`;
  });
  return under + over;
}
