import { h, icon, num, clamp, clone, uid, fire, entityName, OPS } from "./util.js";
import { WIDGETS, makeWidget, widgetForEntity, defaultTap } from "./widgets.js";
import { Surface, SURFACE_CSS } from "./surface.js";
import { field, colorField, searchEntities, yaml } from "./fields.js";
import { normalize, CARD_TYPE } from "./card.js";
import EDITOR_CSS from "./editor.css";

const DIRS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const rot = (x, y, deg) => { const a = (deg * Math.PI) / 180; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; };
const PREFS = "kartenstudio-card";
let clipboard = [];

export class Kartenstudio extends HTMLElement {
  /** onApply(config) wird beim Übernehmen gerufen */
  open(config, hass, onApply) {
    this.cfg = normalize(config);
    const ids = new Set();
    for (const w of this.cfg.widgets) { if (!w.id || ids.has(w.id)) w.id = uid(); ids.add(w.id); }
    this._hass = hass; this.onApply = onApply; this.sel = new Set(); this.zoom = 1; this.tab = "widgets"; this.query = "";
    this.prefs = { snap: true, step: 10, show: true };
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem(PREFS) || "{}")); } catch {}
    this.history = [JSON.stringify(this.cfg)]; this.pos = 0;
    this._build();
    // Innerhalb von <home-assistant>, sonst fehlt eingebetteten HA-Karten der Kontext (Sprache, Verbindung …)
    (document.querySelector("home-assistant")?.shadowRoot || document.body).append(this);
    this.dlg.showModal();
    this.surface.hass = hass;
    this.refresh(true); this.fit(); this.dlg.focus();
  }

  set hass(v) { this._hass = v; if (this.surface) this.surface.hass = v; if (this.preview) this.preview.hass = v; }
  get hass() { return this._hass; }
  get selected() { return this.cfg.widgets.filter((w) => this.sel.has(w.id)); }

  _build() {
    const root = this.attachShadow({ mode: "open" });
    const b = (ic, title, fn, key) => h("button.ib", { type: "button", title, "aria-label": title, onclick: fn, "data-b": key }, icon(ic));
    this.surface = new Surface(this, { editing: true, scale: () => this.zoom });
    this.overlay = h("div.overlay"); this.gridEl = h("div.gridlines"); this.paper = h("div.paper", {}, this.surface.el, this.gridEl, this.overlay);
    this.pad = h("div.pad", {}, this.paper);
    this.canvas = h("div.canvas", {}, this.pad);
    this.left = h("aside.left"); this.right = h("aside.right"); this.status = h("div.status", { role: "status" });
    this.zoomLbl = h("button.zoom", { type: "button", title: "Ansicht einpassen", onclick: () => this.fit() });
    this.dlg = h("dialog.vis", { tabindex: -1, "aria-label": "Kartenstudio" },
      h("header", {},
        h("button.ib.mob", { type: "button", title: "Elemente", onclick: () => this._sheet("left") }, icon("mdi:shape-plus")),
        h("b.title", { textContent: "Kartenstudio" }),
        h("div.tools", {},
          h("span.grp", {}, b("mdi:undo", "Rückgängig (Strg+Z)", () => this.undo(-1), "undo"), b("mdi:redo", "Wiederholen (Strg+Y)", () => this.undo(1), "redo")),
          h("span.grp", {}, b("mdi:content-copy", "Duplizieren (Strg+D)", () => this.duplicate(), "sel"), b("mdi:delete-outline", "Löschen (Entf)", () => this.del(), "sel")),
          h("span.grp", {}, b("mdi:align-horizontal-left", "Links ausrichten", () => this.align("l"), "sel"), b("mdi:align-horizontal-center", "Waagerecht zentrieren", () => this.align("c"), "sel"), b("mdi:align-horizontal-right", "Rechts ausrichten", () => this.align("r"), "sel"),
            b("mdi:align-vertical-top", "Oben ausrichten", () => this.align("t"), "sel"), b("mdi:align-vertical-center", "Senkrecht zentrieren", () => this.align("m"), "sel"), b("mdi:align-vertical-bottom", "Unten ausrichten", () => this.align("b"), "sel"),
            b("mdi:distribute-horizontal-center", "Waagerecht verteilen", () => this.distribute("x", "w"), "three"), b("mdi:distribute-vertical-center", "Senkrecht verteilen", () => this.distribute("y", "h"), "three")),
          h("span.grp", {}, b("mdi:arrange-bring-to-front", "Ganz nach vorne", () => this.order("front"), "sel"), b("mdi:arrange-send-to-back", "Ganz nach hinten", () => this.order("back"), "sel")),
          h("span.grp", {}, b("mdi:grid", "Raster und Einrasten", () => { this.prefs.snap = !this.prefs.snap; this._savePrefs(); this.refresh(); }, "snap"),
            b("mdi:magnify-minus-outline", "Verkleinern", () => this.setZoom(this.zoom / 1.2)), this.zoomLbl, b("mdi:magnify-plus-outline", "Vergrößern", () => this.setZoom(this.zoom * 1.2))),
          h("span.grp", {}, b("mdi:code-braces", "Import / Export", () => this.importExport()), b("mdi:keyboard-outline", "Tastenkürzel", () => this.help()))),
        h("button.btn2", { type: "button", "data-b": "preview", onclick: () => this.togglePreview() }, icon("mdi:play"), h("span", { textContent: "Testen" })),
        h("button.btn2", { type: "button", onclick: () => this.cancel() }, icon("mdi:close"), h("span", { textContent: "Abbrechen" })),
        h("button.btn2.pri", { type: "button", onclick: () => this.apply() }, icon("mdi:check"), h("span", { textContent: "Übernehmen" })),
        h("button.ib.mob", { type: "button", title: "Eigenschaften", onclick: () => this._sheet("right") }, icon("mdi:tune"))),
      h("main", {}, this.left, this.canvas, this.right), this.status);
    root.append(h("style", { textContent: SURFACE_CSS + EDITOR_CSS }), this.dlg);
    this.canvas.addEventListener("pointerdown", (e) => this._down(e));
    this.canvas.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e); } }, { passive: false });
    this.dlg.addEventListener("cancel", (e) => { if (e.target === this.dlg) { e.preventDefault(); } });
    this.dlg.addEventListener("keydown", (e) => this._key(e));
    // Tastendrücke nicht an Home-Assistant-Kürzel durchreichen
    for (const t of ["keydown", "keyup", "keypress", "paste", "copy", "cut"]) this.addEventListener(t, (e) => e.stopPropagation());
    this._ro = new ResizeObserver(() => this._layout()); this._ro.observe(this.canvas);
    this._drawLeft();
  }

  _savePrefs() { try { localStorage.setItem(PREFS, JSON.stringify(this.prefs)); } catch {} }
  _sheet(side) { const o = side === "left" ? this.right : this.left; o.classList.remove("open"); this[side].classList.toggle("open"); }
  say(t) { this.status.textContent = t; this.status.classList.add("on"); clearTimeout(this._st); this._st = setTimeout(() => this.status.classList.remove("on"), 2600); }

  // ---------- Zustand ----------
  /** Alles neu zeichnen; props=true baut auch das Eigenschaften-Feld neu */
  refresh(props) {
    this.surface.setConfig(this.cfg);
    this._layout(); this._overlay();
    if (props) this._props();
    if (this.tab === "layers") this._drawLayers();
    const n = this.sel.size;
    const dis = { undo: this.pos === 0, redo: this.pos === this.history.length - 1, sel: !n, three: n < 3 };
    for (const el of this.dlg.querySelectorAll("header [data-b]")) if (el.dataset.b in dis) el.disabled = dis[el.dataset.b] || !!this.preview;
    this.dlg.querySelector('[data-b="snap"]').classList.toggle("act", this.prefs.snap);
    // Wurde das fokussierte Feld entfernt, sonst gehen Tastenkürzel ins Leere
    if (!this._modal && !this.shadowRoot.activeElement) this.dlg.focus({ preventScroll: true });
  }
  commit(props = false) {
    const s = JSON.stringify(this.cfg);
    if (s !== this.history[this.pos]) { this.history.splice(this.pos + 1); this.history.push(s); if (this.history.length > 200) this.history.shift(); this.pos = this.history.length - 1; }
    this.refresh(props);
  }
  undo(d) {
    if (this.preview || !this.history[this.pos + d]) return;
    this.pos += d; this.cfg = JSON.parse(this.history[this.pos]);
    this.sel = new Set(this.selected.map((w) => w.id)); this.refresh(true);
  }
  select(ids) { this.sel = new Set(ids); this.refresh(true); }

  // ---------- Ansicht ----------
  fit() {
    const r = this.canvas.getBoundingClientRect();
    this.setZoom(Math.min((r.width - 60) / this.cfg.width, (r.height - 60) / this.cfg.height, 2));
    this.canvas.scrollLeft = (this.canvas.scrollWidth - r.width) / 2; this.canvas.scrollTop = (this.canvas.scrollHeight - r.height) / 2;
  }
  setZoom(z, e) {
    const p = e && this.point(e);
    this.zoom = clamp(z, 0.1, 6); this._layout(); this._overlay();
    if (p) { const q = this.point(e); this.canvas.scrollLeft += (p[0] - q[0]) * this.zoom; this.canvas.scrollTop += (p[1] - q[1]) * this.zoom; }
  }
  _layout() {
    const z = this.zoom, W = this.cfg.width * z, H = this.cfg.height * z;
    this.paper.style.width = W + "px"; this.paper.style.height = H + "px";
    this.surface.el.style.transform = `scale(${z})`;
    const st = Math.max(2, num(this.prefs.step, 10)) * z;
    this.gridEl.style.cssText = `background-size:${st}px ${st}px;display:${this.prefs.snap && st >= 5 ? "block" : "none"}`;
    this.paper.classList.toggle("framed", this.cfg.frame !== false);
    this.zoomLbl.textContent = Math.round(z * 100) + " %";
  }
  point(e) { const r = this.paper.getBoundingClientRect(); return [(e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom]; }

  _overlay(guides = []) {
    const z = this.zoom, one = this.sel.size === 1, out = [];
    for (const w of this.selected) {
      const box = h("div.box" + (w.locked ? ".lock" : ""), { style: `left:${w.x * z}px;top:${w.y * z}px;width:${w.w * z}px;height:${w.h * z}px;transform:rotate(${num(w.rotation)}deg)` });
      if (one && !w.locked) {
        const small = w.w * z < 34 || w.h * z < 34;
        for (const d of DIRS) if (!small || d === "se" || (d === "e" && w.h * z < 34) || (d === "s" && w.w * z < 34)) box.append(h("i.hd.d-" + d, { "data-d": d }));
        box.append(h("i.rot", { title: "Drehen" }));
      }
      out.push(box);
    }
    if (!this.sel.size) out.push(h("i.hd.page", { "data-d": "page", title: "Kartengröße ziehen" }));
    for (const g of guides) out.push(h("div.guide." + g.axis, { style: g.axis === "x" ? `left:${g.at * z}px` : `top:${g.at * z}px` }));
    if (this._marquee) { const [a, b, c, d] = this._marquee; out.push(h("div.marquee", { style: `left:${Math.min(a, c) * z}px;top:${Math.min(b, d) * z}px;width:${Math.abs(c - a) * z}px;height:${Math.abs(d - b) * z}px` })); }
    this.overlay.replaceChildren(...out);
  }

  // ---------- Maus / Touch ----------
  _track(e, move, end) {
    // Zieht am Dialog, damit neu gezeichnete Griffe den Vorgang nicht abbrechen
    const id = e.pointerId;
    const mv = (x) => { if (x.pointerId === id) move(x); };
    const up = (x) => { if (x.pointerId !== id) return; for (const [t, f] of [["pointermove", mv], ["pointerup", up], ["pointercancel", up]]) window.removeEventListener(t, f, true); this.dlg.classList.remove("busy"); end?.(x); };
    window.addEventListener("pointermove", mv, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
  }
  _down(e) {
    if (this.preview || e.button > 1) return;
    if (e.target === this.canvas && (e.offsetX > this.canvas.clientWidth || e.offsetY > this.canvas.clientHeight)) return; // Bildlaufleiste
    this.dlg.focus({ preventScroll: true });
    this.left.classList.remove("open");
    if (e.button === 1) { // Ansicht verschieben
      e.preventDefault(); const s = [e.clientX, e.clientY, this.canvas.scrollLeft, this.canvas.scrollTop];
      return this._track(e, (m) => { this.canvas.scrollLeft = s[2] - m.clientX + s[0]; this.canvas.scrollTop = s[3] - m.clientY + s[1]; });
    }
    const t = e.target;
    if (t.dataset?.d === "page") return this._resizePage(e);
    if (t.classList.contains("rot")) return this._rotate(e);
    if (t.dataset?.d) return this._resize(e, t.dataset.d);
    const id = t.closest?.(".w")?.dataset.id;
    if (id) return this._move(e, id);
    if (e.pointerType === "touch" && !t.closest?.(".paper")) { this.select([]); return; }
    // Auswahlrahmen
    const a = this.point(e), base = e.shiftKey ? [...this.sel] : [];
    e.preventDefault();
    this._track(e, (m) => {
      const b = this.point(m); this._marquee = [...a, ...b];
      const [x1, x2] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y1, y2] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
      this.sel = new Set([...base, ...this.cfg.widgets.filter((w) => !w.locked && w.x < x2 && w.x + w.w > x1 && w.y < y2 && w.y + w.h > y1).map((w) => w.id)]);
      this._overlay();
    }, () => { if (!this._marquee) this.sel = new Set(base); this._marquee = null; this.refresh(true); });
  }
  _snapVal(v) { const s = Math.max(1, num(this.prefs.step, 10)); return this.prefs.snap ? Math.round(v / s) * s : Math.round(v); }

  _move(e, id) {
    e.preventDefault();
    const multi = e.shiftKey || e.ctrlKey || e.metaKey, was = this.sel.has(id);
    if (!was) { this.sel = multi ? new Set([...this.sel, id]) : new Set([id]); this.refresh(true); }
    const s = [e.clientX, e.clientY]; let moved = false, items, bb, lines;
    this._track(e, (m) => {
      const dx = (m.clientX - s[0]) / this.zoom, dy = (m.clientY - s[1]) / this.zoom;
      if (!moved) {
        if (Math.hypot(m.clientX - s[0], m.clientY - s[1]) < 4) return;
        moved = true; this.dlg.classList.add("busy");
        if (m.altKey) { const c = this.selected.map((w) => ({ ...clone(w), id: uid() })); this.cfg.widgets.push(...c); this.sel = new Set(c.map((w) => w.id)); }
        items = this.selected.filter((w) => !w.locked).map((w) => [w, w.x, w.y]);
        if (!items.length) return;
        bb = this._bounds(items.map((i) => i[0])); lines = this._lines();
      }
      if (!items.length) return;
      const g = this._snapMove(bb, dx, dy, lines, m.ctrlKey || m.metaKey);
      for (const [w, x, y] of items) { w.x = Math.round(x + g.dx); w.y = Math.round(y + g.dy); }
      this._live(g.guides);
    }, () => {
      if (moved) this.commit(true);
      else if (was) { if (multi) this.sel.delete(id); else this.sel = new Set([id]); this.refresh(true); }
    });
  }
  _bounds(ws) {
    const x = Math.min(...ws.map((w) => w.x)), y = Math.min(...ws.map((w) => w.y));
    return { x, y, w: Math.max(...ws.map((w) => w.x + w.w)) - x, h: Math.max(...ws.map((w) => w.y + w.h)) - y };
  }
  _lines() {
    const rest = this.cfg.widgets.filter((w) => !this.sel.has(w.id)), c = this.cfg;
    return { x: [0, c.width / 2, c.width, ...rest.flatMap((w) => [w.x, w.x + w.w / 2, w.x + w.w])], y: [0, c.height / 2, c.height, ...rest.flatMap((w) => [w.y, w.y + w.h / 2, w.y + w.h])] };
  }
  /** Hilfslinien gehen vor Raster; Strg gedrückt = völlig frei */
  _snapMove(bb, dx, dy, lines, free) {
    if (free || !this.prefs.snap) return { dx, dy, guides: [] };
    const guides = [], tol = 5 / this.zoom;
    const axis = (ax, p, size, d) => {
      let best = null;
      for (const off of [0, size / 2, size]) for (const l of lines[ax]) { const k = l - (p + d + off); if (Math.abs(k) < tol && (!best || Math.abs(k) < Math.abs(best.k))) best = { k, l }; }
      if (best) { guides.push({ axis: ax, at: best.l }); return d + best.k; }
      return this._snapVal(p + d) - p;
    };
    return { dx: axis("x", bb.x, bb.w, dx), dy: axis("y", bb.y, bb.h, dy), guides };
  }
  _live(guides) {
    this.surface.setConfig(this.cfg); this._overlay(guides);
    const w = this.selected[0];
    if (this.sel.size === 1) for (const k of ["x", "y", "w", "h", "rotation"]) { const f = this.right.querySelector(`[data-k="${k}"]`); if (f) f.value = w[k] ?? ""; }
  }
  _resize(e, dir) {
    e.preventDefault(); e.stopPropagation();
    const w = this.selected[0], o = clone(w), s = [e.clientX, e.clientY], a = num(w.rotation);
    const sx = /e/.test(dir) ? 1 : /w/.test(dir) ? -1 : 0, sy = /s/.test(dir) ? 1 : /n/.test(dir) ? -1 : 0;
    this.dlg.classList.add("busy"); const lines = this._lines();
    this._track(e, (m) => {
      const [lx, ly] = rot((m.clientX - s[0]) / this.zoom, (m.clientY - s[1]) / this.zoom, -a), free = m.ctrlKey || m.metaKey, guides = [];
      const edge = (ax, p, size, sign, d) => {
        if (!sign) return size;
        let at = sign > 0 ? p + size + d : p + d;
        if (!a && !free && this.prefs.snap) {
          const l = lines[ax].reduce((b, v) => (Math.abs(v - at) < Math.abs(b - at) ? v : b), Infinity);
          if (Math.abs(l - at) < 5 / this.zoom) { at = l; guides.push({ axis: ax, at }); } else at = this._snapVal(at);
          return Math.max(4, Math.round(sign > 0 ? at - p : p + size - at));
        }
        return Math.max(4, Math.round(size + sign * d));
      };
      let W = edge("x", o.x, o.w, sx, lx), H = edge("y", o.y, o.h, sy, ly);
      if (m.shiftKey && sx && sy) { const k = Math.max(W / o.w, H / o.h); W = Math.max(4, Math.round(o.w * k)); H = Math.max(4, Math.round(o.h * k)); }
      // Gegenüberliegende Seite bleibt stehen, auch wenn das Widget gedreht ist
      const [cx, cy] = rot((sx * (W - o.w)) / 2, (sy * (H - o.h)) / 2, a);
      w.w = W; w.h = H; w.x = Math.round(o.x + o.w / 2 + cx - W / 2); w.y = Math.round(o.y + o.h / 2 + cy - H / 2);
      this._live(guides);
    }, () => this.commit(true));
  }
  _rotate(e) {
    e.preventDefault(); e.stopPropagation();
    const w = this.selected[0], cx = w.x + w.w / 2, cy = w.y + w.h / 2; this.dlg.classList.add("busy");
    this._track(e, (m) => {
      const [x, y] = this.point(m); let d = (Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90;
      d = m.ctrlKey || m.metaKey ? Math.round(d) : Math.round(d / 15) * 15; d = ((d + 540) % 360) - 180;
      if (d) w.rotation = d; else delete w.rotation;
      this._live([]);
    }, () => this.commit(true));
  }
  _resizePage(e) {
    e.preventDefault(); e.stopPropagation(); const s = [e.clientX, e.clientY, this.cfg.width, this.cfg.height]; this.dlg.classList.add("busy");
    this._track(e, (m) => {
      this.cfg.width = clamp(this._snapVal(s[2] + (m.clientX - s[0]) / this.zoom), 20, 5000); this.cfg.height = clamp(this._snapVal(s[3] + (m.clientY - s[1]) / this.zoom), 20, 5000);
      this.surface.setConfig(this.cfg); this._layout(); this._overlay();
      for (const k of ["width", "height"]) { const f = this.right.querySelector(`[data-k="${k}"]`); if (f) f.value = this.cfg[k]; }
    }, () => this.commit(true));
  }
  /** Element aus der Palette: antippen = einfügen, ziehen = ablegen */
  _source(el, make) {
    let dragged = false;
    el.addEventListener("click", () => { if (dragged) { dragged = false; return; } if (!this.preview) this.add(make()); });
    el.addEventListener("pointerdown", (e) => {
      if (e.button || this.preview) return;
      dragged = false; let ghost, w; const s = [e.clientX, e.clientY];
      if (e.pointerType === "mouse") e.preventDefault();
      const over = (m) => { const r = this.canvas.getBoundingClientRect(); return m.clientX > r.left && m.clientX < r.right && m.clientY > r.top && m.clientY < r.bottom; };
      this._track(e, (m) => {
        if (!ghost) {
          if (Math.hypot(m.clientX - s[0], m.clientY - s[1]) < 6) return;
          dragged = true; w = this._complete(make()); ghost = h("div.ghost", { textContent: WIDGETS[w.type].name }); this.dlg.append(ghost); this.dlg.classList.add("busy");
        }
        ghost.style.cssText = `width:${w.w * this.zoom}px;height:${w.h * this.zoom}px;left:${m.clientX - (w.w * this.zoom) / 2}px;top:${m.clientY - (w.h * this.zoom) / 2}px`;
        ghost.classList.toggle("ok", over(m));
      }, (m) => {
        if (!ghost) return;
        ghost.remove(); setTimeout(() => { dragged = false; });
        if (m.type === "pointerup" && over(m)) { const [x, y] = this.point(m); this.add(w, x - w.w / 2, y - w.h / 2); }
      });
    });
  }

  // ---------- Bearbeiten ----------
  _complete(w) { return makeWidget(w.type, w); }
  add(part, x, y) {
    const w = this._complete(part), c = this.cfg;
    if (x === undefined) { // freie Stelle suchen, sonst Mitte
      x = Math.max(0, (c.width - w.w) / 2); y = Math.max(0, (c.height - w.h) / 2);
      const st = 10; let hit = false;
      for (let yy = st; !hit && yy + w.h <= c.height; yy += st) for (let xx = st; xx + w.w <= c.width; xx += st)
        if (!c.widgets.some((o) => o.x < xx + w.w && o.x + o.w > xx && o.y < yy + w.h && o.y + o.h > yy)) { x = xx; y = yy; hit = true; break; }
    }
    const n = { id: uid(), ...w, x: this._snapVal(clamp(x, -w.w / 2, c.width - w.w / 2)), y: this._snapVal(clamp(y, -w.h / 2, c.height - w.h / 2)) };
    c.widgets.push(n); this.sel = new Set([n.id]); this.left.classList.remove("open"); this.commit(true); this.dlg.focus({ preventScroll: true });
  }
  del() { const n = this.selected.length; if (!n) return; this.cfg.widgets = this.cfg.widgets.filter((w) => !this.sel.has(w.id)); this.sel.clear(); this.commit(true); this.say(n === 1 ? "Element gelöscht. Rückgängig mit Strg+Z oder dem Pfeil oben." : n + " Elemente gelöscht"); }
  _insert(list, d) { const c = clone(list).map((w) => ({ ...w, id: uid(), x: w.x + d, y: w.y + d })); this.cfg.widgets.push(...c); this.sel = new Set(c.map((w) => w.id)); this.commit(true); }
  duplicate() { if (this.sel.size) this._insert(this.selected, 10); }
  align(m) {
    const ws = this.selected.filter((w) => !w.locked); if (!ws.length) return;
    const b = this.selected.length > 1 ? this._bounds(this.selected) : { x: 0, y: 0, w: this.cfg.width, h: this.cfg.height };
    for (const w of ws) {
      if (m === "l") w.x = b.x; if (m === "r") w.x = b.x + b.w - w.w; if (m === "c") w.x = Math.round(b.x + (b.w - w.w) / 2);
      if (m === "t") w.y = b.y; if (m === "b") w.y = b.y + b.h - w.h; if (m === "m") w.y = Math.round(b.y + (b.h - w.h) / 2);
    }
    this.commit(true);
  }
  distribute(p, s) {
    const ws = [...this.selected].sort((a, b) => a[p] + a[s] / 2 - b[p] - b[s] / 2); if (ws.length < 3) return;
    const first = ws[0], last = ws.at(-1), gap = (last[p] + last[s] - first[p] - ws.reduce((n, w) => n + w[s], 0)) / (ws.length - 1);
    let at = first[p]; for (const w of ws) { if (!w.locked) w[p] = Math.round(at); at += w[s] + gap; }
    this.commit(true);
  }
  order(where) {
    const s = this.selected, r = this.cfg.widgets.filter((w) => !this.sel.has(w.id));
    this.cfg.widgets = where === "front" ? [...r, ...s] : [...s, ...r]; this.commit();
  }

  _key(e) {
    if (this._modal) return;
    const t = e.composedPath()[0], typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !["checkbox", "range"].includes(t.type), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === "Escape") { e.preventDefault(); if (this.preview) this.togglePreview(); else if (typing) this.dlg.focus(); else this.select([]); return; }
    if (this.preview || typing) return;
    const go = (f) => { e.preventDefault(); f(); };
    if (mod && k === "z") return go(() => this.undo(e.shiftKey ? 1 : -1));
    if (mod && k === "y") return go(() => this.undo(1));
    if (mod && k === "a") return go(() => this.select(this.cfg.widgets.filter((w) => !w.locked).map((w) => w.id)));
    if (mod && k === "d") return go(() => this.duplicate());
    if (mod && (k === "c" || k === "x") && this.sel.size) return go(() => { clipboard = clone(this.selected); this._pn = 0; this.say(clipboard.length + " kopiert"); if (k === "x") this.del(); });
    if (mod && k === "v" && clipboard.length) return go(() => this._insert(clipboard, 10 * (this._pn = (this._pn || 0) + 1)));
    if (mod) return;
    if (k === "delete" || k === "backspace") return go(() => this.del());
    const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    if (d && this.sel.size && t.type !== "range") return go(() => { const n = e.shiftKey ? 10 : 1; for (const w of this.selected) if (!w.locked) { w.x += d[0] * n; w.y += d[1] * n; } this.commit(true); });
  }

  // ---------- Linke Leiste ----------
  _drawLeft() {
    const tabs = [["widgets", "Elemente"], ["entities", "Entitäten"], ["layers", "Ebenen"]];
    this.body = h("div.lbody");
    this.left.replaceChildren(h("nav", { role: "tablist" }, tabs.map(([k, t]) => h("button" + (this.tab === k ? ".act" : ""), { type: "button", role: "tab", "aria-selected": String(this.tab === k), textContent: t, onclick: () => { this.tab = k; this._drawLeft(); } }))), this.body);
    if (this.tab === "layers") return this._drawLayers();
    if (this.tab === "entities") {
      const list = h("div.ents"), draw = () => list.replaceChildren(...searchEntities(this.hass, this.query, 150).map((id) => {
        const s = this.hass.states[id], w = widgetForEntity(this.hass, id), el = h("button.ent", { type: "button", title: id }, icon(s.attributes.icon || WIDGETS[w.type].icon), h("span", {}, h("b", { textContent: entityName(this.hass, id) }), h("small", { textContent: id })));
        this._source(el, () => widgetForEntity(this.hass, id)); return el;
      }));
      this.body.append(h("input.search", { type: "search", placeholder: "Entität suchen …", value: this.query, oninput: (e) => { this.query = e.target.value; draw(); } }), h("p.tip", { textContent: "Auf die Karte ziehen. Das passende Element entsteht von selbst." }), list);
      return draw();
    }
    this.body.append(h("p.tip", { textContent: "Auf die Karte ziehen oder antippen." }), h("div.pal", {}, Object.entries(WIDGETS).map(([type, d]) => {
      const el = h("button.tile", { type: "button" }, icon(d.icon), h("span", { textContent: d.name })); this._source(el, () => ({ type })); return el;
    })));
  }
  _drawLayers() {
    const name = (w) => w.name || w.label || (w.entity && entityName(this.hass, w.entity)) || (w.type === "text" && w.text) || WIDGETS[w.type]?.name || w.type;
    const rows = [...this.cfg.widgets].reverse().map((w) => {
      const row = h("div.layer" + (this.sel.has(w.id) ? ".act" : ""), { "data-id": w.id },
        h("button.nm", { type: "button", onclick: (e) => { if (this._ldrag) return; if (e.shiftKey || e.ctrlKey || e.metaKey) { this.sel.has(w.id) ? this.sel.delete(w.id) : this.sel.add(w.id); this.refresh(true); } else this.select([w.id]); } }, icon(WIDGETS[w.type]?.icon || "mdi:help"), h("span", { textContent: name(w) })),
        h("button.ib", { type: "button", title: w.locked ? "Entsperren" : "Sperren", onclick: () => { if (w.locked) delete w.locked; else w.locked = true; this.commit(true); } }, icon(w.locked ? "mdi:lock" : "mdi:lock-open-variant-outline")),
        h("button.ib.danger", { type: "button", title: "Löschen", onclick: () => { this.sel = new Set([w.id]); this.del(); } }, icon("mdi:delete-outline")),
        h("i.grip", { title: "Reihenfolge ziehen" }, icon("mdi:drag")));
      row.querySelector(".grip").addEventListener("pointerdown", (e) => {
        e.preventDefault(); const list = row.parentNode; row.classList.add("drag"); this.dlg.classList.add("busy");
        this._track(e, (m) => {
          const next = [...list.children].find((c) => c !== row && m.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
          list.insertBefore(row, next || null);
        }, () => { const ids = [...list.children].map((c) => c.dataset.id).reverse(); this.cfg.widgets.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); this.commit(); });
      });
      return row;
    });
    this.body.replaceChildren(h("p.tip", { textContent: rows.length ? "Oben in der Liste liegt vorne. Am Griff ziehen zum Umsortieren." : "Noch keine Elemente auf der Karte." }), h("div.layers", {}, rows));
  }

  // ---------- Eigenschaften ----------
  _sect(title, kids, open = true) {
    this._open ??= {}; const d = h("details", { ontoggle: () => { this._open[title] = d.open; } }, h("summary", { textContent: title }), h("div.fs", {}, kids)); d.open = this._open[title] ?? open; return d;
  }
  /** Feld, das an obj[key] schreibt (auf alle Ziele) */
  _f(def, targets, sub, after) {
    const key = def[0], src = sub ? targets[0][sub] : targets[0];
    return field(def, src?.[key], (v, done) => {
      for (const t of targets) {
        const o = sub ? (t[sub] ??= {}) : t;
        if (v === undefined) delete o[key]; else o[key] = clone(v);
        if (sub && !Object.keys(o).length) delete t[sub];
      }
      if (done) this.commit(!!after); else { this.surface.setConfig(this.cfg); this._layout(); this._overlay(); }
    }, { hass: this.hass, entity: targets[0].entity });
  }
  _props() {
    const ws = this.selected, top = this.right.scrollTop; let out;
    if (!ws.length) out = this._pageProps();
    else if (ws.length > 1) out = [h("h2", { textContent: ws.length + " Elemente ausgewählt" }), this._quick(ws.length), h("p.tip", { textContent: "Änderungen gelten für alle ausgewählten Elemente." }), this._styleProps(ws)];
    else out = this._widgetProps(ws[0]);
    this.right.replaceChildren(...out); this.right.scrollTop = this._last === ws[0]?.id ? top : 0; this._last = ws[0]?.id;
  }
  _quick(n) {
    return h("div.quick", {}, h("button.btn2", { type: "button", onclick: () => this.duplicate() }, icon("mdi:content-copy"), h("span", { textContent: "Duplizieren" })),
      h("button.btn2.danger", { type: "button", onclick: () => this.del() }, icon("mdi:delete-outline"), h("span", { textContent: n > 1 ? `${n} löschen` : "Löschen" })));
  }
  _pageProps() {
    const c = [this.cfg];
    return [h("h2", { textContent: "Karte" }), h("p.tip", { textContent: "Element antippen, um es zu bearbeiten." }),
      this._sect("Größe", [this._f(["width", "Breite", "number", { min: 20, max: 5000, req: true }], c), this._f(["height", "Höhe", "number", { min: 20, max: 5000, req: true }], c),
        this._f(["scaling", "Im Dashboard", "select", { options: [["fit", "An Breite anpassen"], ["shrink", "Nur verkleinern"], ["fixed", "Feste Größe"]] }], c)]),
      this._sect("Hintergrund", [this._f(["background", "Farbe", "color"], c), this._f(["background_image", "Bild (z. B. Grundriss)", "image"], c), this._f(["frame", "Kartenrahmen zeigen", "bool", { def: true }], c)]),
      this._sect("Raster", [field(["step", "Rasterweite", "number", { min: 2, max: 200, req: true }], this.prefs.step, (v) => { if (v) { this.prefs.step = v; this._savePrefs(); this._layout(); } })])];
  }
  _styleProps(ws) {
    const s = (d) => this._f(d, ws, "style");
    return this._sect("Aussehen", [s(["color", "Textfarbe", "color"]), s(["background", "Hintergrund", "color"]), WIDGETS[ws[0].type]?.accent ? s(["accent", "Akzentfarbe", "color"]) : null,
      s(["font_size", "Schriftgröße", "number", { min: 4, ph: "16" }]), s(["font_weight", "Schriftstärke", "select", { options: [["", "Normal"], ["300", "Dünn"], ["500", "Halbfett"], ["700", "Fett"]] }]),
      s(["align", "Ausrichtung", "select", { options: [["", "Links"], ["center", "Mitte"], ["right", "Rechts"]] }]), s(["font_family", "Schriftart", "text", { ph: "Standard" }]),
      s(["radius", "Eckenradius", "number", { min: 0, ph: "0" }]), s(["padding", "Innenabstand", "number", { min: 0, ph: "0" }]), s(["border_width", "Rahmenstärke", "number", { min: 0, ph: "0" }]), s(["border_color", "Rahmenfarbe", "color"]),
      s(["opacity", "Deckkraft", "range", { min: 0, max: 1, step: 0.05, def: 1 }]), s(["shadow", "Schatten", "bool"])], ws.length > 1);
  }
  _condition(w, key, withEntity) {
    const set = (k) => (v) => { const o = (w[key] ??= {}); if (v === undefined) delete o[k]; else o[k] = v; if (withEntity ? !o.entity : !o.op) delete w[key]; else if (withEntity) { o.op ??= "=="; o.value ??= "on"; } this.commit(k !== "value"); };
    const o = w[key] || {}, x = { hass: this.hass };
    return [withEntity ? field(["entity", "Nur zeigen, wenn", "entity"], o.entity, set("entity"), x) : null,
      !withEntity || o.entity ? field(["op", withEntity ? "Bedingung" : "Aktiv, wenn Zustand", "select", { options: [...(withEntity ? [] : [["", "automatisch (an, offen …)"]]), ...OPS] }], o.op, set("op"), x) : null,
      (withEntity ? o.entity : o.op) ? field(["value", "Wert", "text", { ph: "z. B. on oder 25" }], o.value, set("value"), x) : null];
  }
  _action(w, key, label, def) {
    const a = w[key]?.action || "", auto = { toggle: "Umschalten", "more-info": "Details zeigen", none: "Nichts" }[def];
    const save = (o, props) => { if (o) w[key] = o; else delete w[key]; this.commit(props); }, cur = w[key] || {}, x = { hass: this.hass };
    const opt = [["", `Standard (${auto})`], ["toggle", "Umschalten"], ["more-info", "Details zeigen"], ["navigate", "Zu Ansicht wechseln"], ["url", "Adresse öffnen"], ["perform-action", "Aktion ausführen"], ["none", "Nichts"]];
    const f = [field([key, label, "select", { options: opt }], a, (v) => save(v ? { action: v } : null, true), x)];
    const part = (d, k) => f.push(field(d, cur[k], (v) => { const o = { ...w[key] }; if (v === undefined) delete o[k]; else o[k] = v; save(o); }, x));
    if (a === "navigate") part(["p", "Pfad", "text", { ph: "/lovelace/wohnzimmer" }], "navigation_path");
    if (a === "url") part(["u", "Adresse", "text", { ph: "https://…" }], "url_path");
    if (a === "perform-action") {
      part(["s", "Aktion", "text", { ph: "light.turn_on" }], "perform_action");
      f.push(field(["t", "Ziel-Entität", "entity"], cur.target?.entity_id, (v) => { const o = { ...w[key] }; if (v) o.target = { entity_id: v }; else delete o.target; save(o); }, x));
      part(["d", "Daten (YAML)", "yaml", { rows: 4, hint: "z. B. brightness_pct: 50" }], "data");
    }
    if (["toggle", "perform-action"].includes(a)) f.push(field(["c", "Vorher nachfragen", "bool"], !!cur.confirmation, (v) => { const o = { ...w[key] }; if (v) o.confirmation = true; else delete o.confirmation; save(o); }));
    return f;
  }
  _thresholds(w) {
    const rows = (w.thresholds || []).map((t, i) => h("div.row", {}, h("span", { textContent: "ab" }), h("input", { type: "number", step: "any", value: t.value, "aria-label": "Ab Wert", onchange: (e) => { t.value = num(e.target.value); this.commit(); } }),
      colorField(t.color, (v, done) => { t.color = v; done ? this.commit() : this.surface.setConfig(this.cfg); }, "Farbe"), h("button.ib", { type: "button", title: "Stufe entfernen", onclick: () => { w.thresholds.splice(i, 1); if (!w.thresholds.length) delete w.thresholds; this.commit(true); } }, icon("mdi:close"))));
    return h("div.f.wide", {}, h("span", { textContent: "Farbstufen nach Wert" }), ...rows, h("button.btn2", { type: "button", onclick: () => { const l = (w.thresholds ??= []); l.push({ value: l.length ? num(l.at(-1).value) + 10 : 0, color: ["#4caf50", "#ff9800", "#f44336"][Math.min(2, l.length)] }); this.commit(true); } }, icon("mdi:plus"), h("span", { textContent: "Stufe" })));
  }
  _widgetProps(w) {
    const d = WIDGETS[w.type] || { name: w.type, fields: [] }, one = [w], n = (k, l, o) => this._f([k, l, "number", { req: true, ...o }], one);
    return [h("h2", {}, icon(d.icon || "mdi:help"), h("span", { textContent: d.name })), this._quick(1),
      this._sect("Inhalt", [d.entity ? this._f(["entity", "Entität", "entity"], one, null, true) : null, ...d.fields.map((f) => this._f(f, one))]),
      this._sect("Position", [n("x", "Links"), n("y", "Oben"), n("w", "Breite", { min: 1 }), n("h", "Höhe", { min: 1 }), this._f(["rotation", "Drehung °", "number", { min: -360, max: 360, ph: "0" }], one), this._f(["locked", "Gesperrt", "bool"], one, null, true)]),
      this._styleProps(one),
      d.own ? null : this._sect("Bedienung", [...this._action(w, "tap_action", "Antippen", defaultTap(w)), ...this._action(w, "hold_action", "Gedrückt halten", w.entity ? "more-info" : "none")]),
      this._sect("Zustand & Sichtbarkeit", [
        ...(d.entity ? [...this._condition(w, "active"), this._f(["color", "Textfarbe aktiv", "color"], one, "active_style"), this._f(["background", "Hintergrund aktiv", "color"], one, "active_style"), d.accent ? this._f(["accent", "Akzentfarbe aktiv", "color"], one, "active_style") : null] : []),
        d.entity && d.accent ? this._thresholds(w) : null, ...this._condition(w, "visible", true), this._f(["name", "Name in Ebenen", "text"], one)], false),
    ].filter(Boolean);
  }

  // ---------- Dialoge, Vorschau, Abschluss ----------
  _ask(title, body, buttons) {
    return new Promise((res) => {
      this._modal = true;
      const done = (v) => { this._modal = false; m.close(); m.remove(); this.dlg.focus(); res(v); };
      const m = h("dialog.ask", { "aria-label": title }, h("h2", { textContent: title }), body, h("div.acts", {}, buttons.map(([t, v, pri]) => h("button.btn2" + (pri ? ".pri" : ""), { type: "button", textContent: t, onclick: () => { const r = typeof v === "function" ? v() : v; if (r !== undefined) done(r); } }))));
      m.addEventListener("cancel", (e) => { e.preventDefault(); e.stopPropagation(); done(null); });
      this.dlg.append(m); m.showModal();
    });
  }
  help() {
    const rows = [["Umschalt + Klick", "Mehrere auswählen"], ["Rahmen aufziehen", "Mehrere auswählen"], ["Pfeiltasten", "1 Pixel verschieben, mit Umschalt 10"], ["Strg beim Ziehen", "Ohne Einrasten"], ["Alt beim Ziehen", "Kopie ziehen"], ["Umschalt beim Vergrößern", "Seitenverhältnis halten"],
      ["Strg + C / X / V / D", "Kopieren, Ausschneiden, Einfügen, Duplizieren"], ["Strg + Z / Y", "Rückgängig, Wiederholen"], ["Entf", "Löschen"], ["Strg + Mausrad", "Zoomen"], ["Mittlere Maustaste", "Ansicht verschieben"], ["Esc", "Auswahl aufheben"]];
    this._ask("Tastenkürzel", h("dl", {}, rows.flatMap(([a, b]) => [h("dt", { textContent: a }), h("dd", { textContent: b })])), [["Schließen", null, true]]);
  }
  async importExport() {
    const ta = h("textarea.code", { rows: 16, spellcheck: "false", "aria-label": "Karten-YAML", value: yaml.dump(this._result(), { lineWidth: -1 }) }), err = h("small.err");
    const v = await this._ask("Import / Export", h("div", {}, h("p.tip", { textContent: "YAML der Karte kopieren, oder eine andere Karte einfügen und laden." }), ta, err), [["Schließen", null], ["Kopieren", () => { ta.select(); if (navigator.clipboard?.writeText) navigator.clipboard.writeText(ta.value).then(() => { err.textContent = "Kopiert."; }, () => document.execCommand("copy")); else document.execCommand("copy"); }],
      ["YAML laden", () => { try { const c = yaml.load(ta.value); if (!c || !Array.isArray(c.widgets)) throw new Error("Es fehlt die Liste „widgets“."); return c; } catch (e) { err.textContent = e.reason || e.message; } }, true]]);
    if (!v) return;
    this.cfg = normalize({ ...v, type: this.cfg.type }); const ids = new Set();
    for (const w of this.cfg.widgets) { if (!w.id || ids.has(w.id)) w.id = uid(); ids.add(w.id); }
    this.sel.clear(); this.commit(true); this.fit();
  }
  togglePreview() {
    const btn = this.dlg.querySelector('[data-b="preview"]');
    if (this.preview) { this.preview.remove(); this.preview = null; }
    else {
      this.preview = document.createElement(CARD_TYPE); this.preview.className = "preview"; this.preview.setConfig({ ...this.cfg, scaling: "fit" });
      this.preview.style.width = this.cfg.width * this.zoom + "px"; this.preview.hass = this.hass;
      // Die Dialoge von HA lägen unter dem Editor: Details nur ansagen, alles andere wirklich ausführen
      this.preview.addEventListener("hass-action", (e) => this._testAction(e));
      this.pad.append(this.preview);
    }
    this.dlg.classList.toggle("testing", !!this.preview);
    btn.replaceChildren(icon(this.preview ? "mdi:pencil" : "mdi:play"), h("span", { textContent: this.preview ? "Bearbeiten" : "Testen" }));
    this.refresh();
  }
  async _testAction(e) {
    e.stopPropagation();
    const c = e.detail.config, a = c[e.detail.action + "_action"];
    if (a.confirmation && !(await this._ask("Aktion wirklich ausführen?", h("p"), [["Nein", false], ["Ja", true, true]]))) return;
    try {
      if (a.action === "toggle" && c.entity) {
        const d = c.entity.split(".")[0], s = this.hass.states[c.entity]?.state;
        const [dom, srv] = d === "lock" ? ["lock", s === "locked" ? "unlock" : "lock"] : d === "cover" ? ["cover", "toggle"] : ["button", "input_button"].includes(d) ? [d, "press"] : d === "scene" ? ["scene", "turn_on"] : ["homeassistant", "toggle"];
        await this.hass.callService(dom, srv, { entity_id: c.entity });
      } else if (a.action === "perform-action" && a.perform_action?.includes(".")) await this.hass.callService(...a.perform_action.split("."), a.data, a.target);
      else this.say({ "more-info": "Öffnet im Dashboard die Details zu " + entityName(this.hass, c.entity), navigate: "Wechselt im Dashboard zu " + (a.navigation_path || "…"), url: "Öffnet im Dashboard " + (a.url_path || "…") }[a.action] || "Keine Aktion eingestellt");
    } catch (x) { this.say("Fehler: " + (x.message || x)); }
  }
  _result() { return clone(this.cfg); }
  apply() { const r = this._result(); this.close(); this.onApply(r); }
  async cancel() {
    if (JSON.stringify(this.cfg) !== this.history[0] || this.pos) {
      if (!(await this._ask("Änderungen verwerfen?", h("p", { textContent: "Alles seit dem Öffnen des Editors geht verloren." }), [["Weiter bearbeiten", null], ["Verwerfen", true, true]]))) return;
    }
    this.close();
  }
  close() { this._ro.disconnect(); this.preview?.remove(); this.surface.destroy(); this.dlg.close(); this.remove(); }
}

/** Kleines Formular im „Karte bearbeiten“-Dialog von Home Assistant */
export class KartenstudioCardEditor extends HTMLElement {
  setConfig(c) { this._config = c; this._draw(); }
  set hass(v) { this._hass = v; if (this._designer?.isConnected) this._designer.hass = v; }
  _draw() {
    const c = this._config, n = c.widgets?.length || 0;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" }).append(h("style", { textContent: `:host{display:block}button{font:inherit;font-weight:500;font-size:16px;width:100%;min-height:56px;border:0;border-radius:14px;cursor:pointer;display:flex;gap:10px;align-items:center;justify-content:center;background:var(--primary-color,#03a9f4);color:var(--text-primary-color,#fff)}button:focus-visible{outline:3px solid var(--accent-color,#ff9800);outline-offset:2px}p{color:var(--secondary-text-color);margin:12px 2px;line-height:1.5}` }),
        h("button", { type: "button", onclick: () => this._open() }, icon("mdi:vector-square-edit"), "Editor öffnen"), (this._info = h("p")));
    }
    this._info.textContent = `${n} ${n === 1 ? "Element" : "Elemente"}, ${c.width || 480} × ${c.height || 320} Pixel. Nach „Übernehmen“ im Editor hier noch auf „Speichern“ klicken.`;
  }
  _open() {
    if (this._designer?.isConnected) return;
    this._designer = document.createElement("kartenstudio-overlay");
    this._designer.open(this._config, this._hass, (config) => { this._config = config; this._draw(); fire(this, "config-changed", { config }); });
  }
}
