import type { Icon, Label, Layer, Link, LinkStyle, Selection, Station, Tab } from "./types";
import { alignCorners, unbend } from "./align";
import { $ } from "./dom";
import { duplicate, order, removeSelected, split } from "./edit";
import { cellsOf, linesOf, nearLines, scaleOf, setOrder, swapLines } from "./bundle";
import { addExpress, flipSide, labelExpress, reverseExpress, setStops } from "./express";
import { ICONS, iconNote, isBuiltin, readLogo } from "./icons";
import { drawPanel, drawToolStrip, refresh } from "./panel";
import { cutPath, signEnds, toCircle } from "./shape";
import { addItem, addSamples, items, moveItem, setNote, tidyLegend } from "./legend";
import { connect, restyle, startLink } from "./links";
import { closePop, openPop } from "./popup";
import { app, commit, getItem, locked, onlySelected, stepHistory, visible } from "./state";
import { linkSelected, makeTransfer, merge, spots, tidyMoved, tidyName, tidyNames } from "./stations";
import { scheduleSave } from "./storage";
import { boxOf, labelText, placeName, stationText, tilt } from "./text";
import { dropThru, flipThru } from "./thru";
import { toast } from "./toast";
import { dropTransfer, turnSlashes } from "./transfer";
import { finishDraft, newLine, setTool, waterCol } from "./tools";
import { fit, zoom } from "./view";

function paint(color: string) {
  const p = onlySelected("path");
  if (!p) return;
  commit();
  p.color = color;
  refresh();
  scheduleSave();
}

/* 속 점선의 굵기와 진하기. 비우면 처음 모습 */
function dashLook(iw?: number, io?: number) {
  const l = onlySelected("line");
  if (!l) return;
  commit();
  delete l.iw;
  delete l.io;
  if (iw) Object.assign(l, { iw, io });
  refresh();
  scheduleSave();
}

/* data-a 단추가 하는 일 */
const ACTIONS: Record<string, () => void> = {
  merge,
  transfer: makeTransfer,
  link: linkSelected,
  tidy: tidyNames,
  split,
  dup: duplicate,
  addex: addExpress,
  exside: flipSide,
  exlabel: labelExpress,
  exall: () => setStops(true),
  exhub: () => setStops(false),
  expath() {
    const id = onlySelected("ex")?.path;
    if (!id) return;
    app.sel = [{ t: "path", id }];
    refresh();
  },
  legtidy: tidyLegend,
  legback() {
    app.leg = null;
    refresh();
  },
  legname() {
    const n = app.leg && app.map.legend.ic?.[app.leg];
    if (!n) return;
    commit();
    delete n.ko;
    delete n.en;
    refresh();
    scheduleSave();
  },
  legline() {
    const id = app.leg?.slice(2);
    if (!id) return;
    app.sel = [{ t: "line", id }];
    app.leg = null;
    refresh();
  },
  del: removeSelected,
  newline() {
    commit();
    newLine();
    const a = app.lineId;
    app.tool = "sel";
    setTool("line");
    app.lineId = a;
    refresh();
    scheduleSave();
  },
  drawline() {
    app.lineId = app.sel[0].id;
    setTool("line");
  },
  goline() {
    const line = onlySelected("path")?.line;
    if (!line) return;
    app.sel = [{ t: "line", id: line }];
    app.vertex = null;
    refresh();
  },
  circle: toCircle,
  cut: cutPath,
  sign() {
    const s = app.sel[0];
    if (s?.t != "line") return;
    app.iconKind = "n-" + s.id;
    setTool("ico");
    toast("번호를 놓을 곳을 누르세요");
  },
  signs: signEnds,
  nametag() {
    const s = app.sel[0];
    if (s?.t != "line") return;
    setTool("lab");
    app.tagLine = s.id;
    toast("이름표를 놓을 곳을 누르세요");
  },
  pass() {
    if (!app.draft) return;
    app.draft.pass = !app.draft.pass;
    drawToolStrip();
  },
  fin() {
    finishDraft();
  },
  cancel() {
    app.draft = null;
    app.ghost = null;
    refresh();
  },
  rev() {
    const a = onlySelected("arr");
    if (!a) return;
    commit();
    a.rev = !a.rev;
    refresh();
    scheduleSave();
  },
  flip() {
    const p = onlySelected("path");
    if (!p) return;
    commit();
    p.pts.reverse();
    /* 오른쪽·왼쪽은 나아가는 방향 기준이라 함께 뒤집는다 */
    reverseExpress(p);
    if (p.side) p.side = Object.fromEntries(Object.entries(p.side).map(([k, v]) => [k, -v]));
    app.vertex = null;
    refresh();
    scheduleSave();
    toast("화살표 방향도 함께 뒤집혔어요");
  },
  straighten() {
    const q = onlySelected("path");
    if (!q) return;
    unbend(q);
    refresh();
    scheduleSave();
  },
  align() {
    const q = onlySelected("path");
    if (!q) return;
    toast(`모서리 ${alignCorners(q)}곳을 맞췄어요`);
    refresh();
    scheduleSave();
  },
  gather() {
    app.gather = true;
    refresh();
  },
  linkbar: () => startLink("bar"),
  linkdot: () => startLink("dot"),
  linksolid: () => startLink("solid"),
  joinsolid: () => connect(app.sel[0]?.id, app.sel[1]?.id, "solid"),
  legkey: addSamples,
  flipthru: flipThru,
  inthin: () => dashLook(25, 100),
  insoft: () => dashLook(),
  joinbar: () => connect(app.sel[0]?.id, app.sel[1]?.id, "bar"),
  joindot: () => connect(app.sel[0]?.id, app.sel[1]?.id, "dot"),
  ungather() {
    if (app.linking) {
      app.linking = null;
      refresh();
      return;
    }
    app.gather = false;
    app.sel = app.sel.slice(0, 1);
    refresh();
  },
  adddot() {
    const s = onlySelected("st");
    if (!s) return;
    commit();
    const p = s.pts[s.pts.length - 1];
    s.pts.push([p[0] + 20 * scaleOf(s), p[1]]);
    refresh();
    scheduleSave();
  },
  rmdot() {
    const s = onlySelected("st");
    if (!s) return;
    commit();
    s.pts.pop();
    refresh();
    scheduleSave();
  },
  land() {
    paint("#FFFFFF");
  },
  water() {
    paint(waterCol());
  },
  front() {
    order(1);
  },
  back() {
    order(-1);
  },
  img() {
    $("#fImg").click();
  },
  logo() {
    const s = app.sel.length == 1 ? app.sel[0] : null;
    logoFor = { map: app.mapId, s: s?.t == "st" || s?.t == "ico" ? s : null };
    $("#fLogo").click();
  },
  noimg() {
    app.underlay = null;
    refresh();
  },
};

document.addEventListener("click", (e) => {
  const q = (s: string) => (e.target as Element).closest<HTMLElement>(s);
  let b: HTMLElement | null;
  if ((b = q("[data-a]"))) {
    ACTIONS[b.dataset.a!]?.();
    return;
  }
  if ((b = q("#strip [data-line]"))) {
    const id = b.dataset.line;
    if (app.draft) {
      finishDraft(true);
      app.tool = "line";
    }
    app.lineId = id;
    app.sel = [];
    setTool("line");
    return;
  }
  if ((b = q("[data-ico]"))) {
    app.iconKind = b.dataset.ico!;
    drawToolStrip();
    return;
  }
  if ((b = q("[data-uselogo]"))) {
    app.iconKind = b.dataset.uselogo!;
    setTool("ico");
    return;
  }
  if ((b = q("[data-rmlogo]"))) {
    const k = b.dataset.rmlogo!;
    commit();
    app.map.logos = app.map.logos.filter((l) => l.id != k);
    app.map.icons = app.map.icons.filter((i) => i.kind != k);
    for (const s of app.map.stations) if (s.ic) s.ic = s.ic.filter((x) => x != k);
    app.sel = [];
    refresh();
    scheduleSave();
    toast("로고를 지웠어요. 되돌리기로 살릴 수 있어요");
    return;
  }
  if ((b = q("[data-ic]"))) {
    const o = onlySelected("st");
    if (!o) return;
    commit();
    const k = b.dataset.ic!,
      I = o.ic || [];
    o.ic = I.includes(k) ? I.filter((x) => x != k) : [...I, k];
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("#body [data-line]"))) {
    app.lineId = b.dataset.line!;
    app.sel = [{ t: "line", id: app.lineId }];
    app.vertex = null;
    app.tool = "sel";
    app.tab = "prop";
    refresh();
    return;
  }
  if ((b = q("[data-tab]"))) {
    app.tab = b.dataset.tab as Tab;
    drawPanel();
    return;
  }
  if ((b = q("[data-set]"))) {
    commit();
    const item = getItem(app.sel[0])!,
      k = b.dataset.set!,
      v = b.dataset.val!;
    if (k == "al" && "al" in item && item.al != v) {
      /* 정렬을 바꿔도 글자가 제자리에 있도록 기준점을 옮긴다 */
      const o = item as Station | Label,
        x = boxOf("pts" in o ? stationText(o) : labelText(o));
      if (x) {
        const f = (a: string) => (a == "start" ? 0 : a == "end" ? x.w : x.w / 2),
          d = Math.round(f(v) - f(o.al)),
          /* 기울인 글자는 글자 방향으로 옮긴다 */
          t = ((o.rot ?? 0) * Math.PI) / 180,
          mx = Math.round(d * Math.cos(t)),
          my = Math.round(d * Math.sin(t));
        if ("pts" in o) {
          o.dx += mx;
          o.dy += my;
        } else {
          o.x += mx;
          o.y += my;
        }
      }
    }
    if (k == "mk" && v != "cap" && v != "bar" && "pts" in item && item.pts.length > 1)
      item.pts = [item.pts[0]];
    if (k == "kind" && isBuiltin(v)) {
      const o = item as Icon;
      if (!isBuiltin(o.kind) || o.color == ICONS[o.kind][1]) o.color = ICONS[v][1];
    }
    if (k == "k" && "a" in item && "b" in item) restyle(item as Link, v as LinkStyle);
    else (item as unknown as Record<string, unknown>)[k] = v;
    /* 표시가 커져 이름을 가리면 비켜 놓는다 */
    if (k == "mk" && v != "dot") tidyName(item as Station, true);
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-cell]"))) {
    const s = onlySelected("st"),
      { from, to } = b.dataset;
    if (!s) return;
    const was = spots();
    commit();
    setOrder(
      s,
      cellsOf(s).map(({ id }) => (id == from ? to! : id == to ? from! : id)),
    );
    tidyMoved(was);
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-swap]"))) {
    commit();
    swapLines(+b.dataset.swap!, b.dataset.from!, b.dataset.to!);
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-stop]"))) {
    const s = onlySelected("st"),
      l = b.dataset.stop!;
    if (!s) return;
    commit();
    /* 옆을 지나는 노선은 누르면 역에 붙고, 다시 누르면 떨어진다 */
    const side = nearLines(s).some((x) => x.id == l),
      held = s.join?.includes(l) && !(s.skip?.includes(l) ?? false);
    if (side || held) {
      s.join = side ? [...(s.join || []), l] : s.join!.filter((x) => x != l);
      if (s.ord) s.ord = s.ord.filter((x) => x != l);
      refresh();
      scheduleSave();
      return;
    }
    const k = s.skip || [];
    s.skip = k.includes(l) ? k.filter((x) => x != l) : [...k, l];
    if (linesOf(s).every((x) => s.skip!.includes(x.id))) s.skip = k;
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-tilt]"))) {
    const S = app.sel.flatMap((s) => (s.t == "st" ? (getItem(s) ?? []) : []));
    if (!S.length) return;
    commit();
    for (const s of S) tilt(s, +b.dataset.tilt!);
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-rmthru]"))) return dropThru(b.dataset.rmthru!);
  if ((b = q("[data-place]"))) {
    const s = onlySelected("st");
    if (!s) return;
    commit();
    if (b.dataset.place == "auto") tidyName(s);
    else placeName(s, b.dataset.place!);
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-way]"))) return turnSlashes(b.dataset.way!);
  if ((b = q("[data-rmtr]"))) return dropTransfer(+b.dataset.rmtr!);
  if ((b = q("[data-mv]"))) {
    const [i, d] = b.dataset.mv!.split(",").map(Number);
    commit();
    const [x] = app.map.lines.splice(i, 1);
    app.map.lines.splice(i + d, 0, x);
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-link]"))) {
    app.sel = [{ t: "lk", id: b.dataset.link! }];
    refresh();
    return;
  }
  if ((b = q("[data-st]"))) {
    app.sel = [{ t: "st", id: b.dataset.st! }];
    refresh();
    return;
  }
  if ((b = q("[data-ex]"))) {
    app.sel = [{ t: "ex", id: b.dataset.ex! }];
    app.vertex = null;
    app.tool = "sel";
    refresh();
    return;
  }
  if ((b = q("[data-legit]"))) {
    app.leg = b.dataset.legit!;
    refresh();
    return;
  }
  if ((b = q("[data-legmv]"))) {
    const [i, d] = b.dataset.legmv!.split(",").map(Number);
    moveItem(items()[i].k, d);
    return;
  }
  if ((b = q("[data-legvis]"))) {
    const k = b.dataset.legvis!;
    commit();
    setNote(k, { off: iconNote(k).on });
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-legadd]"))) {
    addItem(b.dataset.legadd!);
    return;
  }
  if ((b = q("[data-legsym]"))) {
    const x = app.map.legend.add?.find((x) => x.id == app.leg);
    if (!x) return;
    commit();
    x.sym = b.dataset.legsym!;
    refresh();
    scheduleSave();
    return;
  }
  if ((b = q("[data-vis]"))) {
    const k = b.dataset.vis as Layer;
    if (k == "leg") {
      commit();
      app.map.legend.on = !app.map.legend.on || visible.leg === false;
      visible.leg = true;
      scheduleSave();
    } else visible[k] = visible[k] === false;
    app.sel = [];
    refresh();
    return;
  }
  if ((b = q("[data-lock]"))) {
    const k = b.dataset.lock as Layer;
    locked[k] = !locked[k];
    app.sel = [];
    refresh();
    return;
  }
  if (!q("#pop") && !q("header button")) closePop();
});

$("#undo").onclick = () => stepHistory(app.undo, app.redo);

$("#redo").onclick = () => stepHistory(app.redo, app.undo);

$("#zi").onclick = () => zoom(1.25);

$("#zo").onclick = () => zoom(0.8);

$("#zf").onclick = fit;

/* 올린 로고를 넣을 곳. s가 없으면 지도에 새로 놓는다 */
let logoFor: { map: string; s: Extract<Selection, { t: "st" | "ico" }> | null } | null = null;

$("#fLogo").onchange = async (e) => {
  const input = e.target as HTMLInputElement,
    f = input.files?.[0],
    to = logoFor;
  input.value = "";
  if (!f || !to) return;
  let l;
  try {
    l = await readLogo(f);
  } catch {
    toast("이 이미지는 읽지 못했어요. PNG, JPG, SVG로 올려 주세요");
    return;
  }
  if (to.map !== app.mapId) return;
  commit();
  app.map.logos.push(l);
  const o = to.s && getItem(to.s);
  if (!to.s || !o) {
    app.iconKind = l.id;
    setTool("ico");
    scheduleSave();
    toast("로고를 올렸어요. 놓을 곳을 누르세요");
    return;
  }
  if ("pts" in o) o.ic = [...(o.ic || []), l.id];
  else o.kind = l.id;
  refresh();
  scheduleSave();
  toast("로고를 넣었어요");
};

$("#fImg").onchange = (e) => {
  const input = e.target as HTMLInputElement,
    f = input.files?.[0];
  input.value = "";
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    app.underlay = { src: String(r.result), o: 0.4 };
    refresh();
  };
  r.readAsDataURL(f);
};

$("#outBtn").onclick = (e) =>
  openPop(
    e.currentTarget as HTMLElement,
    `<button class="it" data-x="png2">PNG 이미지<small>${app.map.w * 2} × ${app.map.h * 2}px, 공유하거나 올릴 때</small></button><button class="it" data-x="png1">PNG 작게<small>${app.map.w} × ${app.map.h}px</small></button><button class="it" data-x="svg">SVG<small>일러스트레이터나 피그마에서 이어서 작업할 때</small></button><hr><button class="it" data-x="json">편집 파일 (JSON)<small>나중에 다시 불러와 고칠 때</small></button>`,
  );
