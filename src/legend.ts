import type { Box, Express, IconNote, LegendMark, Line, TextRun, Vec } from "./types";
import {
  type LineLook,
  iconNote,
  iconRatio,
  iconSvg,
  isAuto,
  isBuiltin,
  ICONS,
  lineSvg,
  signKind,
  signText,
  usedIcons,
  wipColor,
  wipSvg,
} from "./icons";
import { stopSvg } from "./express";
import { refresh } from "./panel";
import { app, commit, onlySelected, visible } from "./state";
import { scheduleSave } from "./storage";
import { boxOf } from "./text";
import { toast } from "./toast";
import { clone, round1, uid } from "./util";

/** 직접 넣은 항목의 글자 앞에 놓을 그림. */
export const SYMBOLS: [string, string][] = [
  ["", "글자만"],
  ["hub", "환승역"],
  ["dot", "작은 역"],
  ["stop", "노선 위의 역"],
  ["cross", "두 노선의 환승역"],
  ["bar", "선"],
  ["box", "네모"],
];

/** 범례에 들어갈 수 있는 항목 하나. */
export interface Item {
  k: string;
  l?: Line;
  icon?: { k: string; c?: string };
  x?: LegendMark;
  ex?: Express;
}

/** 범례의 모든 항목. 숨긴 것도 들어간다. */
export function items(): Item[] {
  const g = app.map.legend,
    all: Item[] = [
      ...app.map.lines.map((l) => ({ k: "l-" + l.id, l })),
      /* 이름과 색이 같은 급행은 한 번만 */
      ...(visible.line === false ? [] : app.map.express)
        .filter((e, i, a) => a.findIndex((o) => o.ko == e.ko && o.color == e.color) == i)
        .map((ex) => ({ k: "e-" + ex.id, ex })),
      ...usedIcons().map((icon) => ({ k: icon.k, icon })),
      ...(g.add || []).map((x) => ({ k: x.id, x })),
    ];
  if (!g.ord) return all;
  const by = new Map(all.map((i) => [i.k, i])),
    r = g.ord.filter((k) => by.has(k));
  /* 나중에 생긴 항목은 원래 앞에 있던 항목 뒤에 넣는다 */
  all.forEach(({ k }, i) => {
    if (!r.includes(k)) r.splice(i ? r.indexOf(all[i - 1].k) + 1 : 0, 0, k);
  });
  return r.map((k) => by.get(k)!);
}

export interface LegendCell extends Box {
  k: string;
  /** 항목을 놓은 자리. 범례의 왼쪽 위에서부터, 크기를 곱하기 전 값 */
  at: Vec;
}

export type LegendView = { o: string; T: TextRun[]; cells: LegendCell[] } & Box;

/** 범례 그림. 넣을 것이 없거나 숨겼으면 null. */
export function legend(): LegendView | null {
  const g = app.map.legend;
  if (!g.on || visible.leg === false) return null;
  const E = items().filter((i) => iconNote(i.k).on);
  if (!E.length) return null;
  const n = E.length,
    s = g.s,
    cols = Math.max(1, Math.min(g.cols || 1, n)),
    rows = Math.ceil(n / cols),
    names = E.map((i) => iconNote(i.k)),
    /* 한 줄의 높이. 번호와 가로 선으로 보일 때는 촘촘하게 */
    dy = !g.row ? 88 : names.some((x) => x.ko && x.en) ? 70 : 52,
    top = g.row ? 16 : 23,
    pad = g.row ? 32 : 22,
    high = names.map((x) => dy * x.z),
    plain = E.every((i, k) => i.l && names[k].z == 1) && cols == 1 && !g.row && !g.at;
  /* 크기를 곱하기 전의 자리. 가로 자리는 단마다 그리면서 정한다 */
  const at: (Vec | null)[] = E.map((i) => g.at?.[i.k] ?? null);
  let tall = 0;
  if (g.at) {
    at.forEach((v, i) => v && (tall = Math.max(tall, v[1] + high[i])));
    tall = Math.max(top, tall);
    /* 자리를 정한 뒤에 생긴 항목은 맨 아래에 놓는다 */
    at.forEach((v, i) => {
      if (v) return;
      at[i] = [0, tall];
      tall += high[i];
    });
    tall += pad - top;
  } else
    for (let c = 0; c < cols; c++) {
      let y = 0;
      for (let i = c * rows; i < Math.min(n, (c + 1) * rows); i++) {
        at[i] = [0, top + y];
        y += high[i];
      }
      tall = Math.max(tall, y + pad);
    }
  const h = Math.max(tall * s, g.h || 0),
    /* 항목이 늘어 지도 아래로 넘치면 위로 자란다. 손으로 맞춘 범례는 그대로 둔다 */
    y0 = plain || g.at || g.h ? g.y : Math.min(g.y, Math.max(8, app.map.h - 8 - h)),
    T: TextRun[] = [],
    cells: LegendCell[] = [];
  let o = "",
    w = 0;

  /** 항목 하나를 그리고 오른쪽 끝을 돌려준다. */
  const cell = (e: Item, x0: number, y: number, s: number) => {
    const { ko, en, c } = iconNote(e.k),
      name = (x: number) => {
        const r: TextRun[] = [],
          b = { c, x };
        if (g.row) {
          if (ko) r.push({ ...b, t: ko, s: 28 * s, w: 600, y: y + (en ? 27 : dy / 2 + 10) * s });
          if (en) r.push({ ...b, t: en, s: 20 * s, w: 500, y: y + (ko ? 52 : dy / 2 + 7) * s });
        } else {
          if (ko) r.push({ ...b, t: ko, s: 38 * s, w: 800, y: y + (en ? 37 : 49) * s });
          if (en) r.push({ ...b, t: en, s: 26 * s, w: 500, y: y + (ko ? 64 : 45) * s });
        }
        T.push(...r);
        return x + (boxOf(r)?.w ?? 0);
      },
      m = y + (g.row ? dy / 2 : 36) * s,
      line = (d: string, l: LineLook & Pick<Line, "wip">, w: number) =>
        l.wip ? wipSvg(d, wipColor(l.color), w) : lineSvg(d, l, w).replaceAll(' stroke-linecap="round"', "");
    const l = e.l;
    if (l && g.row) {
      const x = x0 + 40 * s;
      o +=
        line(`M${x} ${m}h${110 * s}`, l, Math.max(5, Math.min(20, l.w * 1.3)) * s) +
        iconSvg(signKind(l), x, m, 42 * s);
      T.push(...signText(l, x, m, 42 * s));
      return name(x + 126 * s);
    }
    if (l) {
      o +=
        (!l.sty || l.sty == "solid") && !l.wip
          ? `<rect x="${x0 + 31 * s}" y="${y}" width="${18 * s}" height="${72 * s}" fill="${l.color}"/>`
          : line(`M${x0 + 40 * s} ${y}v${72 * s}`, l, 18 * s);
      return name(x0 + 68 * s);
    }
    if (e.ex) {
      const w = Math.max(3, Math.min(8, e.ex.w * 1.6)) * s,
        x = x0 + (g.row ? 95 : 40) * s;
      o +=
        `<path d="${g.row ? `M${x0 + 40 * s} ${m}h${110 * s}` : `M${x} ${y}v${72 * s}`}" stroke="${e.ex.color}" stroke-width="${round1(w)}"/>` +
        stopSvg(e.ex, [x, m], 9 * s);
      return name(x0 + (g.row ? 166 : 68) * s);
    }
    const v = e.x,
      sym = v && SYMBOLS.some(([k]) => k == v.sym) ? v.sym : null;
    if (v && sym === "") return name(x0 + 24 * s);
    const mid = x0 + (g.row ? 84 : 40) * s;
    if (v && sym != null) {
      const dot = (x: number, r: number, x1 = "") =>
        `<circle cx="${round1(x)}" cy="${round1(m)}" r="${round1(r * s)}" ${x1 || `fill="${v.color}"`}/>`;
      if (sym == "hub")
        o +=
          `<rect x="${round1(mid - 24 * s)}" y="${round1(m - 15 * s)}" width="${round1(48 * s)}" height="${round1(30 * s)}" rx="${round1(15 * s)}" fill="#fff" stroke="#000" stroke-width="${round1(5 * s)}"/>` +
          dot(mid - 10 * s, 8.5) +
          dot(mid + 10 * s, 8.5);
      if (sym == "dot") o += dot(mid, 11, `fill="#fff" stroke="${v.color}" stroke-width="${round1(5 * s)}"`);
      if (sym == "stop" || sym == "cross") {
        /* 짧게 자른 노선 위에 역을 얹은 견본 */
        const x = g.row ? x0 + 95 * s : mid,
          half = (g.row ? 50 : 24) * s,
          bar = (y: number, c: string, w: number) =>
            `<path d="M${round1(x - half)} ${round1(y)}h${round1(half * 2)}" stroke="${c}" stroke-width="${round1(w * s)}" stroke-linecap="round"/>`,
          spot = (y: number, r: number, c: string) =>
            `<circle cx="${round1(x)}" cy="${round1(y)}" r="${round1(r * s)}" fill="${c}"/>`;
        if (sym == "stop") o += bar(m, v.color, 13) + spot(m, 5.2, "#fff");
        else {
          const c = app.map.lines.find((l) => l.color != v.color)?.color ?? "#16A79D",
            d = 10 * s;
          o +=
            bar(m - d, v.color, 11) +
            bar(m + d, c, 11) +
            `<rect x="${round1(x - 11 * s)}" y="${round1(m - 21 * s)}" width="${round1(22 * s)}" height="${round1(42 * s)}" rx="${round1(11 * s)}" fill="#fff" stroke="#000" stroke-width="${round1(4.5 * s)}"/>` +
            spot(m - d, 4.6, v.color) +
            spot(m + d, 4.6, c);
        }
      }
      if (sym == "bar" && g.row) o += line(`M${x0 + 40 * s} ${m}h${110 * s}`, v, 16 * s);
      else if (sym == "bar") o += line(`M${mid} ${y}v${72 * s}`, v, 18 * s);
      if (sym == "box")
        o += `<rect x="${round1(mid - 21 * s)}" y="${round1(m - 16 * s)}" width="${round1(42 * s)}" height="${round1(32 * s)}" fill="${v.color}" stroke="#00000033" stroke-width="${round1(2 * s)}"/>`;
      return name(x0 + (g.row ? 166 : sym == "stop" || sym == "cross" ? 78 : 74) * s);
    }
    /* 가로로 긴 로고는 조금 줄이고, 그 줄의 글자만 옆으로 민다 */
    const k = v ? v.sym : e.icon!.k,
      tint = v ? v.color : e.icon!.c,
      r = iconRatio(k);
    if (g.row) {
      const wip = k == "wip",
        auto = isAuto(k);
      o += iconSvg(
        k,
        x0 + (auto ? 95 : 84) * s,
        m,
        (wip ? 110 : auto ? 80 : Math.min(40, 130 / r)) * s,
        tint,
      );
      return name(x0 + 166 * s);
    }
    const z = Math.min(44, 132 / r),
      wide = Math.max(0, z * r - 44);
    o += iconSvg(k, x0 + (40 + wide / 2) * s, m, z * s, tint);
    return name(x0 + (68 + (wide && wide + 6)) * s);
  };

  const put = (i: number, x: number) => {
    const v = at[i]!,
      z = names[i].z,
      y = y0 + v[1] * s,
      r = cell(E[i], x, y, s * z),
      l = x + 14 * s * z;
    cells.push({
      k: E[i].k,
      at: [(x - g.x) / s, v[1]],
      x: l,
      y,
      w: Math.max(r, x + 60 * s * z) - l + 8 * s,
      h: (g.row ? dy : 72) * s * z,
    });
    return r - g.x + 24 * s;
  };
  if (g.at) E.forEach((_, i) => (w = Math.max(w, put(i, g.x + at[i]![0] * s))));
  else {
    let x0 = g.x;
    for (let c = 0; c < cols; c++) {
      let right = 0;
      for (let i = c * rows; i < Math.min(n, (c + 1) * rows); i++) {
        const r = put(i, x0);
        if (!E[i].l || names[i].z != 1 || cols > 1 || g.row) right = Math.max(right, r);
      }
      w = Math.max(w, right);
      /* 다음 단은 이 단의 가장 긴 이름 뒤에서 시작한다 */
      x0 = g.x + Math.max(right, (g.w / cols) * (c + 1));
    }
  }
  w = Math.max(w, g.w);
  const b = g.bw ?? 8;
  o =
    `<rect x="${g.x + (b / 2) * s}" y="${y0 + (b / 2) * s}" width="${w - b * s}" height="${h - b * s}"${g.r ? ` rx="${round1(g.r * s)}"` : ""} fill="${g.bg || "#fff"}"${b ? ` stroke="${g.bd || "#000"}" stroke-width="${b * s}"` : ""}/>` +
    o;
  return { o, T, cells, x: g.x, y: y0, w, h };
}

/* ---- 범례 안에서 고치기 ---- */

/** 범례 안에서 고른 항목. */
export const itemOf = (): string | null =>
  app.leg && onlySelected("leg") && items().some((i) => i.k == app.leg) ? app.leg : null;

/** 그 자리에 있는 항목. */
export function itemAt([x, y]: Vec): string | null {
  const C = legend()?.cells.filter((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
  return C?.at(-1)?.k ?? null;
}

/** 줄을 맞춰 놓던 범례를, 지금 보이는 자리 그대로 하나씩 옮길 수 있게 푼다. */
export function loosen() {
  const g = app.map.legend,
    L = legend();
  if (!L) return;
  if (!g.at) {
    g.w = Math.round(L.w);
    g.h = Math.round(L.h);
    g.y = Math.round(L.y);
  }
  g.at = { ...g.at, ...Object.fromEntries(L.cells.map((c) => [c.k, c.at])) };
  from = clone(g.at);
}

/* 옮기기 시작할 때의 자리 */
let from: Record<string, Vec> = {};

const EDGE = -12;

const place = (k: string, x: number, y: number) =>
  (app.map.legend.at![k] = [round1(Math.max(EDGE, x)), round1(Math.max(EDGE, y))]);

/** 항목을 처음 자리에서 이만큼 옮긴다. 다른 항목과 줄이 맞으면 달라붙고, 그 안내선을 돌려준다. */
export function dropAt(k: string, dx: number, dy: number, free: boolean) {
  const g = app.map.legend,
    a = from[k];
  if (!a || !g.at) return [];
  let x = a[0] + dx / g.s,
    y = a[1] + dy / g.s;
  const G: [number, number, number, number][] = [],
    L = legend();
  if (!free && L) {
    const near = 7 / app.view.k / g.s,
      others = L.cells.filter((c) => c.k != k),
      me = L.cells.find((c) => c.k == k),
      close = (v: number, i: 0 | 1) =>
        others
          .map((c) => c.at[i])
          .sort((p, q) => Math.abs(p - v) - Math.abs(q - v))
          .find((p) => Math.abs(p - v) < near),
      u = close(x, 0),
      v = close(y, 1);
    if (u != null) {
      x = u;
      G.push([g.x + (u + 14) * g.s, L.y, 0, 1]);
    }
    if (v != null) {
      y = v;
      G.push([g.x, L.y + v * g.s + (me?.h ?? 0) / 2, 1, 0]);
    }
  }
  place(k, x, y);
  return G;
}

/** 방향키로 조금 옮기기. */
export function shiftItem(k: string, dx: number, dy: number) {
  const g = app.map.legend,
    v = g.at?.[k];
  if (v) place(k, v[0] + dx / g.s, v[1] + dy / g.s);
}

/** 손잡이를 끌어 범례의 크기를 바꾼다. 내용보다 작아지지는 않는다. */
export function resize(b: Box, d: string, dx: number, dy: number) {
  const g = app.map.legend,
    e = d.includes("e") ? dx : d.includes("w") ? -dx : null,
    s = d.includes("s") ? dy : d.includes("n") ? -dy : null;
  if (e != null) g.w = Math.max(40, Math.round(b.w + e));
  if (s != null) {
    g.h = Math.max(20, Math.round(b.h + s));
    g.y = Math.round(b.y);
  }
  const L = legend();
  if (!L) return;
  if (d.includes("w")) g.x = Math.round(b.x + b.w - L.w);
  if (d.includes("n")) g.y = Math.round(b.y + b.h - L.h);
}

/** 항목을 고친 내용을 적는다. */
export function setNote(k: string, n: IconNote) {
  const g = app.map.legend,
    l = k.startsWith("l-") ? app.map.lines.find((l) => "l-" + l.id == k) : undefined;
  if (l && "off" in n) {
    l.leg = !n.off;
    return;
  }
  g.ic = { ...g.ic, [k]: { ...g.ic?.[k], ...n } };
}

/** 없어진 항목의 자취를 지운다. */
export function forget(k: string) {
  const g = app.map.legend;
  delete g.ic?.[k];
  delete g.at?.[k];
  if (g.ord) g.ord = g.ord.filter((x) => x != k);
}

function done() {
  refresh();
  scheduleSave();
}

/** 고른 항목을 범례에서 뺀다. 직접 넣은 것은 지운다. */
export function dropItem() {
  const g = app.map.legend,
    k = itemOf();
  if (!k) return;
  commit();
  if (g.add?.some((x) => x.id == k)) {
    g.add = g.add.filter((x) => x.id != k);
    forget(k);
  } else setNote(k, { off: true });
  app.leg = null;
  done();
}

/** 새 항목을 넣고 고른다. */
export function addItem(sym: string) {
  const g = app.map.legend,
    id = "x-" + uid(),
    name = SYMBOLS.find(([k]) => k == sym)?.[1] ?? (isBuiltin(sym) ? ICONS[sym][0] : "");
  commit();
  g.add = [...(g.add || []), { id, sym, color: sym == "dot" ? "#000000" : "#6B747D" }];
  setNote(id, { ko: sym ? name : "새 글자" });
  g.on = true;
  app.leg = id;
  done();
}

/** 역 모양이 무엇을 뜻하는지 알려 주는 견본을 넣는다. 이미 있는 것은 두고 없는 것만 더한다. */
export function addSamples() {
  const g = app.map.legend,
    S = app.map.stations,
    color = app.map.lines[0]?.color ?? "#D52B2B",
    want = [
      ["stop", "일반역", "Station"],
      ...(S.some((s) => s.mk != "dot") ? [["cross", "환승역", "Transfer Station"]] : []),
    ].filter(([sym]) => !g.add?.some((x) => x.sym == sym));
  if (!want.length) {
    toast("이미 들어 있어요");
    return;
  }
  commit();
  for (const [sym, ko, en] of want) {
    const id = "x-" + uid();
    g.add = [...(g.add || []), { id, sym, color }];
    setNote(id, { ko, en });
  }
  g.on = true;
  done();
}

/** 직접 넣은 항목을 하나 더 만든다. */
export function copyItem() {
  const g = app.map.legend,
    k = itemOf(),
    x = g.add?.find((x) => x.id == k);
  if (!x || !k) return;
  commit();
  const id = "x-" + uid(),
    at = g.at?.[k],
    all = items().map((i) => i.k);
  g.add = [...g.add!, { ...x, id }];
  setNote(id, { ...g.ic?.[k] });
  if (at) g.at = { ...g.at, [id]: [at[0] + 20, at[1] + 20] };
  all.splice(all.indexOf(k) + 1, 0, id);
  g.ord = all;
  app.leg = id;
  done();
}

/** 항목의 순서를 한 칸 바꾼다. 자유롭게 놓은 범례에서는 두 항목의 자리가 바뀐다. */
export function moveItem(k: string, d: number) {
  const g = app.map.legend,
    all = items().map((i) => i.k),
    i = all.indexOf(k),
    o = all[i + d];
  if (i < 0 || !o) return;
  commit();
  if (g.at) loosen();
  [all[i], all[i + d]] = [o, k];
  g.ord = all;
  if (g.at?.[k] && g.at[o]) [g.at[k], g.at[o]] = [g.at[o], g.at[k]];
  done();
}

/** 자유롭게 놓은 항목을 다시 줄 맞춰 놓는다. */
export function tidyLegend() {
  const g = app.map.legend;
  commit();
  delete g.at;
  delete g.h;
  done();
}
