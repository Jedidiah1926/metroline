import type { Vec } from "./types";
import { $, svg } from "./dom";
import { steady } from "./bundle";
import { legend } from "./legend";
import { draw, drawHits, drawOverlay } from "./render";
import { app } from "./state";

export function setView() {
  const r = svg.getBoundingClientRect();
  svg.setAttribute(
    "viewBox",
    `${app.view.x} ${app.view.y} ${Math.max(1, r.width) / app.view.k} ${Math.max(1, r.height) / app.view.k}`,
  );
  $("#zf").textContent = Math.round(app.view.k * 100) + "%";
}

export const toMap = (x: number, y: number): Vec => {
  const r = svg.getBoundingClientRect();
  return [app.view.x + (x - r.left) / app.view.k, app.view.y + (y - r.top) / app.view.k];
};

export function fit() {
  const r = svg.getBoundingClientRect();
  if (!r.width) return;
  const k = Math.min((r.width - 32) / app.map.w, (r.height - 32) / app.map.h);
  app.view = { k, x: app.map.w / 2 - r.width / 2 / k, y: app.map.h / 2 - r.height / 2 / k };
  app.fitted = true;
  setView();
  draw();
}

export function zoom(f: number, x?: number, y?: number) {
  const r = svg.getBoundingClientRect();
  x ??= r.left + r.width / 2;
  y ??= r.top + r.height / 2;
  const w = toMap(x, y),
    k = Math.min(8, Math.max(0.08, app.view.k * f));
  app.view = { k, x: w[0] - (x - r.left) / k, y: w[1] - (y - r.top) / k };
  app.fitted = false;
  setView();
  steady(() => drawHits(legend()));
  drawOverlay();
}

svg.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (e.ctrlKey || (!e.shiftKey && Math.abs(e.deltaX) < 1))
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
    else {
      app.view.x += (e.deltaX || e.deltaY) / app.view.k;
      app.view.y += (e.shiftKey ? 0 : e.deltaY) / app.view.k;
      app.fitted = false;
      setView();
    }
  },
  { passive: false },
);

new ResizeObserver(() => {
  if (app.map) app.fitted ? fit() : setView();
}).observe(svg);
