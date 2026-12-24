import { KartenstudioCard, CARD_TYPE } from "./card.js";
import { Kartenstudio, KartenstudioCardEditor } from "./editor.js";

const define = (n, c) => customElements.get(n) || customElements.define(n, c);
define(CARD_TYPE, KartenstudioCard);
define(CARD_TYPE + "-editor", KartenstudioCardEditor);
define("kartenstudio-overlay", Kartenstudio);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === CARD_TYPE))
  window.customCards.push({ type: CARD_TYPE, name: "Kartenstudio", description: "Karte frei per Drag-and-drop gestalten.", preview: true });
console.info(`%c KARTENSTUDIO-CARD %c ${__VERSION__} `, "background:#03a9f4;color:#fff", "background:#444;color:#fff");
