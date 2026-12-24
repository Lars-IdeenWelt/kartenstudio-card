import { h, icon, num, clamp, bind, bindingEntities, formatState, rawValue, entityName, isOn, fmtNumber, compare, esc } from "./util.js";

/* Feldbeschreibungen: [schlüssel, beschriftung, typ, optionen] */
const F = {
  label: ["label", "Beschriftung", "text", { ph: "Name der Entität" }],
  icon: ["icon", "Icon", "icon"],
  iconActive: ["icon_active", "Icon wenn aktiv", "icon"],
  attribute: ["attribute", "Attribut statt Zustand", "attribute"],
  decimals: ["decimals", "Nachkommastellen", "number", { min: 0, max: 6, ph: "auto" }],
  unit: ["unit", "Einheit", "text", { ph: "automatisch" }],
  min: ["min", "Minimum", "number", { ph: "auto" }],
  max: ["max", "Maximum", "number", { ph: "auto" }],
  vertical: ["vertical", "Senkrecht", "bool"],
};

const TOGGLE = new Set(["light", "switch", "input_boolean", "fan", "cover", "lock", "media_player", "automation", "script",
  "scene", "button", "input_button", "humidifier", "climate", "siren", "valve", "vacuum", "group"]);
export const domainOf = (id) => String(id || "").split(".")[0];
export const defaultTap = (w) => {
  if (["button", "icon"].includes(w.type) && w.entity) return TOGGLE.has(domainOf(w.entity)) ? "toggle" : "more-info";
  if (["value", "gauge", "bar", "chart"].includes(w.type) && w.entity) return "more-info";
  return "none";
};

/** Wie ein Regler je nach Domäne liest und schreibt */
function sliderModel(hass, w) {
  const s = hass?.states?.[w.entity], a = s?.attributes || {}, d = domainOf(w.entity);
  const m = { min: 0, max: 100, step: 1, value: num(s?.state), unit: a.unit_of_measurement || "%", set: null };
  const call = (dom, srv, key, f = (v) => v) => (v) => hass.callService(dom, srv, { entity_id: w.entity, [key]: f(v) });
  if (d === "light") {
    m.value = s?.state === "on" ? Math.round((num(a.brightness, 255) / 255) * 100) : 0;
    m.set = (v) => (v > 0 ? call("light", "turn_on", "brightness_pct")(v) : hass.callService("light", "turn_off", { entity_id: w.entity }));
  } else if (d === "cover") { m.value = num(a.current_position, s?.state === "open" ? 100 : 0); m.set = call("cover", "set_cover_position", "position"); }
  else if (d === "valve") { m.value = num(a.current_position); m.set = call("valve", "set_valve_position", "position"); }
  else if (d === "fan") { m.value = s?.state === "on" ? num(a.percentage) : 0; m.set = call("fan", "set_percentage", "percentage"); }
  else if (d === "media_player") { m.value = Math.round(num(a.volume_level) * 100); m.set = call(d, "volume_set", "volume_level", (v) => v / 100); }
  else if (d === "climate") {
    Object.assign(m, { min: num(a.min_temp, 5), max: num(a.max_temp, 30), step: num(a.target_temp_step, 0.5), value: num(a.temperature, a.min_temp), unit: "°" });
    m.set = call("climate", "set_temperature", "temperature");
  } else if (d === "humidifier") { m.value = num(a.humidity); m.set = call(d, "set_humidity", "humidity"); }
  else if (d === "number" || d === "input_number") {
    Object.assign(m, { min: num(a.min), max: num(a.max, 100), step: num(a.step, 1), unit: a.unit_of_measurement || "" });
    m.set = call(d, "set_value", "value");
  }
  m.min = num(w.min, m.min); m.max = num(w.max, m.max); m.step = num(w.step, m.step) || 1;
  if (m.max <= m.min) m.max = m.min + 1;
  return m;
}

const range = (hass, w) => {
  const a = hass?.states?.[w.entity]?.attributes || {};
  const min = num(w.min, num(a.min, 0)), max = num(w.max, num(a.max, 100));
  return [min, max > min ? max : min + 1];
};
const valueText = (hass, w) => {
  const f = formatState(hass, w.entity, w.attribute, w.decimals);
  return { text: f.text, unit: w.unit ?? f.unit };
};
const label = (hass, w) => (w.label !== undefined && w.label !== "" ? bind(hass, w.label) : entityName(hass, w.entity));

/** Balken mit Wert: der gefüllte Teil trägt eine zweite, kontrastreiche Kopie der Zahl */
function fillBar(w) {
  const own = h("span.sval"), over = h("span.sval"), fill = h("div.fill", {}, w.show_value === false ? null : over);
  if (!w.style?.color) over.style.color = "var(--text-primary-color,#fff)";
  return { nodes: [w.show_value === false ? null : own, fill].filter(Boolean), show(pct, text) {
    const rest = 100 - clamp(pct, 0, 100);
    fill.style.clipPath = w.vertical ? `inset(${rest}% 0 0 0)` : `inset(0 ${rest}% 0 0)`;
    own.textContent = over.textContent = text;
  } };
}

const polar = (cx, cy, r, deg) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
};
const arc = (r, a, b) => `M${polar(50, 50, r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${polar(50, 50, r, b)}`;

/*
 * Jedes Widget: { name, icon, size, defaults, fields, create(root, w, ctx) -> { update(hass), destroy() } }
 * ctx: { hass, editing }
 */
export const WIDGETS = {
  text: {
    name: "Text", icon: "mdi:format-text", size: [160, 40], defaults: { text: "Text", style: { font_size: 20 } },
    fields: [["text", "Text", "textarea", { hint: "Werte einbinden: {sensor.temperatur} oder {sensor.temperatur;round(1)}" }]],
    create(root, w) {
      const el = root.appendChild(h("div.txt"));
      return { update: (hass) => { el.textContent = bind(hass, w.text); } };
    },
  },
  value: {
    name: "Wert", icon: "mdi:numeric", size: [150, 70], defaults: { style: { font_size: 28 } }, entity: true,
    fields: [F.label, ["show_name", "Beschriftung zeigen", "bool", { def: true }], F.attribute, F.decimals, F.unit],
    create(root, w) {
      const name = h("div.lbl"), val = h("span"), unit = h("span.unit");
      root.append(h("div.val", {}, w.show_name === false ? null : name, h("div.num", {}, val, unit)));
      return { update(hass) {
        const v = valueText(hass, w);
        name.textContent = label(hass, w); val.textContent = v.text; unit.textContent = v.unit ? " " + v.unit : "";
      } };
    },
  },
  button: {
    name: "Taster", icon: "mdi:gesture-tap-button", size: [110, 110], entity: true, state: true,
    defaults: { icon: "mdi:lightbulb", style: { background: "var(--secondary-background-color)", radius: 16, font_size: 14 } },
    accent: ["var(--secondary-text-color)", "var(--state-light-active-color, #ff9800)"],
    fields: [F.label, F.icon, F.iconActive, ["icon_size", "Icongröße", "number", { min: 8, ph: "36" }],
      ["show_state", "Zustand zeigen", "bool"], ["horizontal", "Icon links statt oben", "bool"]],
    create(root, w) {
      const ic = icon(w.icon || "mdi:gesture-tap"), name = h("div.lbl"), st = h("div.sub");
      ic.style.cssText = `--mdc-icon-size:${num(w.icon_size, 36)}px`;
      root.append(h("div.btn" + (w.horizontal ? ".row" : ""), {}, ic, h("div.btxt", {}, name, w.show_state ? st : null)));
      return { update(hass, act) {
        ic.setAttribute("icon", (act && w.icon_active) || w.icon || "mdi:gesture-tap"); ic.icon = ic.getAttribute("icon");
        name.textContent = label(hass, w);
        const v = valueText(hass, w); st.textContent = v.text + (v.unit ? " " + v.unit : "");
      } };
    },
  },
  icon: {
    name: "Icon", icon: "mdi:star-circle-outline", size: [56, 56], entity: true, state: true, defaults: { icon: "mdi:lightbulb" },
    accent: ["var(--secondary-text-color)", "var(--state-light-active-color, #ff9800)"],
    fields: [F.icon, F.iconActive],
    create(root, w) {
      const ic = icon(w.icon || "mdi:help");
      ic.style.cssText = `--mdc-icon-size:${Math.min(w.w, w.h) - 2 * num(w.style?.padding)}px`;
      root.append(h("div.ico", {}, ic));
      return { update: (_, act) => { const n = (act && w.icon_active) || w.icon || "mdi:help"; ic.setAttribute("icon", n); ic.icon = n; } };
    },
  },
  switch: {
    name: "Schalter", icon: "mdi:toggle-switch", size: [64, 34], entity: true, state: true, own: true, defaults: {},
    accent: ["var(--disabled-color, #9e9e9e)", "var(--primary-color)"], fields: [],
    create(root, w, ctx) {
      const el = root.appendChild(h("button.sw", { role: "switch", type: "button", onclick: () => {
        if (!ctx.editing && w.entity) ctx.hass.callService("homeassistant", "toggle", { entity_id: w.entity });
      } }, h("i")));
      el.style.setProperty("--k", w.h + "px");
      return { update(hass, act) {
        el.classList.toggle("on", act); el.setAttribute("aria-checked", act); el.setAttribute("aria-label", label(hass, w) || "Schalter");
      } };
    },
  },
  slider: {
    name: "Regler", icon: "mdi:tune-variant", size: [220, 40], entity: true, own: true,
    defaults: { style: { radius: 12 } }, accent: ["var(--primary-color)"],
    fields: [F.vertical, ["show_value", "Wert zeigen", "bool", { def: true }], F.min, F.max, ["step", "Schrittweite", "number", { ph: "auto" }]],
    create(root, w, ctx) {
      const bar = fillBar(w);
      const el = root.appendChild(h("div.sl" + (w.vertical ? ".v" : ""), { role: "slider", tabindex: ctx.editing ? -1 : 0 }, ...bar.nodes));
      let m, drag = null, hold = 0, timer;
      const show = (v) => {
        bar.show(((v - m.min) / (m.max - m.min)) * 100, `${fmtNumber(ctx.hass, v)}${m.unit ? " " + m.unit : ""}`);
        el.setAttribute("aria-valuenow", v);
      };
      const round = (v) => {
        const dec = (String(m.step).split(".")[1] || "").length;
        return +clamp(m.min + Math.round((v - m.min) / m.step) * m.step, m.min, m.max).toFixed(Math.max(dec, (String(m.min).split(".")[1] || "").length));
      };
      const at = (e) => {
        // In das lokale Koordinatensystem des (evtl. gedrehten/skalierten) Widgets umrechnen
        const r = el.getBoundingClientRect(), t = (-num(w.rotation) * Math.PI) / 180;
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const s = ctx.scale() || 1, lx = (dx * Math.cos(t) - dy * Math.sin(t)) / s, ly = (dx * Math.sin(t) + dy * Math.cos(t)) / s;
        const p = w.vertical ? 0.5 - ly / el.offsetHeight : 0.5 + lx / el.offsetWidth;
        return round(m.min + clamp(p, 0, 1) * (m.max - m.min));
      };
      const send = (v) => {
        if (!m.set) return;
        hold = v; el.classList.add("wait"); clearTimeout(timer);
        const done = () => { el.classList.remove("wait"); update(ctx.hass); };
        timer = setTimeout(done, 3000);
        Promise.resolve(m.set(v)).catch(done);
      };
      if (!ctx.editing) {
        el.addEventListener("pointerdown", (e) => { if (!m?.set || e.button) return; el.setPointerCapture(e.pointerId); drag = at(e); show(drag); });
        el.addEventListener("pointermove", (e) => { if (drag !== null) show((drag = at(e))); });
        el.addEventListener("pointerup", () => { if (drag !== null) { const v = drag; drag = null; send(v); } });
        el.addEventListener("pointercancel", () => { if (drag !== null) { drag = null; show(m.value); } });
        el.addEventListener("keydown", (e) => {
          const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
          if (!d || !m?.set) return;
          e.preventDefault();
          const cur = el.classList.contains("wait") ? hold : m.value, v = round(cur + d * m.step);
          show(v); send(v);
        });
      }
      function update(hass) {
        m = sliderModel(hass, w);
        el.setAttribute("aria-label", label(hass, w) || "Regler"); el.setAttribute("aria-valuemin", m.min); el.setAttribute("aria-valuemax", m.max);
        el.classList.toggle("ro", !m.set);
        if (el.classList.contains("wait")) {
          if (Math.abs(m.value - hold) > m.step) return;
          el.classList.remove("wait"); clearTimeout(timer);
        }
        if (drag === null) show(m.value);
      }
      return { update, destroy: () => clearTimeout(timer) };
    },
  },
  gauge: {
    name: "Tacho", icon: "mdi:gauge", size: [160, 140], entity: true, defaults: { style: { font_size: 24 } }, accent: ["var(--primary-color)"],
    fields: [F.label, ["show_name", "Beschriftung zeigen", "bool", { def: true }], F.attribute, F.min, F.max, F.decimals, F.unit,
      ["thickness", "Strichstärke", "number", { min: 1, max: 30, ph: "9" }]],
    create(root, w) {
      const t = clamp(num(w.thickness, 9), 1, 30), r = 50 - t / 2, bg = arc(r, -135, 135);
      const box = root.appendChild(h("div.gauge", { innerHTML:
        `<svg viewBox="0 0 100 88"><path d="${bg}" class="gbg" stroke-width="${t}"/><path d="${bg}" pathLength="100" class="gfg" stroke-width="${t}"/></svg>` }));
      const fg = box.querySelector(".gfg"), val = h("div.gval"), name = h("div.lbl");
      box.append(h("div.gin", {}, val, w.show_name === false ? null : name));
      return { update(hass) {
        const [min, max] = range(hass, w), raw = rawValue(hass, w.entity, w.attribute), v = valueText(hass, w);
        const p = clamp(((num(raw, min) - min) / (max - min)) * 100, 0, 100);
        fg.style.strokeDasharray = `${p} 200`; fg.style.visibility = p > 0 ? "" : "hidden";
        val.textContent = v.text + (v.unit ? " " + v.unit : ""); name.textContent = label(hass, w);
      } };
    },
  },
  bar: {
    name: "Füllstand", icon: "mdi:battery-60", size: [60, 140], entity: true, defaults: { vertical: true, style: { radius: 10, font_size: 14 } },
    accent: ["var(--primary-color)"],
    fields: [F.vertical, ["show_value", "Wert zeigen", "bool", { def: true }], F.attribute, F.min, F.max, F.decimals, F.unit],
    create(root, w) {
      const bar = fillBar(w);
      root.append(h("div.sl.ro" + (w.vertical ? ".v" : ""), {}, ...bar.nodes));
      return { update(hass) {
        const [min, max] = range(hass, w), v = valueText(hass, w);
        bar.show(((num(rawValue(hass, w.entity, w.attribute), min) - min) / (max - min)) * 100, v.text + (v.unit ? " " + v.unit : ""));
      } };
    },
  },
  chart: {
    name: "Verlauf", icon: "mdi:chart-line", size: [280, 120], entity: true, defaults: {}, accent: ["var(--primary-color)"],
    fields: [["hours", "Zeitraum (Stunden)", "number", { min: 1, max: 720, ph: "24" }], ["line_width", "Linienstärke", "number", { min: 1, max: 12, ph: "2" }],
      ["fill", "Fläche füllen", "bool", { def: true }], ["show_range", "Min/Max zeigen", "bool", { def: true }], F.min, F.max],
    create(root, w, ctx) {
      const el = root.appendChild(h("div.chart")), hours = clamp(num(w.hours, 24), 1, 720);
      let pts = [], alive = true, loaded = false, started = false;
      const draw = () => {
        const pad = 2 * num(w.style?.padding) + 2 * num(w.style?.border_width), W = Math.max(10, w.w - pad), H = Math.max(10, w.h - pad);
        const end = Date.now(), t0 = end - hours * 36e5, lw = num(w.line_width, 2);
        const p = pts.filter((x) => x[0] >= t0);
        const before = pts.filter((x) => x[0] < t0).at(-1);
        if (before) p.unshift([t0, before[1]]);
        if (!p.length) { el.innerHTML = `<div class="empty">${loaded ? "Keine Verlaufsdaten" : w.entity ? "Lade Verlauf …" : "Entität wählen"}</div>`; return; }
        p.push([end, p.at(-1)[1]]);
        const vs = p.map((x) => x[1]), lo = Math.min(...vs), hi = Math.max(...vs);
        let min = num(w.min, lo), max = num(w.max, hi);
        if (max <= min) { min -= 1; max += 1; }
        const top = lw / 2 + 3, x = (t) => ((t - t0) / (end - t0)) * W, y = (v) => top + (1 - (clamp(v, min, max) - min) / (max - min)) * (H - 2 * top);
        const d = p.map((q, i) => `${i ? "L" : "M"}${x(q[0]).toFixed(1)} ${y(q[1]).toFixed(1)}`).join("");
        const u = esc(ctx.hass?.states?.[w.entity]?.attributes.unit_of_measurement || "");
        el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${w.fill === false ? "" : `<path class="cfill" d="${d}L${W} ${H}L${x(p[0][0]).toFixed(1)} ${H}Z"/>`}
          <path class="cline" d="${d}" stroke-width="${lw}"/></svg>${w.show_range === false ? "" :
          `<span class="hi">${fmtNumber(ctx.hass, +hi.toFixed(1))} ${u}</span><span class="lo">${fmtNumber(ctx.hass, +lo.toFixed(1))} ${u}</span>`}`;
      };
      const load = async () => {
        if (!w.entity || !ctx.hass?.callWS) return draw();
        started = true;
        const id = w.entity;
        try {
          const res = await ctx.hass.callWS({ type: "history/history_during_period", start_time: new Date(Date.now() - hours * 36e5).toISOString(),
            end_time: new Date().toISOString(), entity_ids: [id], minimal_response: true, no_attributes: true });
          if (!alive) return;
          let p = (res[id] || []).filter((s) => s.s !== "" && isFinite(+s.s)).map((s) => [(s.lu ?? s.lc) * 1000, +s.s]);
          const n = Math.ceil(p.length / 600); // lange Zeiträume ausdünnen
          if (n > 1) p = p.filter((_, i) => i % n === 0 || i === p.length - 1);
          pts = p;
        } catch (e) { console.warn("kartenstudio-card: Verlauf nicht ladbar", e); }
        if (alive) { loaded = true; draw(); }
      };
      draw(); load();
      const t = setInterval(load, 3e5);
      return { update(hass) {
        if (!started) load(); // Karte wurde aufgebaut, bevor die HA-Verbindung da war
        const s = hass?.states?.[w.entity];
        if (loaded && s && s.state !== "" && isFinite(+s.state)) {
          const ts = new Date(s.last_updated || Date.now()).getTime();
          if (!pts.length || ts > pts.at(-1)[0]) pts.push([ts, +s.state]);
        }
        draw();
      }, destroy() { alive = false; clearInterval(t); } };
    },
  },
  image: {
    name: "Bild", icon: "mdi:image", size: [200, 140], entity: true, state: true, defaults: { fit: "contain" },
    fields: [["src", "Bild-Adresse", "image", { hint: "z. B. /local/grundriss.png. Leer = Bild der Entität (Kamera, Person …)" }],
      ["src_active", "Bild wenn aktiv", "image"], ["fit", "Anpassung", "select", { options: [["contain", "Einpassen"], ["cover", "Füllen"], ["fill", "Strecken"]] }]],
    create(root, w) {
      const img = h("img", { alt: "", draggable: "false", style: `object-fit:${["cover", "fill"].includes(w.fit) ? w.fit : "contain"}` }), ph = h("div.empty", {}, icon("mdi:image"));
      root.append(img, ph);
      let last;
      return { update(hass, act) {
        const src = bind(hass, (act && w.src_active) || w.src || "") || hass?.states?.[w.entity]?.attributes.entity_picture || "";
        if (src !== last) { last = src; if (src) img.src = src; else img.removeAttribute("src"); }
        img.style.display = src ? "" : "none"; ph.style.display = src ? "none" : "";
      } };
    },
  },
  shape: {
    name: "Form", icon: "mdi:shape-outline", size: [160, 100], entity: true, state: true,
    defaults: { style: { background: "var(--secondary-background-color)", radius: 12 } },
    fields: [["shape", "Form", "select", { options: [["rect", "Rechteck / Linie"], ["ellipse", "Ellipse / Kreis"]] }]],
    create(root, w) { if (w.shape === "ellipse") root.style.borderRadius = "50%"; return { update() {} }; },
  },
  clock: {
    name: "Uhr", icon: "mdi:clock-outline", size: [160, 60], defaults: { format: "time", style: { font_size: 40, font_weight: 300, align: "center" } },
    fields: [["format", "Anzeige", "select", { options: [["time", "Uhrzeit"], ["seconds", "Uhrzeit mit Sekunden"], ["date", "Datum"], ["long", "Datum ausgeschrieben"], ["weekday", "Wochentag"]] }]],
    create(root, w, ctx) {
      const el = root.appendChild(h("div.txt"));
      const o = { time: { hour: "2-digit", minute: "2-digit" }, seconds: { hour: "2-digit", minute: "2-digit", second: "2-digit" },
        date: { day: "2-digit", month: "2-digit", year: "numeric" }, long: { weekday: "long", day: "numeric", month: "long" }, weekday: { weekday: "long" } }[w.format || "time"];
      const tick = () => { el.textContent = new Date().toLocaleString(ctx.hass?.locale?.language || "de", o); };
      const t = setInterval(tick, 1000);
      return { update: tick, destroy: () => clearInterval(t) };
    },
  },
  card: {
    name: "HA-Karte", icon: "mdi:card-plus-outline", size: [300, 200], own: true, always: true, defaults: { card: { type: "markdown", content: "Beliebige Home-Assistant-Karte" } },
    fields: [["card", "Karten-YAML", "yaml", { hint: "Jede Karte geht, auch aus HACS (custom:…)." }]],
    create(root, w, ctx) {
      const box = root.appendChild(h("div.hacard"));
      let el, alive = true;
      const build = async () => {
        const err = (t) => { el = null; box.replaceChildren(h("div.empty", { textContent: t })); };
        if (!w.card?.type) return err("Karten-YAML eintragen");
        if (!window.loadCardHelpers) return err("HA-Karte: " + w.card.type);
        try {
          const helpers = await window.loadCardHelpers();
          if (!alive) return;
          el = helpers.createCardElement(w.card); el.hass = ctx.hass;
          el.addEventListener("ll-rebuild", (e) => { e.stopPropagation(); if (alive) build(); }, { once: true });
          box.replaceChildren(el);
        } catch (e) { err(String(e.message || e)); }
      };
      build();
      return { update(hass) { if (el) el.hass = hass; }, destroy() { alive = false; } };
    },
  },
  html: {
    name: "HTML", icon: "mdi:code-tags", size: [200, 100], own: true, defaults: { html: "<b>HTML</b> mit {sun.sun}" },
    fields: [["html", "HTML", "textarea", { rows: 8, hint: "Werte einbinden wie beim Text. <style> ist erlaubt." }]],
    create(root, w) {
      const el = root.appendChild(h("div.html")), sh = el.attachShadow({ mode: "open" });
      let last;
      return { update(hass) { const t = bind(hass, w.html, true); if (t !== last) sh.innerHTML = last = t; } };
    },
  },
  iframe: {
    name: "Webseite", icon: "mdi:web", size: [320, 220], own: true, defaults: {},
    fields: [["url", "Adresse", "text", { ph: "https://…", hint: "Manche Seiten verbieten das Einbetten." }]],
    create(root, w) {
      const ok = /^(https?:\/\/|\/)/i.test(w.url || "");
      root.append(ok ? h("iframe", { src: w.url, loading: "lazy" }) : h("div.empty", {}, icon("mdi:web")));
      return { update() {} };
    },
  },
};

/** Passendes Widget für eine Entität, die auf die Fläche gezogen wird */
export function widgetForEntity(hass, id) {
  const d = domainOf(id), a = hass?.states?.[id]?.attributes || {}, ic = a.icon;
  if (["camera", "image", "person"].includes(d)) return { type: "image", entity: id, fit: "cover", ...(d === "person" ? { w: 90, h: 90, style: { radius: 45 } } : {}) };
  if (["number", "input_number"].includes(d)) return { type: "slider", entity: id };
  if (d === "climate") return { type: "card", card: { type: "thermostat", entity: id }, w: 280, h: 330 };
  if (d === "weather") return { type: "card", card: { type: "weather-forecast", entity: id, forecast_type: "daily" }, w: 400, h: 240 };
  const icons = { light: "mdi:lightbulb", switch: "mdi:power-socket-de", fan: "mdi:fan", cover: "mdi:window-shutter", lock: "mdi:lock", media_player: "mdi:speaker",
    scene: "mdi:palette", script: "mdi:script-text", automation: "mdi:robot", vacuum: "mdi:robot-vacuum", input_boolean: "mdi:toggle-switch-outline",
    button: "mdi:gesture-tap", input_button: "mdi:gesture-tap" };
  if (icons[d]) return { type: "button", entity: id, icon: ic || icons[d] };
  if (d === "binary_sensor") return { type: "button", entity: id, icon: ic || "mdi:checkbox-blank-circle-outline", show_state: true };
  return { type: "value", entity: id };
}

export const makeWidget = (type, extra = {}) => {
  const d = WIDGETS[type], def = JSON.parse(JSON.stringify(d.defaults || {}));
  return { type, w: d.size[0], h: d.size[1], ...def, ...extra, ...(def.style || extra.style ? { style: { ...def.style, ...extra.style } } : {}) };
};

export function widgetEntities(w) {
  const t = [w.text, w.label, w.html, w.src, w.src_active].flatMap(bindingEntities);
  return [...new Set([w.entity, w.visible?.entity, ...t].filter(Boolean))];
}
export function isActive(hass, w) {
  if (!w.entity) return false;
  const v = rawValue(hass, w.entity);
  return w.active?.op ? compare(v, w.active.op, w.active.value) : isOn(v);
}
export const isVisible = (hass, w) => !w.visible?.entity || compare(rawValue(hass, w.visible.entity), w.visible.op, w.visible.value);
export function thresholdColor(hass, w) {
  if (!w.thresholds?.length || !w.entity) return undefined;
  const raw = rawValue(hass, w.entity, w.attribute);
  if (raw === undefined || raw === null || raw === "" || !isFinite(+raw)) return undefined;
  return [...w.thresholds].sort((a, b) => num(a.value) - num(b.value)).filter((t) => +raw >= num(t.value)).at(-1)?.color;
}
