export const clone = (o) => (o === undefined ? o : JSON.parse(JSON.stringify(o)));
export const uid = () => Math.random().toString(36).slice(2, 8);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const num = (v, d = 0) => (v === "" || v === null || v === undefined || !isFinite(+v) ? d : +v);
export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const fire = (node, type, detail = {}) =>
  node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

/** Kleiner DOM-Helfer: h("div.klasse", {onclick, title, style}, kinder...) */
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split(".");
  const el = document.createElement(name || "div");
  if (cls.length) el.className = cls.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else if (["value", "checked", "textContent", "innerHTML", "disabled"].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

export const icon = (name, cls) => h("ha-icon" + (cls ? "." + cls : ""), { icon: name });

const ACTIVE = new Set(["on", "open", "opening", "closing", "home", "playing", "heat", "cool", "heat_cool", "auto", "dry",
  "fan_only", "cleaning", "mowing", "unlocked", "active", "triggered", "above_horizon"]);
export const isOn = (s) => ACTIVE.has(s) || /^armed/.test(s || "");

export const OPS = [["==", "ist gleich"], ["!=", "ist nicht"], [">", "größer als"], [">=", "größer/gleich"],
  ["<", "kleiner als"], ["<=", "kleiner/gleich"], ["contains", "enthält"]];

export function compare(state, op, value) {
  if (state === undefined) return false;
  const a = String(state), b = String(value ?? "");
  const n = a.trim() !== "" && b.trim() !== "" && isFinite(+a) && isFinite(+b);
  switch (op || "==") {
    case "==": return n ? +a === +b : a === b;
    case "!=": return n ? +a !== +b : a !== b;
    case ">": return n && +a > +b;
    case ">=": return n && +a >= +b;
    case "<": return n && +a < +b;
    case "<=": return n && +a <= +b;
    case "contains": return a.includes(b);
  }
  return false;
}

export const rawValue = (hass, id, attr) => {
  const s = hass?.states?.[id];
  if (!s) return undefined;
  return attr ? s.attributes?.[attr] : s.state;
};

export const fmtNumber = (hass, v, decimals) =>
  new Intl.NumberFormat(hass?.locale?.language || "de", {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals ?? 20 }).format(v);

const isNum = (v) => v !== "" && v !== null && typeof v !== "boolean" && isFinite(+v);

/** Zustand lesbar formatiert, ohne Einheit => {text, unit} */
export function formatState(hass, id, attr, decimals) {
  const s = hass?.states?.[id];
  if (!s) return { text: id ? "–" : "", unit: "" };
  const raw = rawValue(hass, id, attr);
  const unit = attr ? "" : s.attributes.unit_of_measurement || "";
  if (raw === undefined || raw === null) return { text: "–", unit: "" };
  if (isNum(raw)) {
    if (decimals !== undefined && decimals !== "") return { text: fmtNumber(hass, +raw, clamp(+decimals, 0, 10)), unit };
    if (!attr && hass.formatEntityState) {
      const f = hass.formatEntityState(s);
      return { text: unit && f.endsWith(unit) ? f.slice(0, -unit.length).trim() : f, unit };
    }
    return { text: fmtNumber(hass, +raw), unit };
  }
  if (!attr && hass.formatEntityState) return { text: hass.formatEntityState(s), unit: "" };
  return { text: Array.isArray(raw) ? raw.join(", ") : typeof raw === "object" ? JSON.stringify(raw) : String(raw), unit: "" };
}

// Bindings wie in ioBroker vis: {sensor.temp}, {sensor.temp:attribut}, {sensor.temp;*2;round(1)}
const BIND = /\{([a-z_]+\.[a-z0-9_]+)(?::(\w+))?((?:;[^{};]+)*)\}/g;

export const bindingEntities = (t) => [...String(t ?? "").matchAll(BIND)].map((m) => m[1]);

export function bind(hass, text, escape = false) {
  return String(text ?? "").replace(BIND, (_, id, attr, ops) => {
    let v = rawValue(hass, id, attr);
    if (v === undefined) return "–";
    if (!ops) {
      const f = formatState(hass, id, attr);
      v = f.text + (f.unit ? " " + f.unit : "");
    }
    for (const op of ops.split(";").map((o) => o.trim()).filter(Boolean)) {
      let m;
      if ((m = op.match(/^([*/+-])\s*(-?[\d.]+)$/)) && isNum(v)) {
        const n = +m[2];
        v = m[1] === "*" ? +v * n : m[1] === "/" ? +v / n : m[1] === "+" ? +v + n : +v - n;
      } else if ((m = op.match(/^round(?:\((\d+)\))?$/))) v = isNum(v) ? fmtNumber(hass, +v, clamp(+(m[1] || 0), 0, 10)) : v;
      else if (op === "raw") v = String(v);
      else if (op === "unit") v = `${v} ${hass.states[id].attributes.unit_of_measurement || ""}`.trim();
      else if (op === "upper") v = String(v).toUpperCase();
      else if (op === "lower") v = String(v).toLowerCase();
      else if (op === "time" || op === "date") {
        const d = new Date(v);
        if (!isNaN(d)) v = op === "time"
          ? d.toLocaleTimeString(hass?.locale?.language, { hour: "2-digit", minute: "2-digit" })
          : d.toLocaleDateString(hass?.locale?.language);
      } else if ((m = op.match(/^map\((.*)\)$/))) {
        const map = Object.fromEntries(m[1].split(",").map((p) => p.split("=").map((s) => s.trim())));
        v = Object.hasOwn(map, v) ? map[v] : v;
      }
    }
    return escape ? esc(v) : v;
  });
}

export const entityName = (hass, id) => hass?.states?.[id]?.attributes?.friendly_name || id || "";

export async function uploadImage(hass, file) {
  const fd = new FormData();
  fd.append("file", file);
  const r = await hass.fetchWithAuth("/api/image/upload", { method: "POST", body: fd });
  if (!r.ok) throw new Error(r.status === 413 ? "Das Bild ist zu groß (max. 10 MB)." : `Hochladen fehlgeschlagen (${r.status}).`);
  return `/api/image/serve/${(await r.json()).id}/original`;
}
