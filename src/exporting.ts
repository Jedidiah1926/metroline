import type { ClaudeDownloads, TextRun, Turn } from "./types";
import { legend } from "./legend";
import { allTexts, mapSvg } from "./render";
import { app } from "./state";
import { fontOf } from "./text";
import { toast } from "./toast";
import { FONT, esc } from "./util";

export const svgWrap = (s: string, k = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${app.map.w * k}" height="${app.map.h * k}" viewBox="0 0 ${app.map.w} ${app.map.h}" font-family="${esc(FONT)}">${s}</svg>`;

export async function renderPng(k: number): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = Math.round(app.map.w * k);
  c.height = Math.round(app.map.h * k);
  const x = c.getContext("2d")!;
  const im = (s: string) =>
    new Promise<void>((ok, no) => {
      const i = new Image();
      i.onload = () => {
        x.drawImage(i, 0, 0, c.width, c.height);
        ok();
      };
      i.onerror = no;
      i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgWrap(s, k));
    });
  const lean = (r?: Turn) => {
    if (!r) return;
    x.translate(r.x, r.y);
    x.rotate((r.a * Math.PI) / 180);
    x.translate(-r.x, -r.y);
  };
  const tx = (T: TextRun[]) => {
    x.save();
    x.scale(k, k);
    for (const t of T) {
      x.font = fontOf(t);
      x.fillStyle = t.c;
      x.textAlign = t.a == "middle" ? "center" : t.a == "end" ? "right" : "left";
      if ("letterSpacing" in x) x.letterSpacing = -t.s * 0.02 + "px";
      x.save();
      lean(t.rot);
      if (t.o) {
        x.strokeStyle = t.o;
        x.lineWidth = t.s * 0.22;
        x.lineJoin = "round";
        x.strokeText(t.t, t.x, t.y);
      }
      x.fillText(t.t, t.x, t.y);
      x.restore();
    }
    x.restore();
  };
  /* 로고는 그림에서 빼 두었다가 따로 그린다 */
  type Logos = NonNullable<typeof app.logoSink>;
  const collect = <R>(f: () => R): [R, Logos] => {
    const logos: Logos = [];
    app.logoSink = logos;
    try {
      return [f(), logos];
    } finally {
      app.logoSink = null;
    }
  };
  const paste = async (logos: Logos) => {
    for (const l of logos) {
      const i = new Image();
      i.src = l.src;
      await i.decode();
      x.imageSmoothingQuality = "high";
      x.save();
      x.scale(k, k);
      lean(l.rot);
      x.drawImage(i, l.x, l.y, l.w, l.h);
      x.restore();
    }
  };
  const T = allTexts(),
    [base, onMap] = collect(mapSvg),
    [L, onLegend] = collect(legend);
  await Promise.all(
    [...new Set([...T, ...(L ? L.T : [])].map((t) => fontOf(t)))].map((f) =>
      document.fonts.load(f, "가A").catch(() => []),
    ),
  );
  await im(base);
  await paste(onMap);
  tx(T);
  if (L) {
    await im(L.o);
    await paste(onLegend);
    tx(L.T);
  }
  return new Promise((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(new Error("canvas too large"))), "image/png"),
  );
}

let downloads: ClaudeDownloads | null = null;

const fileName = (x: string) => (app.map.name.replace(/[\\/:*?"<>|]+/g, "").trim() || "노선도") + "." + x;

export async function saveFile(ext: "png" | "svg" | "json", data: string | Blob) {
  if (!window.claude) {
    const u = URL.createObjectURL(
        data instanceof Blob
          ? data
          : new Blob([data], { type: ext == "svg" ? "image/svg+xml" : "application/json" }),
      ),
      a = document.createElement("a");
    a.href = u;
    a.download = fileName(ext);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
    toast("파일을 내려받았어요");
    return;
  }
  downloads ??= (await window.claude.use?.("downloads").catch(() => null)) ?? null;
  if (!downloads) {
    toast("여기서는 파일을 저장할 수 없어요. Claude에서 열어 주세요");
    return;
  }
  try {
    await downloads.save({ filename: fileName(ext), data });
    toast("저장했어요");
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    if (code == "declined") return;
    toast(code == "rate_limited" ? "잠시 뒤에 다시 눌러 주세요" : "파일을 저장하지 못했어요");
  }
}
