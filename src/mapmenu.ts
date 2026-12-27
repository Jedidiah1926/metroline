import { $ } from "./dom";
import { renderPng, saveFile, svgWrap } from "./exporting";
import { parseMap } from "./load";
import { closePop, openPop } from "./popup";
import { legend } from "./legend";
import { allTexts, mapSvg, textSvg } from "./render";
import { blank, haekyeong, viceCity } from "./samples";
import { seoul } from "./seoul";
import { app, snapshot } from "./state";
import { discardChanges, flushSave, maps, openMap, openNew, pullMaps, putMap } from "./storage";
import { toast } from "./toast";
import { esc } from "./util";

$("#mapBtn").onclick = (e) => {
  flushSave();
  pullMaps();
  const L = Object.entries(maps)
    .filter(([, m]) => !m.deleted)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  openPop(
    e.currentTarget as HTMLElement,
    L.map(
      ([id, m]) =>
        `<div class="row ${id == app.mapId ? "cur" : ""}"><button class="m" data-open="${esc(id)}"><span><b>${esc(m.name)}</b><small>${m.updatedAt > 1 ? new Date(+m.updatedAt).toLocaleDateString("ko-KR") : "새 형식으로 바꿔 두었어요"}</small></span></button><button class="b d" data-rm="${esc(id)}">삭제</button></div>`,
    ).join("") +
      (L.length ? "<hr>" : "") +
      `<button class="it" data-x="new">새 지도</button><button class="it" data-x="copy">지금 지도 복제</button><button class="it" data-x="load">편집 파일 불러오기</button><hr><button class="it" data-x="seoul">예시: 서울 지하철</button><button class="it" data-x="vice">예시: 바이스 시티</button><button class="it" data-x="hae">예시: 해경특별시</button>`,
  );
};

$("#pop").onclick = async (e) => {
  const at = (s: string) => (e.target as Element).closest<HTMLElement>(s);
  let b = at("[data-open]");
  if (b) {
    closePop();
    openMap(b.dataset.open!);
    return;
  }
  if ((b = at("[data-rm]"))) {
    if (!b.dataset.ok) {
      b.dataset.ok = "1";
      b.textContent = "정말 삭제";
      return;
    }
    const id = b.dataset.rm!;
    if (id == app.mapId) discardChanges();
    putMap(id, { deleted: true, name: "", json: "", updatedAt: Date.now() });
    closePop();
    if (id == app.mapId) {
      const n = Object.keys(maps).find((k) => !maps[k].deleted);
      if (n) openMap(n);
      else openNew(viceCity());
    }
    toast("지도를 지웠어요");
    return;
  }
  b = at("[data-x]");
  if (!b) return;
  closePop();
  const x = b.dataset.x!;
  if (x == "new") openNew(blank(), true);
  if (x == "copy") {
    const m = JSON.parse(snapshot());
    m.name += " 사본";
    openNew(m, true);
    toast("복제한 지도를 열었어요");
  }
  if (x == "load") $("#fJson").click();
  if (x == "seoul") openNew(seoul());
  if (x == "vice") openNew(viceCity());
  if (x == "hae") openNew(haekyeong());
  if (x == "svg") {
    const L = legend();
    saveFile("svg", svgWrap(mapSvg() + textSvg(allTexts()) + (L ? L.o + textSvg(L.T) : "")));
  }
  if (x == "json") saveFile("json", JSON.stringify(app.map));
  if (x.startsWith("png")) {
    toast("그림을 만들고 있어요");
    try {
      saveFile("png", await renderPng(+x[3]));
    } catch {
      toast("그림이 너무 커요. PNG 작게 또는 SVG로 저장해 보세요");
    }
  }
};

$("#fJson").onchange = async (e) => {
  const input = e.target as HTMLInputElement,
    f = input.files?.[0];
  input.value = "";
  if (!f) return;
  try {
    openNew(parseMap(JSON.parse(await f.text())), true);
    toast("불러왔어요");
  } catch {
    toast("노선도 편집 파일이 아니에요");
  }
};
