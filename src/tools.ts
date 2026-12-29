import type {
  Arrow,
  Icon,
  Label,
  Layer,
  Line,
  MapPath,
  PathKind,
  Point,
  SnapPoint,
  Station,
  Tool,
  Vec,
} from "./types";
import { $, svg } from "./dom";
import { arrowSpot, driftAt, lineAt, shownPath, shownPaths, steady } from "./bundle";
import { hostsOf, insidePolygon } from "./geometry";
import { ICONS, isBuiltin, signLine, signSize } from "./icons";
import { drawToolStrip, refresh } from "./panel";
import { select } from "./pointer";
import { legend } from "./legend";
import { drawOverlay } from "./render";
import { seenAt, snapDraw, snapStation } from "./snap";
import {
  NEW_NAME,
  beforePath,
  crossingOf,
  linesAt,
  linkCrossings,
  linkPath,
  snapStop,
  tidyName,
} from "./stations";
import { app, commit, lineOf, locked, pathOf, visible } from "./state";
import { scheduleSave } from "./storage";
import { inSlab, markerBox, nameSlab } from "./text";
import { toast } from "./toast";
import { PALETTE, clone, point, uid } from "./util";
import { toMap } from "./view";

/* [도구, 이름, 단축키, 그림]. 0은 구분선 */
export const TOOLS: ([Tool, string, string, string] | 0)[] = [
  ["sel", "선택", "V", "M6 3l12 9-6 1.5L9 20z"],
  ["hand", "이동", "H", "M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"],
  0,
  ["line", "노선", "L", "M4 19h5L19 9V4"],
  ["st", "역", "S", "M3 12h5M16 12h5M12 8a4 4 0 100 8 4 4 0 000-8z"],
  ["arr", "방향", "D", "M3 12h17M14 6l6 6-6 6"],
  0,
  ["area", "땅·물", "A", "M4 9l6-5 10 4-2 11-12 1z"],
  ["river", "강", "R", "M3 8c4-4 6 4 9 0s5 4 9 0M3 16c4-4 6 4 9 0s5 4 9 0"],
  ["border", "경계", "B", "M3 20l4-4M10 13l4-4M17 6l4-3"],
  ["lab", "글자", "T", "M5 6V4h14v2M12 4v16M9 20h6"],
  ["ico", "아이콘", "I", "M7 3h10a4 4 0 014 4v10a4 4 0 01-4 4H7a4 4 0 01-4-4V7a4 4 0 014-4zM12 8v8M8 12h8"],
];

$("#rail").innerHTML = TOOLS.map((t) =>
  t
    ? `<button data-tool="${t[0]}" title="${t[1]} (${t[2]})"><svg class="i" viewBox="0 0 24 24"><path d="${t[3]}"/></svg>${t[1]}</button>`
    : "<hr>",
).join("");

$("#rail").onclick = (e) => {
  const b = (e.target as Element).closest<HTMLElement>("[data-tool]");
  if (b) setTool(b.dataset.tool as Tool);
};

export const HINT: Partial<Record<Tool, string>> = {
  hand: "끌어서 화면을 움직여요",
  line: "눌러서 꼭짓점을 찍고, 마지막 점을 한 번 더 누르면 끝나요. 첫 점을 누르면 순환선이 돼요",
  st: "노선 위를 누르면 역이 노선에 붙고, 노선이 만나는 곳이면 환승역이 돼요",
  arr: "노선 위를 누르면 화살표가 생겨요. 같은 화살표를 다시 누르면 반대로 돌아요",
  area: "끌면 사각형, 눌러서 찍으면 자유로운 모양이 돼요",
  river: "눌러서 강줄기를 이어요. 마지막 점을 한 번 더 누르면 끝나요",
  border: "눌러서 경계선을 이어요. 마지막 점을 한 번 더 누르면 끝나요",
  lab: "지역 이름을 넣을 곳을 누르세요",
  ico: "아이콘을 고르고 놓을 곳을 누르세요. 역 이름 옆 아이콘은 역 속성에서 켜요",
};

/* 도구를 고르면 그 레이어를 보이게 하고 잠금을 푼다 */
const TOOL_LAYER: Partial<Record<Tool, Layer>> = {
  line: "line",
  st: "st",
  arr: "arr",
  area: "geo",
  river: "geo",
  border: "border",
  lab: "lab",
  ico: "ico",
};

export function setTool(t: Tool) {
  finishDraft(true);
  app.tool = t;
  app.gather = false;
  app.linking = null;
  app.tagLine = undefined;
  app.ghost = null;
  if (t != "sel") {
    const L = TOOL_LAYER[t];
    if (L) {
      visible[L] = true;
      locked[L] = false;
    }
    if (t != "hand") {
      app.sel = [];
      app.vertex = null;
    }
  }
  svg.style.cursor = t == "sel" ? "default" : t == "hand" ? "grab" : "crosshair";
  refresh();
}

const isDrawTool = (t: Tool): t is PathKind & Tool =>
  t == "line" || t == "river" || t == "border" || t == "area";

/* 노선이 만나는 곳에 붙을 때는 다른 모양으로 알려 준다 */
function stopGhost(p: Vec, free: boolean): SnapPoint {
  const q = snapStop(p, free);
  return linesAt(q) > 1 ? Object.assign(q as Point, { hit: true }) : q;
}

function arrowGhost(p: Vec): SnapPoint {
  const q = snapStation(p);
  return Object.assign(q as Point, { o: driftAt(q, p) });
}

/** 역 도구로도 이미 있는 역이나 이름은 바로 집을 수 있다. 노선 위에 걸친 이름은 노선이 먼저다. */
export function grabAt(p: Vec): { s: Station; txt: boolean } | null {
  let best: Station | null = null,
    least = Infinity;
  for (const s of app.map.stations) {
    const b = markerBox(s),
      d = Math.hypot(Math.max(b.l - p[0], 0, p[0] - b.r), Math.max(b.t - p[1], 0, p[1] - b.b)),
      c = Math.hypot((b.l + b.r) / 2 - p[0], (b.t + b.b) / 2 - p[1]);
    if (d <= 3 / app.view.k && c < least) {
      best = s;
      least = c;
    }
  }
  if (best) return { s: best, txt: false };
  if (hostsOf(p, shownPaths(), 80).some((h) => h.d <= (lineOf(h.q.line)?.w ?? 13) / 2 + 3 / app.view.k))
    return null;
  const on = [...app.map.stations].reverse().find((s) => {
    const b = nameSlab(s);
    return b && inSlab(p, b);
  });
  return on ? { s: on, txt: true } : null;
}

export const hoverTool = (e: MouseEvent) => steady(() => hover(e));

function hover(e: MouseEvent) {
  const p = toMap(e.clientX, e.clientY),
    old = app.tool == "st" && grabAt(p);
  if (app.tool == "st") svg.style.cursor = old ? "move" : "crosshair";
  if (old) {
    app.ghost = null;
    drawOverlay();
    return;
  }
  app.ghost = isDrawTool(app.tool)
    ? snapDraw(p, app.tool, e.shiftKey)
    : app.tool == "st"
      ? stopGhost(p, e.shiftKey)
      : app.tool == "arr"
        ? arrowGhost(p)
        : null;
  drawOverlay();
}

export function addPath(o: Pick<MapPath, "k" | "line" | "pts" | "closed">, pass?: boolean[]) {
  const p: MapPath = {
    id: uid(),
    name: { area: "땅", river: "강", border: "경계", line: "" }[o.k],
    color: { area: "#FFFFFF", river: waterCol(), border: "#2B2B2B", line: "#FFFFFF" }[o.k],
    w: { river: 15, border: 2.5, area: 13, line: 13 }[o.k],
    ...o,
  };
  if (o.k == "area") {
    const c = o.pts.reduce<Vec>((a, q) => [a[0] + q[0] / o.pts.length, a[1] + q[1] / o.pts.length], [0, 0]);
    if (
      app.map.paths.some((q) => q.k == "area" && q.color != waterCol() && insidePolygon(c, q.pts)) ||
      app.map.bg.toUpperCase() == "#FFFFFF"
    ) {
      p.color = waterCol();
      p.name = "호수";
    }
  }
  const was = beforePath(p.line);
  app.map.paths.push(p);
  if (p.k == "line") linkPath(p, was, pass);
  app.tool = "sel";
  svg.style.cursor = "default";
  select({ t: "path", id: p.id });
  refresh();
  scheduleSave();
  return p;
}

/** p와 같은 길을 달리는 노선을 더한다. id가 "+"이면 새 노선을 만든다. */
export function addAlong(p: MapPath, id: string) {
  commit();
  const line = id == "+" ? newLine().id : id;
  addPath({ k: "line", line, pts: clone(p.pts), closed: p.closed });
  toast("나란히 그렸어요. 필요 없는 끝 꼭짓점은 지우면 돼요");
}

export const waterCol = () =>
  app.map.paths.find((p) => p.k == "river")?.color ||
  (app.map.bg.toUpperCase() == "#FFFFFF" ? "#CFE8F6" : app.map.bg);

export function finishDraft(quiet?: boolean) {
  const d = app.draft;
  app.draft = null;
  app.ghost = null;
  if (!d) {
    return;
  }
  const kept = d.pts.filter((p, i, a) => !i || p[0] != a[i - 1][0] || p[1] != a[i - 1][1]),
    P = kept.map((p) => point(p[0], p[1], p[2])),
    /* 구간마다 역에 서지 않고 지나갈지 */
    pass = kept.slice(1).map((p) => !!(d.pass || p.ns));
  if (d.closed) pass.push(!!(d.pass || d.shut));
  if (P.length < (d.k == "area" ? 3 : 2)) {
    if (!quiet) refresh();
    return;
  }
  commit();
  if (d.ext) {
    const q = pathOf(d.ext);
    if (q) {
      const was = beforePath(q.line);
      if (d.rev) {
        /* 닫는 구간은 뒤집어도 끝에 남는다 */
        const last = d.closed ? pass.pop()! : null;
        pass.reverse();
        if (last != null) pass.push(last);
      }
      q.pts = d.rev ? P.reverse() : P;
      q.closed = !!d.closed;
      if (q.k == "line") linkPath(q, was, pass);
      const t = app.tool;
      select({ t: "path", id: q.id });
      app.tool = quiet ? t : "sel";
      refresh();
      scheduleSave();
      return;
    }
  }
  addPath({ k: d.k, line: d.line, pts: P, closed: d.k == "area" || !!d.closed }, pass);
}

export function clickTool(p: Vec, e: PointerEvent) {
  if (isDrawTool(app.tool)) {
    const g = snapDraw(p, app.tool, e.shiftKey);
    if (!app.draft) {
      app.draft = { k: app.tool, line: app.lineId, color: waterCol(), pts: [g] };
      if (app.tool == "line" && !lineOf(app.lineId)) {
        newLine();
        app.draft.line = app.lineId;
      }
      if (app.tool != "area") {
        const q = app.map.paths.find(
          (q) =>
            q.k == app.tool &&
            !q.closed &&
            (app.tool != "line" || q.line == app.lineId) &&
            [q.pts[0], q.pts[q.pts.length - 1]].some((v) => v[0] == g[0] && v[1] == g[1]),
        );
        if (q) {
          const rev = q.pts[0][0] == g[0] && q.pts[0][1] == g[1];
          const seen = shownPath(q).pts;
          app.draft.pts = q.pts.map((v, i): SnapPoint =>
            Object.assign([...v] as Point, { o: [seen[i][0] - v[0], seen[i][1] - v[1]] as Vec }),
          );
          if (rev) app.draft.pts.reverse();
          app.draft.ext = q.id;
          app.draft.rev = rev;
          toast("기존 구간에 이어서 그려요");
        }
      }
      refresh();
      return;
    }
    const l = app.draft.pts[app.draft.pts.length - 1];
    const at = seenAt(l);
    if (g.close) {
      app.draft.closed = true;
      app.draft.shut = e.altKey;
      finishDraft();
      return;
    }
    if (
      Math.hypot(l[0] - g[0], l[1] - g[1]) < 0.5 ||
      Math.hypot(at[0] - p[0], at[1] - p[1]) < 8 / app.view.k
    ) {
      if (app.draft.pts.length > 1) finishDraft();
      return;
    }
    if (g.via && !app.draft.pts.some((v) => v[2]))
      toast("노선을 따라 그렸어요. 곧게 이으려면 Shift를 누른 채 누르세요");
    const run = [...(g.via || []), g] as SnapPoint[];
    if (e.altKey && app.tool == "line") for (const v of run) v.ns = true;
    app.draft.pts.push(...run);
    app.ghost = null;
    drawOverlay();
    drawToolStrip();
    return;
  }
  if (app.tool == "st") {
    const q = snapStop(p, e.shiftKey),
      /* 이미 역이 있는 자리면 겹쳐 놓지 않고 그 역을 고른다 */
      old = app.map.stations.find((s) => s.pts.some((v) => Math.hypot(v[0] - q[0], v[1] - q[1]) < 8));
    if (!old || crossingOf(old)) commit();
    if (old) {
      if (linkCrossings([old])) toast("환승역으로 바꿨어요");
      select({ t: "st", id: old.id });
      refresh();
      scheduleSave();
      return;
    }
    const n = linesAt(q),
      s: Station = {
        id: uid(),
        pts: [q],
        mk: n > 1 ? "cap" : "dot",
        ko: NEW_NAME,
        en: "New station",
        koSub: "",
        enSub: "",
        note: "",
        size: n > 1 ? 28 : 23,
        al: "start",
        dx: 0,
        dy: 0,
      };
    app.map.stations.push(s);
    app.ghost = null;
    tidyName(s);
    select({ t: "st", id: s.id });
    refresh();
    scheduleSave();
    if (e.pointerType == "mouse") {
      $("#f-ko")?.focus();
      $<HTMLInputElement>("#f-ko")?.select();
    }
    return;
  }
  if (app.tool == "arr") {
    const a = app.map.arrows.find((a) => {
      const s = arrowSpot(a) || a;
      return Math.hypot(s.x - p[0], s.y - p[1]) < 14 / app.view.k + 4;
    });
    if (a) {
      commit();
      a.rev = !a.rev;
      select({ t: "arr", id: a.id });
      refresh();
      scheduleSave();
      return;
    }
    const q = snapStation(p);
    if (!hostsOf(q, app.map, 3).length) {
      toast("노선 위를 눌러 주세요");
      return;
    }
    commit();
    const n: Arrow = { id: uid(), x: q[0], y: q[1], rev: false, line: lineAt(p, 14 / app.view.k) };
    app.map.arrows.push(n);
    select({ t: "arr", id: n.id });
    refresh();
    scheduleSave();
    return;
  }
  if (app.tool == "ico") {
    commit();
    const n: Icon = {
      id: uid(),
      kind: app.iconKind,
      x: Math.round(p[0]),
      y: Math.round(p[1]),
      size: signLine(app.iconKind) ? signSize(signLine(app.iconKind)!) : 44,
      color: isBuiltin(app.iconKind) ? ICONS[app.iconKind][1] : "#FFFFFF",
    };
    app.map.icons.push(n);
    app.tool = "sel";
    svg.style.cursor = "default";
    select({ t: "ico", id: n.id });
    refresh();
    scheduleSave();
    return;
  }
  if (app.tool == "lab") {
    commit();
    const n: Label = {
      id: uid(),
      ko: "지역 이름",
      en: "Region",
      x: Math.round(p[0]),
      y: Math.round(p[1]),
      size: 23,
      color: "#8C8C8C",
      al: "middle",
      it: true,
      wt: 300,
    };
    const l = lineOf(app.tagLine);
    if (l)
      Object.assign(n, {
        ko: l.ko,
        en: l.en,
        color: l.color,
        al: "start",
        it: false,
        wt: 500,
        n: l.id,
        es: 66,
      });
    app.tagLine = undefined;
    app.map.labels.push(n);
    app.tool = "sel";
    svg.style.cursor = "default";
    select({ t: "lab", id: n.id });
    refresh();
    scheduleSave();
    $("#f-ko")?.focus();
    $<HTMLInputElement>("#f-ko")?.select();
  }
}

export function newLine() {
  const n = app.map.lines.length + 1,
    used = app.map.lines.map((l) => l.color.toUpperCase()),
    l: Line = {
      id: uid(),
      ko: n + "호선",
      en: "Line " + n,
      color: PALETTE.find((c) => !used.includes(c)) || PALETTE[n % PALETTE.length],
      w: app.map.lines[0]?.w || 13,
      leg: true,
    };
  app.map.lines.push(l);
  app.lineId = l.id;
  const g = app.map.legend,
    L = legend();
  if (L && Math.max(g.y, L.y) + L.h > app.map.h - 8) g.y = Math.max(8, Math.round(app.map.h - 8 - L.h));
  return l;
}
