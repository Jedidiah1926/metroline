import type { ClaudeCollection, MetroMap, SavedMap } from "./types";
import { $, svg } from "./dom";
import { parseMap } from "./load";
import { refresh } from "./panel";
import { draw } from "./render";
import { viceCity } from "./samples";
import { app, snapshot } from "./state";
import { toast } from "./toast";
import { uid } from "./util";
import { fit } from "./view";

export let maps: Record<string, SavedMap> = {};

/* Claude 계정에 연결됐을 때만 있다 */
let cloud: ClaudeCollection | null = null;

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/* 마지막 저장 뒤에 고친 것이 있는지 */
let touched = false;

const STORE_PREFIX = "metro2:";

const storeSet = (k: string, v: string) => {
  try {
    localStorage.setItem(STORE_PREFIX + k, v);
    return true;
  } catch {
    return false;
  }
};

const storeGet = (k: string) => {
  try {
    return localStorage.getItem(STORE_PREFIX + k);
  } catch {
    return null;
  }
};

const setStatus = (t: string) => {
  $("#stat").textContent = t;
};

export function scheduleSave() {
  touched = true;
  setStatus("저장 중");
  clearTimeout(saveTimer);
  const id = app.mapId;
  saveTimer = setTimeout(() => flushSave(id), 700);
}

let cloudQueue: Promise<unknown> = Promise.resolve();

let warned = false;

const readStored = (): Record<string, SavedMap> => JSON.parse(storeGet("maps") ?? "null") || {};

/* 다른 탭이 저장한 지도를 덮어쓰지 않도록, 더 새로운 것을 먼저 가져온다 */
export function pullMaps() {
  try {
    for (const [k, m] of Object.entries(readStored()))
      if (m && (!maps[k] || m.updatedAt > maps[k].updatedAt)) maps[k] = m;
  } catch {}
}

function saveFailed() {
  setStatus("저장하지 못함");
  if (!warned) toast("브라우저에 저장하지 못했어요. 내보내기에서 편집 파일(JSON)로 보관해 주세요");
  warned = true;
}

export function flushSave(id = app.mapId) {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!touched || id !== app.mapId) return;
  touched = false;
  putMap(id, { name: app.map.name, json: snapshot(), updatedAt: Date.now() });
}

export function putMap(id: string, r: SavedMap) {
  pullMaps();
  maps[id] = r;
  const ok = storeSet("maps", JSON.stringify(maps));
  storeSet("cur", app.mapId);
  if (ok) warned = false;
  if (!cloud) {
    ok ? setStatus("이 브라우저에 저장됨") : saveFailed();
    return;
  }
  const account = cloud;
  cloudQueue = cloudQueue
    .then(() => account.doc("m-" + id).set(r))
    .then(
      () => {
        if (!saveTimer) setStatus("저장됨");
      },
      () => (ok ? setStatus("이 브라우저에만 저장됨") : saveFailed()),
    );
}

export function openMap(id: string) {
  flushSave();
  pullMaps();
  try {
    app.map = parseMap(JSON.parse(maps[id].json));
  } catch {
    toast("이 지도를 열지 못했어요");
    return;
  }
  app.mapId = id;
  storeSet("cur", id);
  resetEditor();
}

function resetEditor() {
  app.sel = [];
  app.vertex = null;
  app.undo = [];
  app.redo = [];
  app.draft = null;
  app.tool = "sel";
  app.tab = "prop";
  app.lineId = app.map.lines[0]?.id;
  app.underlay = null;
  svg.style.cursor = "default";
  refresh();
  fit();
}

export function openNew(m: MetroMap, keep?: boolean) {
  flushSave();
  app.map = m;
  app.mapId = uid();
  resetEditor();
  if (keep) {
    touched = true;
    flushSave();
  }
}

/* 이전 편집기의 지도를 목록에 한 번 옮겨 둔다 */
function importOld(j: string | null | undefined) {
  if (maps.old || !j) return;
  try {
    const m = parseMap(JSON.parse(j));
    maps.old = {
      name: m.name + " (이전 편집기)",
      json: JSON.stringify({ ...m, name: m.name + " (이전 편집기)" }),
      updatedAt: 1,
    };
  } catch {}
}

/** 저장하지 않은 변경을 버린다. */
export function discardChanges() {
  clearTimeout(saveTimer);
  touched = false;
}

/** 마지막에 보던 지도를 열고, Claude 계정이 있으면 이어서 합친다. */
export function start() {
  try {
    maps = readStored();
  } catch {
    maps = {};
  }

  try {
    importOld(localStorage.getItem("metro-editor-map-v1"));
  } catch {}

  {
    const c = storeGet("cur");
    if (c && maps[c] && !maps[c].deleted) openMap(c);
    if (!app.map) {
      app.map = viceCity();
      app.mapId = uid();
      resetEditor();
    }
  }

  document.fonts?.ready.then(() => draw());

  document.fonts?.addEventListener?.("loadingdone", () => {
    if (!app.drag) draw();
  });

  addEventListener("pagehide", () => flushSave());

  document.addEventListener("visibilitychange", () => document.hidden && flushSave());

  void joinCloud();
}

async function joinCloud() {
  try {
    const [db, u] = await Promise.all([window.claude?.use?.("db"), window.claude?.use?.("user")]),
      id = db && u && (await u.id());
    if (!id) return;
    const c = db.collection("data/users/" + id),
      q = await Promise.race([c.get(), new Promise<never>((_, n) => setTimeout(n, 10000))]);
    let newest: string | null = null;
    for (const d of q.docs) {
      const r = d.data();
      if (d.id == "map") {
        importOld(r.json);
        continue;
      }
      if (!d.id.startsWith("m-")) continue;
      const k = d.id.slice(2);
      if (!maps[k] || maps[k].updatedAt < (r.updatedAt ?? 0))
        maps[k] = {
          name: String(r.name || ""),
          json: String(r.json || ""),
          updatedAt: Number(r.updatedAt) || 0,
          deleted: !!r.deleted,
        };
      if (!r.deleted && (!newest || (r.updatedAt ?? 0) > maps[newest].updatedAt)) newest = k;
    }
    cloud = c;
    pullMaps();
    storeSet("maps", JSON.stringify(maps));
    if (!touched && !app.undo.length && !app.draft && !app.drag) {
      const t =
        newest && (!maps[app.mapId] || maps[app.mapId].deleted)
          ? newest
          : maps[app.mapId] && !maps[app.mapId].deleted && maps[app.mapId].json != snapshot()
            ? app.mapId
            : null;
      if (t) openMap(t);
    }
  } catch {}
}
