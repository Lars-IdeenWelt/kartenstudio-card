import * as yaml from "js-yaml";
import { h, icon, num, entityName, uploadImage } from "./util.js";
import ICONS from "./icons.txt";

export { yaml };
const iconNames = ICONS.split(",");
// Deutsche Suchwörter -> englische Iconnamen
const DE = { licht: "light", lampe: "lamp", birne: "lightbulb", steckdose: "power-socket", heizung: "radiator", temperatur: "thermometer", fenster: "window", tür: "door",
  rollladen: "window-shutter", rollo: "roller-shade", jalousie: "blinds", garage: "garage", schloss: "lock", kamera: "camera", musik: "music", lautsprecher: "speaker", fernseher: "television",
  wasser: "water", feuchte: "water-percent", regen: "rain", sonne: "sun", mond: "moon", wetter: "weather", wind: "wind", strom: "flash", batterie: "battery", akku: "battery",
  auto: "car", haus: "home", küche: "stove", bad: "shower", bett: "bed", sofa: "sofa", waschmaschine: "washing-machine", trockner: "tumble-dryer", spülmaschine: "dishwasher",
  kühlschrank: "fridge", staubsauger: "vacuum", lüfter: "fan", uhr: "clock", kalender: "calendar", müll: "trash", glocke: "bell", klingel: "doorbell", person: "account", bewegung: "motion",
  pflanze: "flower", garten: "tree", pfeil: "arrow", zurück: "arrow-left", schalter: "switch", treppe: "stairs", feuer: "fire", rauch: "smoke", drucker: "printer", telefon: "phone",
  solar: "solar", pool: "pool", kaffee: "coffee", hund: "dog", katze: "cat", schlüssel: "key", plus: "plus", stern: "star", herz: "heart", briefkasten: "mailbox", post: "email" };

/** Eingabefeld mit Vorschlagsliste */
function combo({ value, placeholder, find, onpick, lead, grid, label }) {
  const list = h("div.pop" + (grid ? ".grid" : ""), { popover: "manual" });
  let items = [], idx = -1;
  const input = h("input", { value: value || "", placeholder, spellcheck: "false", autocomplete: "off", "aria-label": label, role: "combobox", "aria-expanded": "false" });
  const wrap = h("div.combo", {}, lead, input, h("button.clr", { type: "button", title: "Leeren", onclick: () => { input.value = ""; pick(""); } }, icon("mdi:close")), list);
  const close = () => { list.hidePopover?.(); input.setAttribute("aria-expanded", "false"); };
  const pick = (v) => { input.value = v; close(); onpick(v); };
  const open = (q) => {
    items = find(q); idx = -1;
    list.replaceChildren(...(items.length ? items.map((it) => h("button.opt", { type: "button", tabindex: -1, title: it.id,
      onpointerdown: (e) => { if (e.pointerType === "mouse") e.preventDefault(); }, onclick: () => pick(it.id) }, ...it.view())) : [h("div.none", { textContent: "Nichts gefunden" })]));
    const r = input.getBoundingClientRect(), below = innerHeight - r.bottom;
    const width = Math.max(r.width, 250);
    list.style.cssText = `width:${width}px;left:${Math.max(8, Math.min(r.left, innerWidth - width - 8))}px;` + (below > 220 ? `top:${r.bottom + 4}px;bottom:auto;max-height:${Math.min(320, below - 12)}px` : `top:auto;bottom:${innerHeight - r.top + 4}px;max-height:${Math.min(320, r.top - 12)}px`);
    if (!list.matches(":popover-open")) list.showPopover();
    input.setAttribute("aria-expanded", "true");
  };
  input.addEventListener("focus", () => { input.select(); open(""); });
  input.addEventListener("input", () => open(input.value));
  input.addEventListener("blur", () => setTimeout(() => { if (!wrap.contains(wrap.getRootNode().activeElement)) close(); }, 150));
  input.addEventListener("change", () => onpick(input.value.trim()));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (!items.length) return;
      idx = (idx + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      [...list.children].forEach((c, i) => c.classList.toggle("sel", i === idx)); list.children[idx].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); if (items[idx]) pick(items[idx].id); else { onpick(input.value.trim()); close(); } }
    else if (e.key === "Escape" && list.matches(":popover-open")) { e.preventDefault(); e.stopPropagation(); close(); }
  });
  return wrap;
}

export function searchEntities(hass, q, max = 60) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), out = [];
  for (const id of Object.keys(hass?.states || {}).sort()) {
    const t = (id + " " + entityName(hass, id)).toLowerCase();
    if (words.every((x) => t.includes(x))) { out.push(id); if (out.length >= max) break; }
  }
  return out;
}

const searchIcons = (q) => {
  q = q.toLowerCase().trim().replace(/^mdi:/, "");
  const de = q && Object.entries(DE).filter(([k]) => k.startsWith(q) || q.startsWith(k)).map(([, v]) => v);
  const hits = !q ? iconNames.filter((n) => /^(lightbulb|lamp|power|thermometer|water-percent|home|door|window|blinds|garage|lock|sofa|bed|stove|shower|television|speaker|camera|fan|radiator|flash|solar-power|battery|car|weather-sunny|bell|account|calendar|clock-outline|robot-vacuum|washing-machine)$/.test(n))
    : iconNames.filter((n) => n.includes(q.replace(/\s+/g, "-")) || de.some((d) => n.includes(d)));
  return hits.slice(0, 120);
};

const COLORS = ["", "var(--primary-color)", "var(--accent-color)", "var(--primary-text-color)", "var(--secondary-text-color)", "var(--card-background-color)", "var(--secondary-background-color)",
  "transparent", "#ffffff", "#9e9e9e", "#212121", "#f44336", "#e91e63", "#ff9800", "#ffc107", "#4caf50", "#009688", "#03a9f4", "#3f51b5", "#9c27b0"];

export function colorField(value, onpick, label) {
  const sw = h("span.swatch"), txt = h("input", { value: value || "", placeholder: "Standard", spellcheck: "false", "aria-label": label });
  const pick = h("input.native", { type: "color", "aria-label": "Eigene Farbe" });
  const alpha = h("input", { type: "range", min: 0, max: 100, value: 100, "aria-label": "Deckkraft der Farbe" });
  const pop = h("div.pop.colors", { popover: "auto" });
  const show = (v) => {
    sw.style.setProperty("--sw", v || "transparent"); sw.classList.toggle("none", !v);
    const m = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(v || "");
    if (m) { pick.value = "#" + m[1]; alpha.value = m[2] ? Math.round(parseInt(m[2], 16) / 2.55) : 100; }
  };
  const set = (v, done = true) => { txt.value = v; show(v); onpick(v, done); };
  const own = (done) => { const a = +alpha.value; set(pick.value + (a < 100 ? Math.round(a * 2.55).toString(16).padStart(2, "0") : ""), done); };
  for (const el of [pick, alpha]) { el.addEventListener("input", () => own(false)); el.addEventListener("change", () => own(true)); }
  pop.append(h("div.sws", {}, COLORS.map((c) => h("button.swatch" + (c ? "" : ".none"), { type: "button", style: `--sw:${c || "transparent"}`, title: c || "Standard", onclick: () => { set(c); pop.hidePopover(); } }))),
    h("label.f", {}, h("span", { textContent: "Eigene Farbe" }), pick), h("label.f", {}, h("span", { textContent: "Deckkraft" }), alpha));
  txt.addEventListener("change", () => set(txt.value.trim()));
  const btn = h("button.swbtn", { type: "button", title: "Farbe wählen", onclick: () => {
    pop.showPopover();
    const r = btn.getBoundingClientRect(), p = pop.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - p.width - 8)) + "px";
    pop.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - p.height - 8)) + "px";
  } }, sw);
  show(value);
  return h("div.color", {}, btn, txt, pop);
}

/**
 * Baut ein Eingabefeld. set(wert, fertig): fertig=false während des Tippens/Ziehens.
 * Ein leerer Wert wird als undefined gemeldet, damit die Konfiguration schlank bleibt.
 */
export function field([key, label, type, o = {}], value, set, { hass, entity } = {}) {
  let c;
  const out = (v, done = true) => set(v === "" ? undefined : v, done);
  if (type === "bool") {
    c = h("input", { type: "checkbox", checked: value ?? o.def ?? false, onchange: (e) => out(e.target.checked === (o.def ?? false) ? undefined : e.target.checked) });
    return h("label.f.check", {}, h("span", { textContent: label }), c);
  }
  if (type === "text") c = h("input", { value: value ?? "", placeholder: o.ph, oninput: (e) => out(e.target.value, false), onchange: (e) => out(e.target.value) });
  else if (type === "textarea") c = h("textarea", { rows: o.rows || 3, value: value ?? "", spellcheck: "false", oninput: (e) => out(e.target.value, false), onchange: (e) => out(e.target.value) });
  else if (type === "number") {
    const read = (e, d) => { const v = e.target.value.trim().replace(",", "."); if (v === "") return o.req ? undefined : out("", d); if (isFinite(+v)) out(Math.min(o.max ?? 1e9, Math.max(o.min ?? -1e9, +v)), d); };
    c = h("input", { type: "number", step: "any", min: o.min, max: o.max, value: value ?? "", placeholder: o.ph, "data-k": key, inputmode: "decimal", oninput: (e) => read(e, false), onchange: (e) => read(e, true) });
  } else if (type === "range") c = h("input", { type: "range", min: o.min, max: o.max, step: o.step, value: value ?? o.def, oninput: (e) => out(+e.target.value, false), onchange: (e) => out(+e.target.value === o.def ? undefined : +e.target.value) });
  else if (type === "select") {
    c = h("select", { onchange: (e) => out(e.target.value) }, o.options.map(([v, t]) => h("option", { value: v, textContent: t })));
    c.value = value ?? o.options[0][0];
  } else if (type === "color") c = colorField(value, out, label);
  else if (type === "entity") c = combo({ value, label, placeholder: "Entität suchen …", onpick: out, find: (q) => searchEntities(hass, q).map((id) => ({ id, view: () => [h("b", { textContent: entityName(hass, id) }), h("small", { textContent: id })] })) });
  else if (type === "attribute") c = combo({ value, label, placeholder: "Zustand", onpick: out, find: (q) => Object.keys(hass?.states?.[entity]?.attributes || {}).filter((a) => a.includes(q)).map((id) => ({ id, view: () => [h("b", { textContent: id }), h("small", { textContent: String(hass.states[entity].attributes[id]).slice(0, 40) })] })) });
  else if (type === "icon") {
    const lead = icon(value || "mdi:help-circle-outline");
    c = combo({ value, label, lead, grid: true, placeholder: "Icon suchen (Licht, Tür …)", onpick: (v) => { if (v && !v.includes(":")) v = "mdi:" + v; lead.setAttribute("icon", v || "mdi:help-circle-outline"); lead.icon = v; out(v); },
      find: (q) => searchIcons(q).map((n) => ({ id: "mdi:" + n, view: () => [icon("mdi:" + n)] })) });
  } else if (type === "image") {
    const txt = h("input", { value: value ?? "", placeholder: "/local/bild.png", "aria-label": label, onchange: (e) => out(e.target.value.trim()) }), msg = h("small.err");
    const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp", hidden: true, onchange: async () => {
      if (!file.files[0]) return;
      msg.textContent = "Wird hochgeladen …";
      try { txt.value = await uploadImage(hass, file.files[0]); msg.textContent = ""; out(txt.value); } catch (e) { msg.textContent = e.message; }
      file.value = "";
    } });
    c = h("div", {}, h("div.row", {}, txt, hass?.fetchWithAuth ? h("button.ib", { type: "button", title: "Bild hochladen", onclick: () => file.click() }, icon("mdi:upload")) : null), file, msg);
  } else if (type === "yaml") {
    const err = h("small.err");
    c = h("div", {}, h("textarea.code", { rows: o.rows || 10, spellcheck: "false", "aria-label": label, value: value === undefined ? "" : yaml.dump(value, { lineWidth: -1 }), onchange: (e) => {
      try {
        const v = e.target.value.trim() ? yaml.load(e.target.value) : undefined;
        if (v !== undefined && (typeof v !== "object" || v === null || (o.object !== false && Array.isArray(v)))) throw new Error("Erwartet wird „schlüssel: wert“.");
        err.textContent = ""; out(v);
      } catch (x) { err.textContent = "YAML-Fehler: " + (x.reason || x.message); }
    } }), err);
  }
  const simple = ["text", "number", "select", "range", "textarea"].includes(type);
  return h((simple ? "label" : "div") + ".f" + (["textarea", "yaml", "image"].includes(type) || o.hint ? ".wide" : ""), {}, h("span", { textContent: label }), c, o.hint ? h("small", { textContent: o.hint }) : null);
}
