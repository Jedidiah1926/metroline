import type {
  LinkStyle,
  Draft,
  Drag,
  Slab,
  ItemKind,
  Items,
  Layer,
  Line,
  MetroMap,
  Selection,
  SnapPoint,
  Tab,
  Tool,
  View,
} from "./types";
import { $ } from "./dom";
import { refresh } from "./panel";
import { scheduleSave } from "./storage";

/** 화면 전체가 함께 쓰는 상태. map은 시작할 때 storage.ts가 채운다. */
export const app: {
  map: MetroMap;
  mapId: string;
  sel: Selection[];
  /** 고른 꼭짓점 번호 */
  vertex: number | null;
  /** 고른 범례 안에서 다시 고른 항목 */
  leg: string | null;
  /** 합칠 역을 차례로 고르는 중 */
  gather: boolean;
  /** 이을 다른 역을 고르는 중이면 그 모양 */
  linking: LinkStyle | null;
  tool: Tool;
  tab: Tab;
  /** 지금 그리는 노선 */
  lineId: string | undefined;
  iconKind: string;
  /** 이름표를 놓으려는 노선 */
  tagLine?: string;
  draft: Draft | null;
  /** 포인터를 따라다니는 다음 점 */
  ghost: SnapPoint | null;
  /** 맞춤 안내선: 점과 방향 */
  guides: [number, number, number, number][];
  view: View;
  fitted: boolean;
  undo: string[];
  redo: string[];
  underlay: { src: string; o: number } | null;
  drag: Drag | null;
  /** 스페이스를 누르고 있는지 */
  space: boolean;
  /** PNG로 내보낼 때 로고를 따로 모으는 곳 */
  logoSink: (Slab & { src: string })[] | null;
} = {
  map: null as unknown as MetroMap,
  mapId: "",
  sel: [],
  vertex: null,
  leg: null,
  tool: "sel",
  gather: false,
  linking: null,
  tab: "prop",
  lineId: undefined,
  iconKind: "air",
  draft: null,
  ghost: null,
  guides: [],
  view: { x: 0, y: 0, k: 1 },
  fitted: true,
  undo: [],
  redo: [],
  underlay: null,
  drag: null,
  space: false,
  logoSink: null,
};

export const LAYERS: [Layer, string][] = [
  ["leg", "범례"],
  ["lab", "지역 글자"],
  ["st", "역"],
  ["ico", "아이콘"],
  ["arr", "방향 화살표"],
  ["line", "노선"],
  ["border", "경계선"],
  ["geo", "땅과 물"],
];

export const visible: Partial<Record<Layer, boolean>> = {};

export const locked: Partial<Record<Layer, boolean>> = {};

export const options = { octo: true, grid: true, glue: true };

/* 지난번에 찾은 자리. 그 자리에 그대로 있을 때만 믿는다 */
const seat = new Map<string | undefined, number>();

export function lineOf(id: string | undefined): Line | undefined {
  const L = app.map.lines,
    l = L[seat.get(id) ?? -1];
  if (l && l.id === id) return l;
  const i = L.findIndex((l) => l.id === id);
  if (i >= 0) seat.set(id, i);
  return L[i];
}

export const pathOf = (id: string) => app.map.paths.find((p) => p.id === id);

export const COLLECTIONS = {
  st: "stations",
  arr: "arrows",
  lab: "labels",
  ico: "icons",
  path: "paths",
  line: "lines",
  ex: "express",
  lk: "links",
} as const;

/** 고른 것의 내용. 이미 지워졌으면 undefined. */
export function getItem<K extends ItemKind>(s: { t: K; id: string }): Items[K] | undefined {
  if (s.t == "leg") return app.map.legend as Items[K];
  const list: { id: string }[] = app.map[COLLECTIONS[s.t as Exclude<ItemKind, "leg">]];
  return list.find((o) => o.id === s.id) as Items[K] | undefined;
}

export const isSel = (t: ItemKind, id: string) => app.sel.some((s) => s.t === t && s.id === id);

/** 그 종류 하나만 골랐을 때 그 내용. */
export const onlySelected = <K extends ItemKind>(t: K): Items[K] | undefined =>
  app.sel.length == 1 && app.sel[0].t === t ? getItem({ t, id: app.sel[0].id }) : undefined;

export const snapshot = () => JSON.stringify(app.map);

export function commit(s?: string) {
  app.undo.push(s || snapshot());
  if (app.undo.length > 120) app.undo.shift();
  app.redo = [];
  updateUndoButtons();
}

export function updateUndoButtons() {
  $<HTMLButtonElement>("#undo").disabled = !app.undo.length;
  $<HTMLButtonElement>("#redo").disabled = !app.redo.length;
}

export function stepHistory(a: string[], b: string[]) {
  const json = a.pop();
  if (json === undefined) return;
  b.push(snapshot());
  app.map = JSON.parse(json);
  app.sel = app.sel.filter((s) => getItem(s));
  app.vertex = null;
  app.draft = null;
  if (!lineOf(app.lineId)) app.lineId = app.map.lines[0]?.id;
  refresh();
  scheduleSave();
}
