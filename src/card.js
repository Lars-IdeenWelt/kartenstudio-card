import { h, num, clone } from "./util.js";
import { Surface, SURFACE_CSS } from "./surface.js";
import { makeWidget, widgetForEntity } from "./widgets.js";

export const CARD_TYPE = "kartenstudio-card";
const CSS = `:host{display:block}ha-card{overflow:hidden;position:relative;display:block}ha-card.bare{background:none;border:none;box-shadow:none;border-radius:0}
.vp{position:relative;overflow:hidden}.vp.scroll{overflow:auto}`;

export const normalize = (c) => {
  const n = clone(c) || {};
  n.width = Math.max(20, num(n.width, 480)); n.height = Math.max(20, num(n.height, 320));
  n.widgets = (Array.isArray(n.widgets) ? n.widgets : []).filter((w) => w && typeof w === "object").map((w) => ({ ...w, x: num(w.x), y: num(w.y), w: Math.max(1, num(w.w, 100)), h: Math.max(1, num(w.h, 50)) }));
  return n;
};

export class KartenstudioCard extends HTMLElement {
  setConfig(config) {
    if (config.widgets && !Array.isArray(config.widgets)) throw new Error("„widgets“ muss eine Liste sein.");
    this._config = normalize(config);
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this._vp = h("div.vp");
      this._card = h("ha-card", {}, this._vp);
      this.shadowRoot.append(h("style", { textContent: CSS + SURFACE_CSS }), this._card);
    }
    if (this.isConnected) this._render();
  }

  set hass(hass) { this._hass = hass; if (this._surface) this._surface.hass = hass; }
  get hass() { return this._hass; }

  connectedCallback() {
    this._ro ??= new ResizeObserver(() => this._fit());
    if (this._config) this._render();
    this._ro.observe(this);
  }
  disconnectedCallback() {
    this._ro?.disconnect();
    this._surface?.destroy(); this._surface?.el.remove(); this._surface = null;
  }

  _render() {
    const c = this._config;
    this._card.className = c.frame === false ? "bare" : "";
    if (!this._surface) {
      this._surface = new Surface(this, { scale: () => this._scale });
      this._vp.append(this._surface.el);
      if (this._hass) this._surface.hass = this._hass;
    }
    this._surface.setConfig(c);
    this._fit();
  }

  _fit() {
    if (!this._surface) return;
    const c = this._config, W = this.clientWidth || c.width, mode = c.scaling || "fit";
    const s = mode === "fixed" ? 1 : mode === "shrink" ? Math.min(1, W / c.width) : W / c.width;
    this._scale = s;
    this._vp.className = "vp" + (mode === "fixed" ? " scroll" : "");
    this._vp.style.height = c.height * s + "px";
    this._surface.el.style.transform = s === 1 ? "" : `scale(${s})`;
    this._surface.el.style.left = mode === "shrink" ? Math.max(0, (W - c.width) / 2) + "px" : "0";
  }

  getCardSize() { return Math.ceil(((this._config?.height || 320) * (this._scale || 1)) / 50); }
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 3 }; }

  static getConfigElement() { return document.createElement(CARD_TYPE + "-editor"); }
  static getStubConfig(hass, entities = []) {
    const at = (w, id, x, y, extra) => ({ id, x, y, ...makeWidget(w.type, w), ...extra });
    const all = [...entities, ...Object.keys(hass?.states || {})];
    const light = all.find((e) => e.startsWith("light.")), temp = all.find((e) => hass?.states?.[e]?.attributes.device_class === "temperature" && e.startsWith("sensor."));
    return { width: 480, height: 260, widgets: [
      at({ type: "clock" }, "uhr", 20, 16, { w: 200, h: 60, style: { font_size: 48, font_weight: 300 } }),
      at({ type: "clock", format: "long" }, "datum", 20, 78, { w: 260, h: 26, style: { font_size: 16 } }),
      light && at(widgetForEntity(hass, light), "licht", 20, 126),
      temp && at({ type: "gauge", entity: temp, min: 0, max: 40 }, "temp", 290, 40, { w: 170, h: 160 }),
    ].filter(Boolean) };
  }
}
