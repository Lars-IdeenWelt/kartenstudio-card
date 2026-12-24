import { h, num, fire } from "./util.js";
import { WIDGETS, widgetEntities, isActive, isVisible, thresholdColor, defaultTap } from "./widgets.js";

export const SURFACE_CSS = `
.stage{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;background-size:cover;background-position:center;
 font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,Roboto,system-ui,sans-serif));color:var(--primary-text-color);-webkit-font-smoothing:antialiased}
.w{position:absolute;box-sizing:border-box;overflow:hidden;border:0 solid transparent;user-select:none;-webkit-user-select:none;line-height:1.25}
.w.tap{cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}.w.tap:active{filter:brightness(.92)}
.w:focus-visible,.w :focus-visible{outline:2px solid var(--primary-color);outline-offset:-2px}
.w.own{user-select:auto;-webkit-user-select:auto}.edit .w>*{pointer-events:none!important}.edit .w{cursor:move;touch-action:none}
.edit .w.locked{pointer-events:none}.edit .w.unmet{opacity:.35!important}
.w *{box-sizing:border-box}
.txt{width:100%;height:100%;display:flow-root;white-space:pre-wrap;overflow-wrap:break-word}
.val,.btxt{min-width:0}.val{height:100%;display:flex;flex-direction:column;justify-content:center}
.lbl{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.val .lbl,.gauge .lbl{font-size:max(11px,.48em);opacity:.7}
.num{white-space:nowrap;color:var(--tcolor,inherit)}.unit{font-size:.6em;opacity:.75}
.btn{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;padding:6px}
.btn.row{flex-direction:row;justify-content:flex-start;text-align:left;gap:12px;padding:6px 14px}.btn .btxt{max-width:100%}.btn .sub{font-size:.85em;opacity:.7}
.btn ha-icon,.ico ha-icon{color:var(--accent);flex:none}.ico{width:100%;height:100%;display:grid;place-items:center;line-height:0}
.sw{all:unset;box-sizing:border-box;cursor:pointer;display:block;width:100%;height:100%;border-radius:var(--k);background:var(--accent);position:relative;transition:background .2s}
.sw i{position:absolute;top:8%;left:calc(var(--k)*.08);height:84%;aspect-ratio:1;border-radius:50%;background:#fff;box-shadow:0 1px 3px #0005;transition:left .2s}
.sw.on i{left:calc(100% - var(--k)*.92)}
.sl{position:relative;width:100%;height:100%;overflow:hidden;border-radius:inherit;cursor:pointer;touch-action:pan-y;background:color-mix(in srgb,var(--accent) 20%,transparent)}
.sl.v{touch-action:none}.sl.ro{cursor:inherit}.fill{position:absolute;left:0;bottom:0;width:100%;height:100%;background:var(--accent)}
.sval{position:absolute;inset:0;display:grid;place-items:center;font-weight:500;font-variant-numeric:tabular-nums;pointer-events:none;white-space:nowrap}
.gauge{position:relative;width:100%;height:100%;display:grid;place-items:center}.gauge svg{width:100%;height:100%;min-height:0;grid-area:1/1}
.gauge path{fill:none;stroke-linecap:round}.gbg{stroke:color-mix(in srgb,var(--accent) 20%,transparent)}.gfg{stroke:var(--accent);transition:stroke-dasharray .4s}
.gin{grid-area:1/1;text-align:center;max-width:70%;padding-top:4%}.gval{white-space:nowrap}
.chart{position:relative;width:100%;height:100%}.chart svg{display:block;width:100%;height:100%}.cline{fill:none;stroke:var(--accent);stroke-linejoin:round}
.cfill{fill:var(--accent);opacity:.18}.chart span{position:absolute;left:4px;font-size:11px;opacity:.75}.hi{top:2px}.lo{bottom:2px}
.w>img{width:100%;height:100%;display:block}.w>iframe{width:100%;height:100%;border:0;display:block}
.empty{width:100%;height:100%;display:grid;place-items:center;text-align:center;font-size:13px;opacity:.6;padding:4px}
.hacard,.html{width:100%;height:100%;overflow:auto}.hacard>*{display:block;height:100%}
@media(prefers-reduced-motion:reduce){.w *{transition:none!important}}
`;

const px = (v) => num(v) + "px";
const FONT_WEIGHTS = { normal: 400, bold: 700 };

/** Zeichnet die Widgets. Wird von der Karte und vom Editor gemeinsam benutzt. */
export class Surface {
  constructor(host, { editing = false, scale = () => 1 } = {}) {
    this.host = host; this.editing = editing; this.views = new Map();
    this.el = h("div.stage" + (editing ? ".edit" : ""));
    this.ctx = { editing, scale, hass: null };
  }

  set hass(hass) {
    const old = this.ctx.hass;
    this.ctx.hass = hass;
    const all = !old || old.locale !== hass.locale || old.formatEntityState !== hass.formatEntityState;
    for (const v of this.views.values())
      if (all || v.def?.always || v.deps.some((e) => old.states[e] !== hass.states[e])) this._update(v);
  }

  setConfig(c) {
    const s = this.el.style;
    s.width = px(c.width); s.height = px(c.height);
    s.backgroundColor = c.background || "";
    s.backgroundImage = c.background_image ? `url("${String(c.background_image).replace(/["\\\n]/g, encodeURIComponent)}")` : "";
    const seen = new Set();
    let prev = null;
    (c.widgets || []).forEach((w, i) => {
      const id = w.id || "i" + i, json = JSON.stringify(w);
      seen.add(id);
      let v = this.views.get(id);
      if (!v || v.json !== json) {
        const keep = v && this._sameContent(v.w, w);
        if (keep) { v.w = w; v.json = json; this._box(v); this._update(v); }
        else { const n = this._build(w, json); if (v) { this._drop(v, n.el); } v = n; this.views.set(id, v); }
      }
      v.el.dataset.id = id;
      // Reihenfolge = Ebene; nur umhängen, wenn nötig (sonst laden iframes neu)
      const next = prev ? prev.nextSibling : this.el.firstChild;
      if (next !== v.el) this.el.insertBefore(v.el, next);
      prev = v.el;
    });
    for (const [id, v] of this.views) if (!seen.has(id)) { this._drop(v); this.views.delete(id); }
  }

  // Reines Verschieben/Drehen braucht keinen Neuaufbau des Inhalts
  _sameContent(a, b) {
    const strip = ({ x, y, rotation, name, locked, ...r }) => JSON.stringify(r);
    return strip(a) === strip(b) && (this.editing || a.rotation === b.rotation);
  }

  _drop(v, replacement) {
    v.inst?.destroy?.();
    replacement ? v.el.replaceWith(replacement) : v.el.remove();
  }

  _build(w, json) {
    const def = WIDGETS[w.type], el = h("div.w");
    const v = { w, json, def, el, deps: widgetEntities(w) };
    if (!def) el.append(h("div.empty", { textContent: "Unbekanntes Widget: " + w.type }));
    else {
      if (def.own) el.classList.add("own");
      this._box(v);
      try { v.inst = def.create(el, w, this.ctx); } catch (e) { console.error("kartenstudio-card", e); el.replaceChildren(h("div.empty", { textContent: "Fehler im Widget" })); }
      if (!this.editing) this._actions(v);
    }
    this._box(v); this._update(v);
    return v;
  }

  _box({ el, w }) {
    const s = el.style, st = w.style || {};
    s.left = px(w.x); s.top = px(w.y); s.width = px(w.w); s.height = px(w.h);
    s.transform = num(w.rotation) ? `rotate(${num(w.rotation)}deg)` : "";
    s.opacity = st.opacity ?? "";
    if (w.shape !== "ellipse") s.borderRadius = st.radius ? px(st.radius) : "";
    s.borderWidth = px(st.border_width); s.borderColor = st.border_color || "var(--divider-color)";
    s.padding = px(st.padding); s.fontSize = px(num(st.font_size, 16));
    s.fontWeight = FONT_WEIGHTS[st.font_weight] || st.font_weight || ""; s.textAlign = st.align || "";
    s.fontFamily = st.font_family || ""; s.boxShadow = st.shadow ? "0 2px 10px rgba(0,0,0,.28)" : "";
    s.overflow = w.type === "gauge" ? "visible" : "";
    el.classList.toggle("locked", !!w.locked);
  }

  _update(v) {
    const hass = this.ctx.hass, { w, el, def } = v;
    if (!hass || !def) return;
    const act = isActive(hass, w), st = w.style || {}, on = (act && w.active_style) || {}, th = thresholdColor(hass, w);
    const [a0, a1] = def.accent || ["var(--primary-color)"];
    el.style.color = on.color || st.color || "";
    el.style.background = on.background || st.background || "";
    el.style.setProperty("--accent", th || on.accent || (act && a1 ? a1 : st.accent || a0));
    th ? el.style.setProperty("--tcolor", th) : el.style.removeProperty("--tcolor");
    const vis = isVisible(hass, w);
    if (this.editing) el.classList.toggle("unmet", !vis); else el.style.display = vis ? "" : "none";
    try { v.inst?.update?.(hass, act); } catch (e) { console.error("kartenstudio-card", w.type, e); }
  }

  _actions(v) {
    const { el, w, def } = v;
    if (def.own) return;
    const tap = w.tap_action || { action: defaultTap(w) }, hold = w.hold_action || { action: w.entity ? "more-info" : "none" };
    const hasTap = tap.action && tap.action !== "none", hasHold = hold.action && hold.action !== "none";
    if (!hasTap && !hasHold) return;
    const run = (kind) => fire(this.host, "hass-action", { config: { entity: w.entity, tap_action: tap, hold_action: hold }, action: kind });
    let timer, held = false, start = null;
    const stop = () => { clearTimeout(timer); };
    el.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      held = false; start = [e.clientX, e.clientY]; stop();
      if (hasHold) timer = setTimeout(() => { held = true; run("hold"); }, 500);
    });
    el.addEventListener("pointermove", (e) => { if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) stop(); });
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(t, stop);
    el.addEventListener("contextmenu", (e) => { if (hasHold) e.preventDefault(); });
    el.addEventListener("click", () => { if (held) { held = false; return; } if (hasTap) run("tap"); });
    if (hasTap) {
      el.classList.add("tap"); el.tabIndex = 0; el.setAttribute("role", "button");
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); run("tap"); } });
    }
  }

  destroy() { for (const v of this.views.values()) this._drop(v); this.views.clear(); }
}
