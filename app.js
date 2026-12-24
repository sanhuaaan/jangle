import { parseProgression, suggest, detectKey, transposeSymbol, intervalTo, rootOf, KINDS } from "./rules.js";
import { KEYS, NOTES, noteName } from "./notes.js";
import { MELODIC, VOICES } from "./line.js";
import { capoSuggestions, capoArrangements, melodicArrangements, shapeSymbol, RESONANT, colorCapo } from "./capo.js";
import { identify, degreeShort, degreeName } from "./identify.js";
import { PRESETS } from "./reharm.js";
import { propose, MINORS, readChord } from "./progressions.js";
import { searchSongs, fetchSong, suggestions } from "./song.js";
import {
  readLibrary, writeLibrary, libraryJson, parseLibrary, mergeLibrary,
  saveSection, removeSection, removeSong, songKey,
} from "./library.js";
import { findShape, shapeSvg, fretboardSvg, openString, absoluteFrets, playablePositions, positionsOf, MAX_FRET, TUNINGS, STRINGS } from "./guitar.js";
import { voiceLines, drones } from "./continuity.js";
import { tuningArrangements } from "./generate.js";
import {
  emptyPiece, readPiece, writePiece, makeNote, parseNote, parseNotes, lineText, placedAt, setRest, fillDurations, toggleSplit, slideNote,
  insertNotes, removeNote, moveNote, setPitch, setDuration, setChange, shiftNote, pitchName,
} from "./melody.js";
import { FIGURES, METERS, figureCode, figureName, meterOf, meterText, pulseOf, rhythmOf, timeline, whereText } from "./time.js";
import { GROUPS, scoreOf, happenings, shiftTrouble } from "./score.js";
import {
  gridSvg, overlaySvg, fitPx, tracksOf, linksOf, noteAt, stepAt, cellAt, momentAt, tensionsAt, tensionText, chordAt, diffOf, motionsOf, intervalName, MOTION_MARKS,
} from "./arrange.js";
import { createPlayer } from "./sound.js";
import {
  APPROACHES, REGISTERS, ROLES, keyOf, fragmentsOf, proposeFor, pathFor, describe, readHarmony, writeHarmony, SOURCES,
  carryChoices, chordFor, progressionOf, drawableFor, MODES, keyName, modeChords, natureText, structureOf, voiceChord,
} from "./harmonize.js";
import { voicingOf, playable } from "./generate.js";
import { PROFILES, COLUMNS, readExplore, explore, distance, storyOf, highlights, compareRow } from "./counterpoint.js";
import {
  BEHAVIORS, WEIGHTS, STRATEGIES, MOTIONS, NOTE_ROLES, cellRoles, shiftLine, invertLine, conductVoice, setShift, placeVoice, underOf, voiceName, linesOf, seatsOf, against, report, makePlan, readLead, bassFor, conduct, strategy,
  setVoicePitch, swapVoices, toggleLock, fingerings, contourSvg,
} from "./voices.js";

// Crear un nodo con sus propiedades de una vez: es el gesto más repetido del
// fichero y en su forma larga no cabe de un vistazo.
const el = (tag, props) => Object.assign(document.createElement(tag), props);
const p = (className, textContent) => el("p", { className, textContent });

const form = document.querySelector("form");
const input = document.querySelector("#progression");
const summary = document.querySelector("#summary");
const subsList = document.querySelector("#subs");
const capoList = document.querySelector("#capo");
const retuneList = document.querySelector("#retune");
const error = document.querySelector("#error");

// De qué canción y parte salió la progresión actual (null si se tecleó a mano).
// Lleva también intérprete, tonalidad y enlace: son los datos que se guardan con
// ella en el cancionero, y así retocar una progresión traída de Ultimate Guitar y
// volver a guardarla no pierde de dónde venía.
let songContext = null;

let db = null;
const dbReady = fetch("https://cdn.jsdelivr.net/npm/@tombatossals/chords-db@0/lib/guitar.json")
  .then(r => r.json())
  .then(j => (db = j))
  .catch(() => null); // sin red: todo funciona salvo los diagramas

// Buscar la forma de un símbolo sale caro por la cantidad de veces que se repite:
// una progresión pinta cientos de nombres de acorde y entre todos no llegan a
// medio centenar de símbolos distintos.
const shapes = new Map();
const shapeOf = sym => {
  if (!shapes.has(sym)) shapes.set(sym, (db && findShape(db, sym)) || null);
  return shapes.get(sym);
};

// Primera posición de la BD que cabe entera en el mástil del analizador.
const loadablePosition = sym => {
  const shape = shapeOf(sym);
  return shape?.positions.find(p => absoluteFrets(p).every(f => f <= MAX_FRET)) ?? null;
};

// Marca un nombre de acorde como cargable en el analizador. Se carga SIEMPRE lo
// que pone escrito, no la forma del tooltip: en la pestaña de cejilla el tooltip
// enseña la forma transpuesta que se toca, pero el mástil no sabe de cejillas y
// nombrarla daría el acorde equivocado.
// Sin title: el hover ya saca los diagramas del acorde y el bocadillo del
// navegador se les pone encima. Que es pulsable lo dicen el cursor y el color.
function linkToIdent(span, sym) {
  if (!loadablePosition(sym)) return span;
  span.dataset.load = sym;
  // Las mismas notas admiten varias lecturas (un C6 es también un Am7): se abre
  // por la que has pulsado, no por la que gane el ranking del identificador.
  span.dataset.root = rootOf(sym);
  return span;
}

// El tooltip se queda vacío hasta que el ratón pasa por encima: los diagramas
// están ocultos por CSS, y dibujarlos todos por adelantado son cientos de miles
// de nodos SVG por análisis para enseñar como mucho los de un acorde.
function tipFor(span, shapeSym, stringIdx) {
  if (!shapeOf(shapeSym)) return span;
  const tip = document.createElement("span");
  tip.className = "tip";
  tip.dataset.shape = shapeSym;
  if (stringIdx !== undefined) tip.dataset.open = stringIdx;
  span.append(tip);
  return span;
}

document.addEventListener("mouseover", e => {
  const tip = e.target.closest?.(".chord")?.querySelector(":scope > .tip[data-shape]");
  if (!tip) return;
  const { positions } = shapeOf(tip.dataset.shape);
  const { open } = tip.dataset;
  tip.innerHTML = open === undefined
    ? positions.slice(0, 4).map(shapeSvg).join("")
    : shapeSvg(openString(positions[0], Number(open)));
  delete tip.dataset.shape; // ya dibujado: no hace falta volver a pasar por aquí
});

// Nombre de acorde con tooltip de diagramas (varias posiciones/inversiones) al hacer
// hover. Con cejilla, shapeSym es la forma transpuesta que realmente se toca.
function chordSpan(sym, shapeSym = sym) {
  const span = document.createElement("span");
  span.className = "chord";
  span.textContent = sym;
  return linkToIdent(tipFor(span, shapeSym), sym);
}

// Acorde extendido de la pestaña cejilla: el diagrama es la forma del acorde BASE
// (relativa a la cejilla) con la cuerda de la extensión al aire, no las posiciones
// absolutas del acorde extendido, que ahí no significan nada.
function extChordSpan(ext, baseSym) {
  const span = document.createElement("span");
  span.className = "chord";
  span.textContent = ext.as;
  return linkToIdent(tipFor(span, baseSym, ext.stringIdx), ext.as);
}

form.addEventListener("submit", async e => {
  e.preventDefault();
  summary.innerHTML = subsList.innerHTML = capoList.innerHTML = retuneList.innerHTML = "";
  error.textContent = "";
  transposeBox.hidden = true;
  await dbReady;

  let progression;
  try {
    progression = parseProgression(input.value);
  } catch (err) {
    error.textContent = err.message;
    return;
  }
  if (!progression.length) return;

  // La progresión vive en la URL: recargar la conserva, atrás navega entre
  // progresiones y el enlace se puede compartir.
  const h = encodeURIComponent(progression.map(c => c.symbol).join("-"));
  if (location.hash.slice(1) !== h) location.hash = h;

  if (songContext && songContext.chords !== input.value.trim()) songContext = null;
  if (songContext) {
    // La canción en negrita y la parte detrás: lo que identifica la progresión
    // es de qué canción sale; la parte matiza cuál de ellas. El intérprete va
    // pegado al título, que es con quien forma el nombre de la canción.
    const source = el("p", { className: "origin" });
    source.append(
      el("strong", { textContent: songContext.song ?? songContext.label }),
      songContext.song
        ? `${songContext.artist ? ` — ${songContext.artist}` : ""} · ${songContext.part}`
        : "",
    );
    summary.append(source);
  }

  const original = document.createElement("p");
  original.className = "original";
  progression.forEach((c, i) => original.append(i ? "  " : "", chordSpan(c.symbol)));
  summary.append(original, el("p", {
    className: "key",
    textContent: `Tonalidad estimada: ${KEYS[detectKey(progression)]} mayor · pulsa cualquier acorde para verlo en el mástil`,
  }));

  // El mapa de voces de la progresión tal cual, con la primera posición de
  // cada acorde: la misma que enseña el tooltip y la que carga el mástil.
  if (db) {
    const firsts = progression.map(c => playablePositions(db, c.symbol, 1)[0]);
    if (firsts.every(Boolean)) {
      summary.append(continuityDetails(firsts, progression.map(c => c.symbol), TUNINGS[0].midis, 0, "mapa de voces · con la primera posición de cada acorde"));
    }
  }

  renderTranspose(progression);
  renderSubs(progression);

  renderCapo(progression);

  // Con dieciséis afinaciones el producto entero ronda el segundo de cálculo:
  // que las demás pestañas pinten primero. Si llega otro submit antes de que
  // toque, este se descarta y pinta solo el último.
  retuneProg = progression;
  setTimeout(() => {
    if (retuneProg === progression) renderRetune(progression);
  }, 0);
});

// ── Transponer: la misma progresión sonando en otro tono ────────────────────

// Sin estado propio: reescribe el campo y relanza, que es lo que escribe el hash.
// De ahí salen gratis la persistencia al recargar, el atrás como deshacer y que
// el enlace compartido lleve ya el tono elegido.
const transposeBox = document.querySelector("#transpose");
const keySelect = document.querySelector("#t-key");
keySelect.append(...KEYS.map(k => el("option", { value: k, textContent: k })));
let currentKey = 0; // croma de la tonalidad estimada de lo que hay escrito

function renderTranspose(progression) {
  currentKey = detectKey(progression);
  keySelect.value = KEYS[currentKey];
  transposeBox.hidden = false;
}

// El tono de partida se nombra con KEYS y no con lo que haya escrito el usuario:
// el intervalo entre dos nombres es lo que decide la grafía de toda la progresión,
// así que fijar el origen es lo que hace predecible el resultado.
function transposeTo(target) {
  const interval = intervalTo(KEYS[currentKey], target);
  input.value = parseProgression(input.value).map(c => transposeSymbol(c.symbol, interval)).join(" ");
  form.requestSubmit();
}

// Usar una propuesta: lo mismo que transponer, con otros acordes. La propuesta
// pasa a ser la progresión y todo se recalcula sobre ella, así que se puede
// seguir trasteando desde ahí; atrás deshace. `openAt` dice qué acorde dejar
// abierto en Sustituciones, para seguir con el que se estaba mirando.
let openSub = null;
// `from`, si se da, cuenta encima de la progresión de dónde ha salido.
function useProgression(symbols, openAt = null, from = null) {
  input.value = symbols.join(" ");
  if (from) songContext = { label: from, chords: input.value };
  openSub = openAt;
  form.requestSubmit();
}

const useButton = (text, title, onClick) => {
  const b = el("button", { type: "button", className: "apply", textContent: text, title });
  b.addEventListener("click", onClick);
  return b;
};

document.querySelector("#t-down").addEventListener("click", () => transposeTo(KEYS[(currentKey + 11) % 12]));
document.querySelector("#t-up").addEventListener("click", () => transposeTo(KEYS[(currentKey + 1) % 12]));
keySelect.addEventListener("change", () => transposeTo(keySelect.value));

// ── Pestaña "Cejilla": cómo se toca detrás de cada cejilla, y qué color da ───

// Dos alturas por cejilla. Arriba la respuesta: el arreglo que mejor cumple la
// intención elegida (que resuene, una línea arriba, moverse lo justo…) detrás
// de ella, con su digitación y lo que se gana. Debajo el menú: todos los
// colores que esa cejilla pone a tu alcance, los haya elegido el arreglo o no.
// Una sola ordenación, la del arreglo, que es la que sabe si algo es tocable.
// La tarjeta de una cejilla: su arreglo (si la BD dio digitaciones) y el
// catálogo de colores que esa cejilla pone a tiro.
// Con «Línea melódica» la cejilla trae varias líneas (`lines`) y un botón pasa
// de una a otra en la misma tarjeta; `turn` es cuál se está viendo.
function capoCard(card, turn = 0) {
  const a = card.lines?.[turn] ?? card;
  const li = document.createElement("li");
  li.append(el("strong", { textContent: a.capo ? `Cejilla en traste ${a.capo}` : "Sin cejilla" }));
  if (a.steps) {
    li.append(" ", el("small", {
      textContent: `${plural(a.open, "cuerda al aire", "cuerdas al aire")} · ${plural(a.still, "nota que no se mueve", "notas que no se mueven")}`,
    }));
    // Usar el arreglo se lleva sus acordes, no la cejilla ni las digitaciones:
    // el campo solo sabe de acordes.
    const symbols = a.steps.map(s => s.sounding);
    if (a.steps.some(s => s.changed)) {
      li.append(" ", useButton("usar estos acordes", `Poner ${symbols.join(" ")} en la progresión`, () => useProgression(symbols)));
    }
    if (card.lines?.length > 1) {
      const other = el("button", { type: "button", className: "apply", textContent: `otra línea (${turn + 1} de ${card.lines.length})`, title: "Otra frase distinta con esta misma cejilla" });
      other.addEventListener("click", () => {
        const fresh = capoCard(card, (turn + 1) % card.lines.length);
        li.replaceWith(fresh);
        fresh.querySelector(".other-line").focus();
      });
      other.classList.add("other-line");
      li.append(" ", other);
    }
    const under = card.lines ? s => (s.move === null ? s.note : `${s.note} ${signed(s.move)}`)
      : LINES.has(a.preset.id) ? s => s.topNote : openText;
    li.append(chartOf(a.steps, { capo: a.capo, under }), continuityDetails(a.steps, symbols, TUNINGS[0].midis, a.capo));
    if (card.lines) li.append(...melodicText(a));
    // Con una intención de línea, la línea es la respuesta: se dice debajo,
    // contada en movimientos.
    if (LINES.has(a.preset?.id)) {
      li.append(
        el("p", { className: "line", textContent: `Voz de arriba: ${a.line.join(" → ")}` }),
        el("p", {
          className: "why",
          textContent: `${a.conjunct} de ${a.moves} movimientos por grado conjunto, ${plural(a.held, "nota repetida", "notas repetidas")} y ${plural(a.leaps, "salto", "saltos")}.`,
        }),
      );
    }
  }

  const cp = capoColors.get(a.capo);
  if (!cp) return li;
  li.append(el("p", { className: "why hint", textContent: "y además, si buscas color:" }));
  const cols = el("div", { className: "cols" });
  for (const pc of cp.perChord) {
    const sh = shapeSymbol(pc.chord, a.capo);
    const dbShape = shapeOf(sh)?.positions[0];
    const head = el("p", { className: "why" });
    head.append(withCapo(chordSpan(pc.chord, sh), dbShape, a.capo));
    const exts = el("ul", { className: "exts" });
    for (const ext of pc.extensions) {
      const row = document.createElement("li");
      const withOpen = dbShape && openString(dbShape, ext.stringIdx);
      // El color va por acorde distinto, no por aparición: usarlo lo pone en
      // todas las veces que suena ese acorde. Va en tono real, como el campo.
      row.append("→ ", withCapo(extChordSpan(ext, sh), withOpen, a.capo),
        ` (${ext.note} en ${ext.string} al aire)`,
        useButton("usar", `Poner ${ext.as} en lugar de ${pc.chord} en toda la progresión`,
          () => useProgression(capoProgression.map(c => (c.symbol === pc.chord ? ext.as : c.symbol)))));
      exts.append(row);
    }
    const block = document.createElement("div");
    block.append(head, exts);
    cols.append(block);
  }
  li.append(cols);
  return li;
}

const signed = d => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "=");

// La frase encontrada, dicha: qué voz es, sus notas con hacia dónde van y qué
// hace. Se describe, no se puntúa.
function melodicText(a) {
  const which = a.voice === "top" ? "Voz superior" : `Voz interior, la ${a.seat + 1}ª desde arriba`;
  const notes = a.steps.map(s => (s.move === null ? "" : s.move > 0 ? " ↗ " : s.move < 0 ? " ↘ " : " → ") + s.note).join("");
  const out = [el("p", { className: "line", textContent: `${which}: ${notes}` })];
  if (a.steps.length < 2) return out;
  const parts = [
    a.paces && plural(a.paces, "paso", "pasos"),
    a.leaps && `${plural(a.leaps, "salto", "saltos")}${a.leaps > 1 ? " (el mayor, de " : " (de "}${a.widest} semitonos)`,
    a.held && plural(a.held, "nota que se repite", "notas que se repiten"),
    a.turns && plural(a.turns, "cambio de dirección", "cambios de dirección"),
  ].filter(Boolean);
  const moving = a.paces + a.leaps;
  const rest = a.voice === "top" ? "La voz de debajo" : "La voz de arriba";
  const apart = moving ? ` ${rest} se queda quieta o va al revés en ${a.apart} de ${plural(moving, "movimiento", "movimientos")}.` : "";
  const text = parts.join(", ");
  out.push(el("p", { className: "why", textContent: `${text[0].toUpperCase()}${text.slice(1)}.${apart}` }));
  return out;
}

let capoColors = new Map();
let capoExtra = []; // cejillas que el ranking dejó fuera, en su orden
const remainingCapoLabel = () =>
  `ver otra cejilla · ${capoExtra.length === 1 ? "queda una" : `quedan ${capoExtra.length}`}`;

// Qué busca el arreglo de cada cejilla: los presets de siempre, con la
// resonancia por defecto, que es para lo que se pone una cejilla. Lo que eliges
// se recuerda en este navegador; si no se puede, se empieza por la resonancia.
const LINES = new Set(["descending", "ascending", "pedal"]);
const INTENT_KEY = "jangle.capoIntent";
let capoPreset = (() => {
  try { return [...PRESETS, MELODIC].find(p => p.id === localStorage.getItem(INTENT_KEY)) ?? RESONANT; }
  catch { return RESONANT; }
})();
// Y con «Línea melódica», en qué voz.
const VOICE_KEY = "jangle.capoVoice";
let capoVoice = (() => {
  try { return VOICES.find(v => v.id === localStorage.getItem(VOICE_KEY)) ?? VOICES[0]; }
  catch { return VOICES[0]; }
})();
let capoProgression = [];

// Una fila de botones de elegir uno; elegir otro lo recuerda y vuelve a buscar.
function choiceRow(label, options, current, key, choose) {
  const choices = el("div", { className: "choices", role: "group" });
  choices.setAttribute("aria-label", label);
  for (const option of options) {
    const b = el("button", { type: "button", textContent: option.name, title: option.why });
    b.setAttribute("aria-pressed", String(option === current));
    b.addEventListener("click", () => {
      if (option === current) return;
      choose(option);
      try { localStorage.setItem(key, option.id); } catch {}
      capoList.replaceChildren();
      renderCapo(capoProgression);
    });
    choices.append(b);
  }
  return choices;
}

function intentRow() {
  const li = el("li", { className: "intent" });
  // La resonancia primero: es lo que se viene a buscar a esta pestaña.
  li.append(choiceRow("Qué buscar en el arreglo", [RESONANT, ...PRESETS.filter(p => p !== RESONANT), MELODIC],
    capoPreset, INTENT_KEY, p => { capoPreset = p; }));
  const melodic = capoPreset === MELODIC;
  if (melodic) li.append(choiceRow("En qué voz va la línea", VOICES, capoVoice, VOICE_KEY, v => { capoVoice = v; }));
  li.append(el("p", { className: "why hint", textContent: melodic ? `${MELODIC.why} ${capoVoice.why}` : capoPreset.why }));
  return li;
}

function renderCapo(progression) {
  capoProgression = progression;
  capoColors = new Map(capoSuggestions(progression).map(cp => [cp.capo, cp]));
  // Sin la base de datos no hay digitaciones que elegir, así que queda el menú.
  const arrangements = !db ? []
    : capoPreset === MELODIC ? melodicArrangements(db, progression, 7, capoVoice.id)
    : capoArrangements(db, progression, 7, capoPreset);
  if (arrangements.length) capoList.append(intentRow());
  const all = arrangements.length ? arrangements : [...capoColors.values()].map(cp => ({ capo: cp.capo }));

  for (const a of all.slice(0, 3)) capoList.append(capoCard(a));

  // El resto de trastes, dosificado: un solo botón que en cada pulsación saca
  // la siguiente del ranking, dice cuántas quedan y se va con la última.
  capoExtra = all.slice(3);
  if (!capoExtra.length) return;
  const row = el("li", { className: "other-capos" });
  row.append(el("button", { type: "button", textContent: remainingCapoLabel() }));
  capoList.append(row);
}

// Ver otra cejilla: la tarjeta aparece donde está el botón, que baja con ella.
capoList.addEventListener("click", e => {
  const btn = e.target.closest(".other-capos button");
  if (!btn) return;
  const row = btn.closest("li");
  row.before(capoCard(capoExtra.shift()));
  if (capoExtra.length) btn.textContent = remainingCapoLabel();
  else row.remove();
});


// Un acorde de la pestaña de cejilla se abre en el mástil con su cejilla puesta y
// con la digitación que enseña su diagrama, no con la primera que tenga la BD:
// si no, la figura del mástil no se parece a la que acabas de ver.
function withCapo(span, position, capo) {
  if (!position) return span;
  const frets = absoluteFrets(position);
  if (frets.some(f => f + capo > MAX_FRET)) return span; // no cabe en el mástil del analizador
  return markFrets(span, frets, capo);
}

// Lo que el analizador necesita para abrir un acorde en el mástil: los trastes
// en su posición real (la cejilla más el traste de la forma), la cejilla y la
// afinación si no es la estándar. Lo leen todos los clics (ver más abajo).
function markFrets(span, frets, capo = 0, midis = TUNINGS[0].midis) {
  span.dataset.frets = frets.map(f => (f < 0 ? -1 : f + capo)).join(",");
  if (capo) span.dataset.capo = capo;
  if (midis !== TUNINGS[0].midis) span.dataset.midis = midis.join(",");
  return span;
}

// La fila de diagramas de un arreglo, venga de la pestaña que venga. Los trastes
// son relativos a la cejilla, que es como se toca; al pulsar, el analizador se
// pone en ese setup (afinación y cejilla) y los trastes suenan a lo que dice la
// tarjeta.
const openText = s => (s.open ? `${s.open} al aire` : "sin cuerdas al aire");
function chartOf(steps, { capo = 0, midis, under = openText }) {
  const chart = el("div", { className: "chart" });
  for (const s of steps) {
    const step = el("div", { className: s.changed ? "step changed" : "step" });
    const name = markFrets(el("span", { className: "chord", textContent: s.sounding }), s.frets, capo, midis);
    name.dataset.root = rootOf(s.sounding);
    const svg = document.createElement("span");
    svg.innerHTML = shapeSvg(s.position, s.string);
    // Debajo de cada diagrama, lo que busca la intención: la nota de arriba
    // cuando se persigue una línea, las cuerdas al aire en lo demás.
    step.append(name, svg, el("span", {
      className: "top",
      textContent: under(s),
    }));
    chart.append(step);
  }
  return chart;
}

// ── Pestaña "Sustituciones": todas las opciones, acorde por acorde ──────────

// Cada acorde saca más de diez opciones, así que en plano no hay quien lo lea:
// van plegadas por acorde (abierta la del primero) y dentro agrupadas por lo que
// le hacen —adornarlo, cambiarlo o añadirle acordes delante—, que es la decisión
// de verdad; la regla concreta viene después.
// El nombre del resumen no es pulsable a propósito: dentro de un <summary>, el
// clic pliega el acorde además de saltar al mástil. Para eso está la progresión
// de arriba, que sí lleva enlace.
function renderSubs(progression) {
  const suggestions = suggest(progression);
  const symbols = progression.map(c => c.symbol);
  const open = openSub ?? 0;
  const keepInView = openSub !== null;
  openSub = null;
  progression.forEach((c, i) => {
    const mine = suggestions.filter(s => s.index === i);
    if (!mine.length) return;
    const li = document.createElement("li");
    const box = document.createElement("details");
    box.open = i === open;
    if (keepInView && box.open) requestAnimationFrame(() => box.scrollIntoView({ block: "nearest" }));
    box.append(el("summary", {
      innerHTML: `<strong>${c.symbol}</strong> <small>· acorde ${i + 1} de ${progression.length} · ${mine.length} opciones</small>`,
    }));

    for (const kind of KINDS) {
      const group = mine.filter(s => s.kind === kind.id);
      if (!group.length) continue;
      const card = el("div", { className: "kind" });
      card.append(
        el("h4", { textContent: kind.name }),
        el("p", { className: "why hint", textContent: kind.hint }),
      );
      const list = el("ul", { className: "options" });
      for (const s of group) {
        const opt = document.createElement("li");
        s.replacement.forEach((sym, k) => opt.append(k ? " " : "", chordSpan(sym)));
        // Se queda abierto el acorde que se estaba mirando: tras añadir delante
        // (Dm7 G7 delante de C) sigue siendo el último de los nuevos.
        const next = [...symbols.slice(0, i), ...s.replacement, ...symbols.slice(i + 1)];
        opt.append(
          " ",
          el("small", { textContent: `(${s.rule})` }),
          " ",
          useButton("usar", `Poner ${s.replacement.join(" ")} en la progresión`,
            () => useProgression(next, i + s.replacement.length - 1)),
          el("p", { className: "why", textContent: s.why }),
        );
        list.append(opt);
      }
      card.append(list);
      box.append(card);
    }
    li.append(box);
    subsList.append(li);
  });
}

// ── Pestaña "Afinaciones": la misma progresión en cada afinación ─────────────

// El mismo motor resonante de la cejilla, sobre digitaciones generadas para
// cada setup candidato: las afinaciones predefinidas y la personalizada (si
// existe), cada una con o sin cejilla. Mismo preset y misma progresión en
// todos: los costes son comparables y el orden dice qué setup le sienta mejor
// a lo que has escrito. Las cejillas no compiten de salida —serían decenas de
// setups y segundos de cálculo—: cada afinación lleva un botón que las prueba.
let retuneProg = null; // la progresión pintada, para expandir cejillas
let standardOpen = null; // cuerdas al aire de la estándar sin cejilla: la referencia de cada tarjeta

function retuneCard(a) {
  const li = document.createElement("li");
  li.append(el("strong", {
    textContent: `${a.tuning.notes} · ${a.tuning.name}${a.capo ? ` · cejilla en ${a.capo}` : ""}`,
  }));
  // Reafinar cuesta —afinar, otras formas, volver luego—, así que lo que cuenta
  // es cuánto se gana frente a la estándar sin cejilla, que es la referencia.
  const isStandard = a.tuning.id === "standard" && !a.capo;
  const gain = standardOpen === null || isStandard ? ""
    : a.open === standardOpen ? " · igual que la estándar"
    : ` · ${a.open > standardOpen ? `+${a.open - standardOpen}` : `−${standardOpen - a.open}`} frente a la estándar`;
  li.append(" ", el("small", {
    textContent: `${plural(a.open, "cuerda al aire", "cuerdas al aire")}${gain} · ${plural(a.still, "nota que no se mueve", "notas que no se mueven")}`,
  }));
  // Usar el arreglo se lleva sus acordes, no la afinación: el campo solo sabe de acordes.
  const symbols = a.steps.map(s => s.sounding);
  if (a.steps.some(s => s.changed)) {
    li.append(" ", useButton("usar estos acordes", `Poner ${symbols.join(" ")} en la progresión`, () => useProgression(symbols)));
  }
  li.append(chartOf(a.steps, { capo: a.capo, midis: a.tuning.midis }));
  // Los drones: lo que la afinación deja sonando de fondo, dicho con
  // palabras, que en el mapa de voces queda repartido entre filas.
  const held = drones(a.steps, a.tuning.midis, a.capo);
  if (held.length) {
    const names = held.map(d => `la ${d.string} (${d.note})`);
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
    li.append(el("p", {
      className: "why",
      textContent: `Drone: ${list} ${held.length === 1 ? "suena" : "suenan"} al aire toda la progresión.`,
    }));
  }
  // Los colores de una afinación no son nuevos: son los de la estándar con
  // alguna cejilla (colorCapo). Decirlo es el enlace con Cejilla, y deja claro
  // que reafinar compra dónde suenan, no qué suena.
  // Se enseñan las notas de las dos, porque lo que se compara es solo eso: qué
  // notas pueden quedar al aire. Los intervalos entre cuerdas, el registro y
  // cuántas suenan a la vez no son los mismos, y la frase tiene que decirlo.
  const sounding = a.tuning.midis.map(m => m + a.capo);
  const same = a.tuning.id === "standard" ? null : colorCapo(sounding);
  if (same !== null) {
    const open = [...new Set(sounding.map(noteName))].join(", ");
    const standard = TUNINGS[0].midis.map(m => noteName(m + same)).join(" ");
    const where = same === 0 ? `sin cejilla (${standard})` : `con cejilla en ${same} (${standard})`;
    const reach = same <= 7
      ? "los adornos que salen de ellas los tienes en Cejilla"
      : "los adornos que salen de ellas serían los de esa cejilla, más arriba de lo que prueba Cejilla (hasta el 7)";
    li.append(el("p", {
      className: "why hint",
      textContent: `Las notas que deja al aire (${open}) también están al aire en la estándar ${where}: ${reach}. `
        + "Lo que cambia al reafinar es en qué cuerda y en qué octava suenan, y cuántas a la vez.",
    }));
  }
  li.append(continuityDetails(a.steps, symbols, a.tuning.midis, a.capo));
  if (!a.capo) {
    // Probar con cejilla: un desplegable que, la primera vez que se abre,
    // calcula esa afinación con cejilla del 1 al 5 y enseña dentro las tres
    // que más resuenan. Cerrarlo las esconde sin recalcular.
    const det = el("details", { className: "capos" });
    det.append(el("summary", { textContent: "probar con cejilla" }));
    det.addEventListener("toggle", () => {
      if (!det.open || det.dataset.hecho) return;
      det.dataset.hecho = "1";
      const ul = el("ul", { className: "capo-list" });
      ul.append(el("li", { className: "why", textContent: "calculando…" }));
      det.append(ul);
      // El cálculo en el hilo congelaría la animación de apertura: se difiere
      // hasta que el plegado (0.25s) haya terminado.
      setTimeout(() => {
        const capoQueue = tuningArrangements(retuneProg, [1, 2, 3, 4, 5].map(capo => ({ ...a.tuning, capo })));
        ul.replaceChildren(...capoQueue.slice(0, 3).map(retuneCard));
      }, 260);
    });
    li.append(det);
  }
  return li;
}

function renderRetune(progression) {
  const candidates = [...TUNINGS, ...(custom.midis ? [{ ...custom, notes: custom.midis.map(noteName).join(" ") }] : [])];
  const arrangements = tuningArrangements(progression, candidates);
  standardOpen = arrangements.find(a => a.tuning.id === "standard" && !a.capo)?.open ?? null;
  for (const a of arrangements) retuneList.append(retuneCard(a));
}

// ── Mapa de voces: qué notas se quedan y cuáles se mueven ──────────────────
// Va dentro de cada arreglo, plegado, porque es la explicación de por qué ese
// arreglo suena como suena: las mismas notas del diagrama, seguidas de acorde
// en acorde. Una fila por voz, una columna por acorde; la raya entre celdas
// dice que la nota se queda (verde si además es el mismo dedo o la misma
// cuerda al aire), el número cuántos semitonos se mueve. Las cabeceras abren
// cada voicing en el mástil, igual que los nombres del diagrama.
function continuityDetails(steps, names, tuning = TUNINGS[0].midis, capo = 0, label = "mapa de voces") {
  const map = voiceLines(steps, tuning, capo);
  const det = el("details", { className: "voices" });
  det.append(el("summary", { textContent: label }));
  const grid = el("div", { className: "voicegrid" });
  grid.style.setProperty("--cols", steps.length);
  names.forEach((name, k) => {
    const head = markFrets(el("span", { className: "chord head", textContent: name }), steps[k].frets, capo, tuning);
    head.style.gridColumn = k + 1;
    grid.append(head);
  });
  map.lines.forEach((l, r) => {
    l.cells.forEach((c, k) => {
      const span = el("span", { className: "cell" });
      span.style.gridRow = r + 2;
      span.style.gridColumn = k + 1;
      if (c) {
        const kind = c.delta === null ? (k ? "enter" : "start")
          : c.held ? "held" : Math.abs(c.delta) > 4 ? "leap" : "move";
        span.classList.add(kind);
        if (c.still) span.classList.add("still");
        if (c.open) span.classList.add("open");
        if (c.string === steps[k].string) span.classList.add("sung"); // la voz que lleva la línea melódica
        // La primera columna no lleva raya: no hay acorde anterior del que
        // venir, y el hueco vacío que dejaba descolgaba el mapa hacia dentro.
        if (k) {
          const link = el("span", { className: "link" });
          if (c.delta) link.textContent = (c.delta > 0 ? "+" : "−") + Math.abs(c.delta);
          if (kind === "enter") link.textContent = "·";
          span.append(link);
        }
        const where = `${STRINGS[c.string][0]} ${c.open ? "al aire" : `traste ${c.fret + capo}`}`;
        const what = c.still ? "se queda sin tocarla" : c.held ? "la misma nota, en otra cuerda"
          : c.delta !== null ? `${c.delta > 0 ? "sube" : "baja"} ${plural(Math.abs(c.delta), "semitono", "semitonos")}`
          : k ? "voz que entra" : "";
        span.title = `${c.note} · ${where}${what ? ` · ${what}` : ""}`;
        span.append(el("span", { className: "note", textContent: c.note }));
      }
      grid.append(span);
    });
  });
  det.append(grid, legendOf(), el("p", { className: "why", textContent: describeMap(map, steps.length) }));
  return det;
}

// La leyenda del mapa, con los mismos trazos que la rejilla: se lee una vez
// debajo del propio mapa, que es donde surge la duda, no en un manual aparte.
function legendOf() {
  const legend = el("p", { className: "legend" });
  const stroke = (cls, symbol = "") => {
    const s = el("span", { className: `stroke ${cls}` });
    s.append(el("span", { className: "link", textContent: symbol }));
    return s;
  };
  legend.append(
    stroke("held"), " la nota se queda · ",
    stroke("held still"), " y sin tocar el dedo · ",
    stroke("move", "−2"), " baja 2 semitonos · ",
    stroke("enter", "·"), " voz que entra · ° al aire",
  );
  return legend;
}

// La frase de debajo del mapa: lo que se ve, dicho en música y no en tabla.
function describeMap(map, n) {
  const parts = [];
  const whole = map.runs.filter(r => r.length === n);
  const names = rs => [...new Set(rs.map(r => r.note))].join(" y ");
  if (whole.length) parts.push(`${names(whole)} ${whole.length === 1 ? "se queda" : "se quedan"} toda la progresión`);
  // Las rachas más cortas, agrupadas por duración: dos voces con la misma nota
  // (la E de la 1ª y la de la 4ª) se nombran una vez, que el mapa ya las separa.
  const byLength = new Map();
  for (const r of map.runs.filter(r => r.length < n)) byLength.set(r.length, (byLength.get(r.length) ?? new Set()).add(r.note));
  const some = [...byLength].map(([len, notes]) => `${[...notes].join(", ")} ${len} acordes`);
  if (some.length) parts.push(`${whole.length ? "y " : ""}${some.join("; ")}`);
  if (!parts.length) parts.push("ninguna nota dura más de un acorde: todo se mueve");
  const held = map.transitions.reduce((a, t) => a + t.held, 0);
  const paired = map.transitions.reduce((a, t) => a + t.paired, 0);
  const moved = map.transitions.reduce((a, t) => a + t.moved, 0);
  const structural = map.transitions.reduce((a, t) => a + t.structural, 0);
  const tail = `${held} de ${paired} voces se quedan quietas de un acorde al siguiente, ${plural(moved, "semitono", "semitonos")} de movimiento en total`
    + (structural ? ` y ${plural(structural, "voz que entra o sale", "voces que entran o salen")}` : "");
  return `${parts.join(" ")}. ${tail[0].toUpperCase()}${tail.slice(1)}.`;
}

// ── Identificador de acordes: mástil clicable → nombre del acorde ───────────

const board = document.querySelector("#board");
const readout = document.querySelector("#readout");
const voicing = document.querySelector("#voicing");
const picked = [-1, -1, -1, -1, -1, -1]; // formato chords-db: índice 0 = 6ª cuerda
let chosenRoot = null; // la lectura que el usuario ha elegido; si no, manda el ranking
let capo = 0; // cejilla puesta en el mástil: la trae el arreglo de la pestaña de cejilla
let tuning = TUNINGS[0]; // afinación del mástil; solo el analizador sabe de otras

// El selector de afinación: cambia qué nota suena en cada casilla, no qué
// casillas hay marcadas, así que las pulsaciones se quedan y se renombran.
const tuningSel = document.querySelector("#tuning");
const customRow = document.querySelector("#custom-tuning");
for (const t of TUNINGS) {
  tuningSel.append(el("option", { value: t.id, textContent: `${t.notes} · ${t.name}` }));
}
tuningSel.append(el("option", { value: "custom", textContent: "personalizada…" }));

// La afinación propia se edita cuerda a cuerda y sobrevive en localStorage. La
// primera vez parte de la que estuviera puesta: elegir Open G y de ahí retocar
// es justo cómo se inventa una afinación.
const CUSTOM_KEY = "jangle.tuning";
const saved = JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? "null");
const custom = { id: "custom", name: "personalizada", midis: saved ?? null };

function renderCustomRow() {
  customRow.replaceChildren();
  custom.midis.forEach((m, i) => {
    const sel = el("select", { title: `${6 - i}ª cuerda al aire` });
    // Una octava alrededor de la estándar: cada nombre de nota sale una sola vez.
    const base = TUNINGS[0].midis[i];
    for (let midi = base - 7; midi <= base + 4; midi++) {
      sel.append(el("option", { value: midi, textContent: noteName(midi), selected: midi === m }));
    }
    sel.addEventListener("change", () => {
      custom.midis[i] = Number(sel.value);
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom.midis));
      renderIdent();
    });
    customRow.append(sel);
  });
}

tuningSel.addEventListener("change", () => {
  if (tuningSel.value === "custom") {
    custom.midis ??= [...tuning.midis];
    renderCustomRow();
  }
  tuning = TUNINGS.find(t => t.id === tuningSel.value) ?? custom;
  customRow.hidden = tuning !== custom;
  renderIdent();
});

function renderIdent() {
  renderMelodyBoard(); // comparte afinación con este mástil
  const { notes, candidates } = identify(picked, tuning.midis);
  // Si la fundamental elegida ya no suena, se vuelve solo a la lectura mejor valorada.
  const best = candidates.find(c => c.root === chosenRoot) ?? candidates[0];

  // Con la lectura principal, cada cuerda lleva escrito su papel junto al mástil.
  const labels = [];
  if (best) for (const n of notes) labels[n.stringIdx] = degreeShort(best.root, n.note);
  board.innerHTML = fretboardSvg(picked, { labels, root: best?.root ?? null, capo, tuning: tuning.midis });

  voicing.textContent = picked.map(f => (f < 0 ? "×" : f)).join(" ") + (capo ? `  ·  cejilla en ${capo}` : "");
  readout.replaceChildren();

  if (!notes.length) {
    readout.append(p("why", "Marca al menos dos notas distintas para que haya acorde que nombrar."));
    return;
  }
  if (!best) {
    readout.append(
      p("why", "Con una sola nota no hay acorde que nombrar: marca al menos dos distintas."),
      p("why", `Notas de grave a aguda: ${notes.map(n => `${n.note} (${n.string})`).join(", ")}`),
    );
    return;
  }

  // Todas las lecturas siempre debajo del mástil, la activa marcada: son las
  // mismas notas con un nombre por cada fundamental posible, y pulsar otra la
  // vuelve la principal y reetiqueta los grados del mástil.
  const chips = group => {
    const list = el("ul", { className: "others" });
    for (const c of group) {
      const li = el("li", {
        textContent: c.symbol,
        className: c === best ? "active" : "",
        title: `Tomando ${c.root} como fundamental: ${c.degrees.map(d => `${d.note} ${d.degree}`).join(", ")}`,
      });
      li.dataset.root = c.root;
      list.append(li);
    }
    return list;
  };

  readout.append(chips(candidates.filter(c => !c.rootless)));

  // Las lecturas cuya fundamental no suena van aparte y avisando: el cifrado
  // nombra una nota que no está marcada, y leerlo sin saberlo lleva a engaño.
  const rootless = candidates.filter(c => c.rootless);
  if (rootless.length) {
    readout.append(
      el("h3", { textContent: "Sin la fundamental" }),
      p("why hint", "Estas lecturas no tienen su fundamental entre las notas marcadas: la pone el bajo. Es lo corriente cuando no tocas solo, y la guitarra se queda con las notas que definen el acorde."),
      chips(rootless),
    );
  }

  readout.append(
    p("why", best.degrees.map(d => `${d.note}: ${d.degree}`).join(" · ")),
    p("why", `Notas de grave a aguda: ${notes.map(n => `${n.note} (${n.string})`).join(", ")}`),
  );
}

board.addEventListener("click", e => {
  const cell = e.target.closest("[data-string]");
  if (!cell) return;
  const s = Number(cell.dataset.string);
  const f = Number(cell.dataset.fret);
  picked[s] = picked[s] === f ? -1 : f; // volver a pulsar donde ya estaba apaga la cuerda
  renderIdent();
});

// Cualquier acorde escrito en las otras pestañas lleva al analizador con su
// primera posición ya marcada en el mástil.
document.addEventListener("click", e => {
  const source = e.target.closest("[data-load], [data-frets]");
  if (!source) return;
  // Los arreglos de Cejilla y Afinaciones traen su propia digitación —la que
  // hace la línea, la que deja cuerdas al aire—, así que se carga esa y no la
  // primera que tenga la BD para ese acorde, con su cejilla si la lleva.
  const position = source.dataset.frets ? null : loadablePosition(source.dataset.load);
  const frets = source.dataset.frets ? source.dataset.frets.split(",").map(Number)
    : position ? absoluteFrets(position)
    : [];
  if (frets.length !== 6) return;
  picked.splice(0, 6, ...frets);
  capo = Number(source.dataset.capo ?? 0);
  chosenRoot = source.dataset.root ?? null;
  // Las digitaciones de las otras pestañas vienen de chords-db (estándar),
  // salvo las de Afinaciones, que traen la suya en data-midis: el mástil se
  // pone en esa afinación para que los trastes suenen a lo que dice la tarjeta.
  const midis = source.dataset.midis ? source.dataset.midis.split(",").map(Number) : TUNINGS[0].midis;
  tuning = TUNINGS.find(t => t.midis.join() === midis.join()) ?? custom;
  if (tuning === custom) {
    custom.midis = midis;
    renderCustomRow();
  }
  tuningSel.value = tuning.id;
  customRow.hidden = tuning !== custom;
  renderIdent();
});

// Elegir otra lectura reetiqueta el mástil con los grados desde esa fundamental.
readout.addEventListener("click", e => {
  const chip = e.target.closest("[data-root]");
  if (!chip) return;
  chosenRoot = chip.dataset.root;
  renderIdent();
});

document.querySelector("#clear").addEventListener("click", () => {
  picked.fill(-1);
  capo = 0;
  chosenRoot = null;
  renderIdent();
});

// ── Pestaña "Melodía": una voz externa, nota a nota ─────────────────────────
// Lo que se guarda y cómo se edita está en melody.js; aquí solo se pinta y se
// traducen los gestos. Sin nota seleccionada, el mástil añade al final; con una
// seleccionada, la cambia. Es el único modo que hay, y la frase de encima del
// mástil dice siempre en cuál se está.

const melodyLine = document.querySelector("#melody-line");
const melodyFillChords = document.querySelector("#melody-fill-chords");
const melodyBoard = document.querySelector("#melody-board");
const melodyEdit = document.querySelector("#melody-edit");
const melodyHint = document.querySelector("#melody-hint");
const melodyStatus = document.querySelector("#melody-status");
const melodyText = document.querySelector("#melody-text");
const melodyPitch = document.querySelector("#melody-pitch");
const melodyDuration = document.querySelector("#melody-duration");
const melodyLeft = document.querySelector("#melody-left");
const melodyRight = document.querySelector("#melody-right");
const melodyUndo = document.querySelector("#melody-undo");
const melodyClear = document.querySelector("#melody-clear");
const melodyKey = document.querySelector("#melody-key");
const melodyChords = document.querySelector("#melody-chords");
const melodyBass = document.querySelector("#melody-bass");

const melodyMode = document.querySelector("#melody-mode");
const melodyRest = document.querySelector("#melody-rest");
const melodyMeter = document.querySelector("#melody-meter");
const melodyFill = document.querySelector("#melody-fill");
const figures = first => [el("option", { value: "", textContent: first }), ...FIGURES.map(f => el("option", { value: f.beats, textContent: f.name }))];
melodyDuration.append(...figures("sin decir"));
melodyRest.append(...figures("ninguno"));
melodyFill.append(...figures("elige una figura"));
melodyMeter.append(el("option", { value: "", textContent: "sin decir" }), ...METERS.map(m => el("option", { value: m, textContent: m })));
// Una duración que no esté en la lista (escrita como número) se añade.
const setFigure = (select, beats) => {
  if (beats && ![...select.options].some(o => Number(o.value) === beats)) select.append(el("option", { value: beats, textContent: figureName(beats) }));
  select.value = beats || "";
};

// Un centro tonal puede no tener modo: decir «gira sobre D» ya es bastante.
melodyKey.append(el("option", { value: "", textContent: "sin decir" }), ...NOTES.map(n => el("option", { value: n, textContent: n })));
melodyMode.append(el("option", { value: "", textContent: "sin decir" }),
  ...["major", "dorian", "phrygian", "lydian", "mixolydian", "minor", "locrian"].map(id => {
    const m = MODES.find(x => x.id === id);
    return el("option", { value: id, textContent: m.also ? `${m.also} (${m.name})` : m.name });
  }));

let piece = readPiece();
let melodySel = null; // índice de la nota que se está cambiando
let melodyPast = []; // piezas anteriores, para deshacer
const chordsThen = new WeakMap(); // y qué acordes tenía cada una, por si el cambio se llevó alguno
const edits = []; // en qué orden se ha cambiado la melodía o las voces, para deshacer desde el arreglo

// Todo cambio pasa por aquí: se guarda, se puede deshacer y se repinta.
function setPiece(next, sel = melodySel, past = [...melodyPast, piece]) {
  if (next === piece) return;
  const before = { line: piece.melody, fragments: fragmentsNow() };
  if (past.length > melodyPast.length) edits.push("melody");
  melodyPast = past;
  chordsThen.set(piece, harmony.choices);
  piece = next;
  if (before.line !== piece.melody) {
    const after = { line: piece.melody, fragments: fragmentsNow() };
    harmony.choices = carryChoices(harmony.choices, before, after);
    harmony.base = carryChoices(harmony.base, before, after);
    // Al deshacer, un trozo que vuelve trae el acorde que tenía, no el del vecino que lo había absorbido.
    const then = chordsThen.get(piece), still = new Set(before.fragments.map(f => f.id));
    if (then) for (const f of after.fragments) if (!still.has(f.id) && then[f.id]) harmony.choices[f.id] = then[f.id];
    saveHarmony();
  }
  melodySel = sel !== null && sel < piece.melody.notes.length ? sel : null;
  if (melodySel === null && pick?.who === "melody") pick = null;
  melodyStatus.textContent = "";
  try { writePiece(piece); } catch (err) { melodyStatus.textContent = err.message; }
  renderMelody();
}
function setMelody(line, sel) {
  if (line !== piece.melody) setPiece({ ...piece, melody: line }, sel);
}
// Lo tecleado puede no entenderse: se dice y se deja escrito para corregirlo.
function typed(change) {
  try { change(); return true; } catch (err) { melodyStatus.textContent = err.message; return false; }
}
function selectNote(i) {
  melodySel = i;
  melodyStatus.textContent = "";
  if (i === null && pick?.who === "melody") pick = null;
  if (i !== null && now) pick = { who: "melody", at: now.score.events.find(e => e.who === "melody" && e.index === i).start };
  paintMelody();
  if (now) syncPick();
  melodyLine.querySelector('.note[aria-pressed="true"]')?.focus();
}

function renderMelody() {
  paintMelody();
  renderHarmony();
}
// Solo la secuencia, su editor y su mástil: elegir otra nota no cambia el arreglo.
function paintMelody() {
  const { notes } = piece.melody;
  const top = Math.max(...notes.map(n => n.midi));
  const span = top - Math.min(...notes.map(n => n.midi));
  // Una línea muy abierta se comprime para no pasar de unas seis alturas.
  melodyLine.style.setProperty("--semitone", `${Math.min(0.35, 6 / (span || 1))}rem`);
  melodyLine.replaceChildren(...notes.map((n, i) => {
    const li = el("li", { draggable: true });
    li.dataset.i = i;
    li.style.setProperty("--drop", top - n.midi);
    const step = i ? n.midi - notes[i - 1].midi : null;
    const btn = el("button", { type: "button", className: "note", textContent: n.name, title: `${i + 1}ª nota · pulsa para cambiarla, arrastra para moverla` });
    btn.setAttribute("aria-pressed", i === melodySel);
    btn.append(el("small", {
      textContent: [
        step === null ? "" : step ? `${step > 0 ? "+" : "−"}${Math.abs(step)}` : "=",
        n.rest && `-:${figureCode(n.rest)}`, n.duration !== null && figureCode(n.duration),
      ].filter(Boolean).join(" · ") || "·",
    }));
    li.append(el("button", { type: "button", className: "change" }), btn);
    return li;
  }));
  paintChanges();

  const note = notes[melodySel];
  melodyEdit.hidden = !note;
  if (note) {
    melodyPitch.value = note.name;
    setFigure(melodyDuration, note.duration);
    setFigure(melodyRest, note.rest);
    melodyLeft.disabled = melodySel === 0;
    melodyRight.disabled = melodySel === notes.length - 1;
  }
  melodyUndo.disabled = !melodyPast.length;
  melodyClear.disabled = !notes.length;
  melodyKey.value = piece.key ? noteName(keyOf(piece).tonic) : "";
  melodyMode.value = piece.key?.mode ?? "";
  melodyMode.disabled = !piece.key;
  melodyMeter.value = meterText(piece.meter);
  melodyFill.parentElement.hidden = !notes.length || rhythmOf(piece.melody) === "all";
  melodyFill.value = "";
  melodyChords.value = piece.chords?.map(c => c.symbol).join(" ") ?? "";
  melodyBass.value = piece.bass ? lineText(piece.bass) : "";
  renderMelodyBoard();
}

// Llena, la posición elegida. A trazos, una nota escrita sin decir dónde: se
// enseña en su traste más bajo. De la seleccionada salen además, apagados, los
// otros sitios donde está esa misma altura; pulsar uno la lleva allí.
// Encima de cada nota, si ahí empieza un acorde y cuál es. Lo decide fragmentsOf, así que
// se ven igual los cambios propuestos y los puestos a mano; una nota que atraviesa varios los enseña todos.
function paintChanges() {
  const fragments = fragmentsNow();
  [...melodyLine.children].forEach((li, i) => {
    const here = fragments.filter(f => f.start === i), starts = here.some(f => !f.offset);
    const names = here.map(f => { const c = chosenFor(f); return c ? describe(c.symbol, c.frets, f, tuning.midis)?.symbol ?? "acorde" : "+ acorde"; });
    const empty = starts && !chosenFor(here[0]);
    const b = li.querySelector(".change"), { name } = piece.melody.notes[i];
    b.textContent = [...(starts ? [] : ["–"]), ...names].join(" › ");
    b.setAttribute("aria-pressed", starts);
    b.classList.toggle("empty", empty);
    b.setAttribute("aria-label", `Acorde nuevo en la ${i + 1}ª nota, ${name}: ${b.textContent}`);
    b.disabled = !i && !empty; // el primero siempre empieza ahí
    b.title = empty ? `Poner un acorde en ${name}` : !i ? "Aquí empieza el primer acorde" : starts ? `Quitar el cambio: ${name} seguirá con el acorde anterior` : `Cambiar de acorde en ${name}`;
  });
  const missing = fragments.filter(f => !chosenFor(f)).length;
  melodyFillChords.hidden = !missing;
  melodyFillChords.textContent = missing === fragments.length ? "poner acorde en todos" : `poner acorde en ${missing === 1 ? "el que falta" : `los ${missing} que faltan`}`;
}
function renderMelodyBoard() {
  const { notes } = piece.melody;
  const { midis } = tuning;
  if (harmonyTuning !== midis.join()) renderHarmony(); // otras cuerdas, otras digitaciones
  const marks = new Map();
  notes.forEach((n, i) => {
    const placed = placedAt(n, midis);
    const at = placed ?? positionsOf(n.midi, midis)[0];
    if (!at) return;
    const id = `${at.string},${at.fret}`;
    const m = marks.get(id) ?? { ...at, orders: [], loose: true, selected: false };
    m.orders.push(i + 1);
    if (placed) m.loose = false;
    if (i === melodySel) m.selected = true;
    marks.set(id, m);
  });
  const sel = notes[melodySel];
  const ghosts = !sel ? [] : positionsOf(sel.midi, midis)
    .filter(at => !marks.has(`${at.string},${at.fret}`))
    .map(at => ({ ...at, cls: "ghost" }));
  melodyBoard.innerHTML = fretboardSvg([], {
    tuning: midis,
    marks: [...ghosts, ...[...marks.values()].map(m => ({
      ...m,
      cls: `${m.loose ? "loose" : "placed"}${m.selected ? " selected" : ""}`,
      tag: m.orders.length > 2 ? `${m.orders[0]}·${m.orders[1]}…` : m.orders.join("·"),
    }))],
  });

  const where = `Mástil en ${tuning.name}`;
  if (!sel) {
    const outside = notes.filter(n => !positionsOf(n.midi, midis).length).length;
    melodyHint.textContent = `${where}: cada traste que pulses se añade al final. Pulsa una nota de la secuencia para cambiarla.`
      + (outside ? ` ${plural(outside, "nota no cabe", "notas no caben")} en este mástil y solo se ${outside === 1 ? "ve" : "ven"} en la secuencia.` : "");
    return;
  }
  const at = placedAt(sel, midis);
  const { start } = timeline(piece.melody)[melodySel];
  const place = at ? `en la ${STRINGS[at.string][0]}, ${at.fret ? `traste ${at.fret}` : "al aire"}`
    : positionsOf(sel.midi, midis).length ? "sin sitio elegido en el mástil" : "fuera de este mástil";
  melodyHint.textContent = `Cambiando la ${melodySel + 1}ª nota: ${sel.name}, ${place}`
    + `${start === null || sel.duration === null ? "" : `, desde ${whereText(start, piece.meter)}`}. `
    + `Pulsa otro traste para llevarla allí. ${where}.`;
}

melodyBoard.addEventListener("click", e => {
  const cell = e.target.closest("[data-string]");
  if (!cell) return;
  const position = { string: Number(cell.dataset.string), fret: Number(cell.dataset.fret) };
  const midi = tuning.midis[position.string] + position.fret;
  const old = piece.melody.notes[melodySel];
  if (!old) return setMelody(insertNotes(piece.melody, [makeNote(midi, { position })]));
  // La misma altura en otro sitio conserva cómo estaba escrita.
  const name = old.midi === midi ? old.name : undefined;
  setMelody(setPitch(piece.melody, melodySel, makeNote(midi, { name, position })));
});

document.querySelector("#melody-form").addEventListener("submit", e => {
  e.preventDefault();
  if (!melodyText.value.trim()) return;
  if (typed(() => setMelody(insertNotes(piece.melody, parseNotes(melodyText.value)), null))) melodyText.value = "";
});

melodyLine.addEventListener("click", e => {
  const li = e.target.closest("li"), change = e.target.closest(".change");
  if (change) {
    // Donde no hay acorde se pone uno, para que se vea y se oiga en el arreglo; donde lo hay, se
    // quita el cambio y sigue el de antes. Abajo queda abierto el que ahora lleva esa nota.
    const i = Number(li.dataset.i), empty = change.classList.contains("empty"), put = empty || change.ariaPressed !== "true";
    const at = line => fragmentsOf(line, { ...harmony.opt, meter: piece.meter }).findIndex(f => f.notes.some(n => n.index === i));
    const next = empty ? piece.melody : setChange(piece.melody, i, put);
    harmonySel = at(next);
    setMelody(next);
    if (put) putChords([harmonySel]);
    melodyLine.children[i].querySelector(".change").focus();
    return;
  }
  if (li) selectNote(Number(li.dataset.i) === melodySel ? null : Number(li.dataset.i));
});
melodyFillChords.addEventListener("click", () => {
  putChords(fragmentsNow().flatMap((f, k) => (chosenFor(f) ? [] : [k])));
});
// Poner en esos fragmentos la mejor propuesta con los mandos y los vecinos que haya. Es un
// punto de partida como otro: se cambia abajo.
function putChords(ks) {
  const fragments = fragmentsNow(), { lenders } = harmony.opt;
  const key = { ...keyOf(piece), ...(lenders && { lenders }) };
  // Si está todo por hacer se busca la melodía entera de una vez, que encadena mejor que ir uno a uno.
  const path = ks.length > 1 && ks.length === fragments.length ? pathFor(fragments, key, harmony.opt, tuning.midis) : [];
  for (const k of ks) {
    const chosen = fragments.map((f, i) => (i === k ? null : chosenFor(f)));
    const v = path[k] ?? chordFor(fragments, k, chosen, key, harmony.opt, tuning.midis);
    if (v) choose(fragments[k], v.symbol, v.frets);
    else melodyStatus.textContent = "No sale ningún acorde ahí en esta afinación: prueba con otros mandos en Armonizar.";
  }
  if (now?.score.chords[ks[0]] && ks.length === 1) pick = { who: null, at: now.score.chords[ks[0]].start };
  harmonyPicked();
}
let dragged = null;
const dropTarget = e => (dragged === null ? null : e.target.closest("#melody-line li"));
melodyLine.addEventListener("dragstart", e => {
  dragged = Number(e.target.closest("li").dataset.i);
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", piece.melody.notes[dragged].name); // Firefox lo exige
});
melodyLine.addEventListener("dragover", e => {
  const li = dropTarget(e);
  if (!li) return;
  e.preventDefault();
  for (const x of melodyLine.children) x.classList.toggle("over", x === li);
});
melodyLine.addEventListener("drop", e => {
  const li = dropTarget(e);
  if (!li) return;
  e.preventDefault();
  setMelody(moveNote(piece.melody, dragged, Number(li.dataset.i)), null);
});
melodyLine.addEventListener("dragend", () => {
  dragged = null;
  for (const x of melodyLine.children) x.classList.remove("over");
});

melodyEdit.addEventListener("click", e => {
  const shift = e.target.closest("[data-shift]");
  if (shift) setMelody(shiftNote(piece.melody, melodySel, Number(shift.dataset.shift), tuning.midis));
});
melodyPitch.addEventListener("change", () =>
  typed(() => setMelody(setPitch(piece.melody, melodySel, parseNote(melodyPitch.value)))));
melodyDuration.addEventListener("change", () =>
  setMelody(setDuration(piece.melody, melodySel, melodyDuration.value ? Number(melodyDuration.value) : null)));
melodyRest.addEventListener("change", () => setMelody(setRest(piece.melody, melodySel, Number(melodyRest.value))));
melodyMeter.addEventListener("change", () => setPiece({ ...piece, meter: meterOf(melodyMeter.value) }));
melodyFill.addEventListener("change", () => melodyFill.value && setMelody(fillDurations(piece.melody, Number(melodyFill.value))));
melodyLeft.addEventListener("click", () => setMelody(moveNote(piece.melody, melodySel, melodySel - 1), melodySel - 1));
melodyRight.addEventListener("click", () => setMelody(moveNote(piece.melody, melodySel, melodySel + 1), melodySel + 1));
document.querySelector("#melody-repeat").addEventListener("click", () =>
  setMelody(insertNotes(piece.melody, [piece.melody.notes[melodySel]], melodySel + 1), melodySel + 1));
document.querySelector("#melody-remove").addEventListener("click", () => setMelody(removeNote(piece.melody, melodySel), null));
document.querySelector("#melody-done").addEventListener("click", () => selectNote(null));
const forget = kind => { const i = edits.lastIndexOf(kind); if (i >= 0) edits.splice(i, 1); };
const undoMelody = (sel = null) => { forget("melody"); setPiece(melodyPast.at(-1), sel, melodyPast.slice(0, -1)); };
melodyUndo.addEventListener("click", () => undoMelody());
// Vaciar quita las notas, no el contexto; y se puede deshacer.
melodyClear.addEventListener("click", () => setMelody(emptyPiece().melody, null));

for (const select of [melodyKey, melodyMode]) {
  select.addEventListener("change", () => setPiece({ ...piece, key: melodyKey.value ? { tonic: melodyKey.value, mode: melodyMode.value || null } : null }));
}
const setChords = text => typed(() => {
  const chords = parseProgression(text).map(c => ({ symbol: c.symbol, duration: null }));
  setPiece({ ...piece, chords: chords.length ? chords : null });
});
melodyChords.addEventListener("change", () => setChords(melodyChords.value));
document.querySelector("#melody-chords-use").addEventListener("click", () => {
  if (input.value.trim()) setChords(input.value);
  else melodyStatus.textContent = "No hay ninguna progresión escrita arriba.";
});
melodyBass.addEventListener("change", () => typed(() => {
  const notes = parseNotes(melodyBass.value);
  setPiece({ ...piece, bass: notes.length ? { notes } : null });
}));

// ── Armonizar: qué puede tocar la guitarra con esa voz ──────────────────────
// Las propuestas, sus costes y cómo se nombran salen de harmonize.js. Se trabaja
// un fragmento cada vez, para comparar unas pocas posibilidades y no recorrer una
// lista; debajo van recorridos enteros, uno por enfoque.

const harmonyBox = document.querySelector("#harmony");
const harmonyKey = document.querySelector("#harmony-key");
const harmonyApproaches = document.querySelector("#harmony-approaches");
const harmonyWhy = document.querySelector("#harmony-why");
const harmonyFragments = document.querySelector("#harmony-fragments");
const harmonySend = document.querySelector("#harmony-send");
const harmonyDetail = document.querySelector("#harmony-detail");
const harmonyProposals = document.querySelector("#harmony-proposals");
const harmonyMore = document.querySelector("#harmony-more");
const harmonyChosen = document.querySelector("#harmony-chosen");
const harmonyBoard = document.querySelector("#harmony-board");
const harmonyFacts = document.querySelector("#harmony-facts");
const harmonyPaths = document.querySelector("#harmony-paths");
const harmonyKnobs = document.querySelector("#harmony-knobs");
const melodyTab = document.querySelector("#tab-melody");
harmonyKnobs.querySelector('[name="register"]').append(...REGISTERS.map(r => el("option", { value: r.id, textContent: r.name })));

const harmony = readHarmony();
let harmonySel = 0; // fragmento abierto
let harmonyShown = 6; // cuántas propuestas se enseñan
let harmonyTuning = null; // afinación de lo pintado
let harmonyRun = 0; // para abandonar un cálculo cuando llega otro

const saveHarmony = () => {
  try { writeHarmony(harmony); } catch (err) { melodyStatus.textContent = err.message; }
};
// Lo elegido para un fragmento, si es de esta afinación: en otra suena otra cosa.
const chosenFor = f => {
  const c = harmony.choices[f.id];
  return c && c.tuning.join() === tuning.midis.join() ? c : null;
};
// Elegir una propuesta la pone y la recuerda como punto de partida (`base`), para poder
// comparar y volver después de conducir o retocar.
const choose = (f, symbol, frets) => {
  const c = { symbol, frets: [...frets], tuning: [...tuning.midis], seats: null, locked: [], shift: null };
  harmony.choices[f.id] = c;
  harmony.base[f.id] = c;
  voicesPast = []; // deshacer es de las voces: no debe llevarse un acorde recién elegido
};
const approachOf = opt => APPROACHES.find(a => Object.entries(a.w).every(([k, v]) => opt[k] === v));

const KEY_SOURCES = {
  given: "",
  mode: " No has dicho el modo: es el que mejor va con las notas.",
  chords: " Lo deduzco de los acordes del contexto; si es otro, dilo ahí.",
  melody: " Lo deduzco de las notas; si es otro, dilo en el contexto armónico.",
};

const fragmentsNow = () => fragmentsOf(piece.melody, { ...harmony.opt, meter: piece.meter });
// De qué depende una búsqueda, por parte de la melodía: las notas y cuánto se nota cada trozo.
const fragmentsKey = fragments => fragments.map(f => [f.id, f.stress]);

// Todo se recalcula de una vez. Con la pestaña cerrada no se gasta nada: al abrirla
// se pinta (harmonyTuning a null hace de «pendiente»). Con `what` a "below", el arreglo ya
// está pintado y solo se abre lo mismo en lo demás.
function renderHarmony(what) {
  const run = ++harmonyRun;
  const { notes } = piece.melody;
  harmonyBox.hidden = !notes.length;
  scoreBox.hidden = transport.hidden = !notes.length;
  if (!notes.length) { player.stop(); now = null; setWide(false); }
  if (!notes.length || !melodyTab.checked) { harmonyTuning = melodyTab.checked ? tuning.midis.join() : null; return; }
  harmonyTuning = tuning.midis.join();
  const { opt } = harmony;
  const key = { ...keyOf(piece), ...(opt.lenders && { lenders: opt.lenders }) };
  const fragments = fragmentsNow();
  harmonySel = Math.min(harmonySel, fragments.length - 1);

  harmonyKey.textContent = `Alrededor de ${keyName(key)}.${KEY_SOURCES[key.source]}`;
  const approach = approachOf(opt);
  harmonyApproaches.replaceChildren(...APPROACHES.map(a => {
    const b = el("button", { type: "button", textContent: a.name });
    b.setAttribute("aria-pressed", a === approach);
    b.addEventListener("click", () => { Object.assign(opt, a.w); harmonyChanged(); });
    return b;
  }));
  harmonyWhy.textContent = approach?.why ?? "A tu manera, con los mandos de abajo.";
  for (const c of harmonyKnobs.elements) {
    if (c.type === "range") c.value = opt[c.name] * 100;
    else if (c.type === "checkbox") c.checked = opt[c.name];
    else if (c.name) c.value = opt[c.name];
  }

  paintChanges();
  // Lo elegido, sea como sea que se haya montado, también se puede llevar.
  const picked = fragments.map(chosenFor), empty = picked.filter(c => !c).length;
  harmonySend.hidden = empty === picked.length;
  if (!harmonySend.hidden) {
    const [send, answer] = sendParts("lo elegido", picked, fragments);
    const row = p("cuts", "Lo elegido: ");
    row.append(send, empty ? ` ${plural(empty, "fragmento sin acorde se salta", "fragmentos sin acorde se saltan")}.` : "");
    harmonySend.replaceChildren(row, answer);
  }

  harmonyFragments.replaceChildren(...fragments.map((f, i) => {
    const c = chosenFor(f);
    const d = c && describe(c.symbol, c.frets, f, tuning.midis);
    const b = el("button", { type: "button" });
    b.setAttribute("aria-pressed", i === harmonySel);
    b.append(el("strong", { textContent: f.notes.map(n => (n.held ? `(${n.name})` : n.name)).join(" "), title: f.offset ? "La nota ya venía sonando" : "" }));
    if (f.duration) b.append(el("small", { textContent: figureName(f.duration) }));
    if (d) {
      const svg = el("span", { innerHTML: compactSvg(d) });
      b.append(svg, el("span", { textContent: d.symbol }), el("small", { textContent: `suena ${d.joint}` }));
    } else b.append(el("small", { textContent: "sin acorde" }));
    b.addEventListener("click", () => { if (now) pick = { who: null, at: now.score.chords[i].start }; harmonySel = i; harmonyShown = 6; renderHarmony(); harmonyFragments.children[i]?.focus(); });
    return b;
  }));

  renderModes(fragments, key);
  renderFragment(fragments, key);
  if (what !== "below") renderScore(fragments, key);
  renderExplore(fragments, key);
  renderVoices(fragments, key);

  // Los recorridos tardan más: se pintan de uno en uno, cediendo el hilo, y solo si
  // ha cambiado algo de lo que dependen (elegir un acorde no los cambia).
  const about = JSON.stringify([fragmentsKey(fragments), key, opt, harmonyTuning]);
  if (harmonyPaths.dataset.about === about) return;
  pathsNow = [];
  delete harmonyPaths.dataset.about;
  harmonyPaths.replaceChildren(p("why", "Buscando recorridos…"));
  const plans = [...APPROACHES.map(a => ({ name: a.name, opt: { ...opt, ...a.w } })), ...(approach ? [] : [{ name: "Con tus mandos", opt }])];
  const cards = [];
  const next = () => {
    if (run !== harmonyRun) return;
    const plan = plans[cards.length];
    if (!plan) { harmonyPaths.dataset.about = about; return; }
    const path = pathFor(fragments, key, plan.opt, tuning.midis);
    cards.push(pathCard(plan.name, fragments, path));
    if (path.length === fragments.length) pathsNow.push({ name: `Recorrido: ${plan.name.toLowerCase()}`, steps: path.map(v => ({ symbol: v.symbol, frets: v.frets })) });
    harmonyPaths.replaceChildren(...cards);
    if (cards.length === plans.length) fillVersions();
    setTimeout(next, 0);
  };
  setTimeout(next, laterFor(harmonyPaths));
}
// Lo que se busca solo para tenerlo a mano espera a que se deje de tocar, si no está a la vista.
const laterFor = box => {
  const { top, bottom, height } = box.getBoundingClientRect();
  return height && bottom > 0 && top < innerHeight ? 0 : 500;
};

// El diagrama pequeño dibuja cuatro trastes; una forma retocada a mano puede
// abrirse más, y entonces mejor sin él que con notas fuera.
const compactSvg = d => (Math.max(...d.position.frets) > 4 ? "" : shapeSvg(d.position));

function harmonyChanged() {
  saveHarmony();
  harmonyShown = 6;
  renderHarmony();
}

function renderFragment(fragments, key) {
  const f = fragments[harmonySel];
  const midis = tuning.midis;
  const tonic = noteName(key.tonic);
  harmonyDetail.replaceChildren(el("p", {
    className: "why",
    textContent: f.notes.map(n => `${n.name}: ${n.midi % 12 === key.tonic ? "el centro" : `${degreeName(tonic, noteName(n.midi))} del centro`}, ${n.held ? "sigue sonando" : ROLES[n.role]}`).join(" · "),
  }));
  // Dónde cambia el acorde lo propone la línea, pero lo decide quien la escribe.
  const cuts = el("p", { className: "cuts" });
  const cut = (text, i, change) => {
    const b = el("button", { type: "button", className: "apply", textContent: text });
    b.addEventListener("click", () => setMelody(setChange(piece.melody, i, change)));
    cuts.append(b);
  };
  if (f.offset) cuts.append(button("juntar con el anterior", "La nota sigue sonando sobre el mismo acorde", () => setMelody(toggleSplit(piece.melody, f.start, f.offset))));
  else if (harmonySel) cut("juntar con el anterior", f.start, false);
  for (const n of f.notes.slice(1)) cut(`acorde nuevo en ${n.name}`, n.index, true);
  // Y sin esperar a que cambie la nota, si se sabe cuánto dura.
  const last = f.notes.at(-1), whole = timeline(piece.melody)[last.index];
  if (whole.start !== null && whole.duration > 0.25) {
    const grain = whole.duration > 1 ? 0.5 : 0.25;
    const inside = el("select", { title: "La nota atraviesa el cambio de acorde" });
    inside.append(el("option", { value: "", textContent: `cambiar mientras suena ${last.name}…` }));
    for (let t = grain; t < whole.duration; t += grain) {
      inside.append(el("option", { value: t, textContent: `${last.splits.includes(t) ? "quitar el del" : "en el"} ${whereText(whole.start + t, piece.meter)}` }));
    }
    inside.addEventListener("change", () => setMelody(toggleSplit(piece.melody, last.index, Number(inside.value))));
    cuts.append(" ", inside);
  }
  if (cuts.childNodes.length) harmonyDetail.append(cuts);

  const voicingAt = i => {
    const c = fragments[i] && chosenFor(fragments[i]);
    return c && voicingOf(c.symbol, c.frets, midis);
  };
  const around = { prev: voicingAt(harmonySel - 1), next: voicingAt(harmonySel + 1) };
  const list = proposeFor(f, key, harmony.opt, midis, around, harmonyShown);
  harmonyProposals.replaceChildren(...list.map(c => proposalCard(c, f, key)));
  harmonyMore.hidden = harmonyShown > 6 || list.length < harmonyShown;

  const chosen = chosenFor(f);
  harmonyChosen.hidden = !chosen;
  if (!chosen) return;
  const d = describe(chosen.symbol, chosen.frets, f, midis);
  const voice = positionsOf(f.main.midi, midis).find(at => chosen.frets[at.string] !== at.fret);
  const labels = [];
  chosen.frets.forEach((fret, s) => { if (fret >= 0) labels[s] = degreeShort(noteName(f.main.midi), noteName(midis[s] + fret)); });
  harmonyBoard.innerHTML = fretboardSvg(chosen.frets, {
    tuning: midis, labels, marks: voice ? [{ ...voice, cls: "voice" }] : [],
  });
  harmonyFacts.replaceChildren(...(d ? [p("why", capital(natureText(underOf(chosen, midis) ?? structureOf(d.symbol), key))), ...factsOf(d, f)] : []));
}

// Qué es cada nota de la guitarra vista desde la melodía, y lo que conviene saber
// antes de tocarlo. Son hechos, no una nota: un roce puede ser lo que buscas.
function factsOf(d, f) {
  const rel = el("p", { className: "relations" });
  const seen = new Set();
  for (const r of d.facts.relations) {
    if (seen.has(r.note + r.kind)) continue;
    seen.add(r.note + r.kind);
    rel.append(el("span", { className: r.kind, textContent: `${r.note} ${r.degree}`, title: `${r.note} respecto a ${f.main.name}, la melodía` }), " ");
  }
  const melodyNote = noteName(f.main.midi);
  const lost = d.missing.filter(n => n !== melodyNote);
  const rubs = [...new Set(d.facts.relations.filter(r => r.kind === "rub").map(r => r.note))];
  const facts = [
    d.missing.includes(melodyNote) && `${melodyNote} lo pone la melodía`,
    lost.length && `sin ${lost.join(" ni ")}`,
    d.inversion && `${d.inversion} en el bajo`,
    rubs.length && `${rubs.join(" y ")} roza con ${f.main.name}`,
    ...new Set(d.passingRubs.map(r => `${r.note} roza al pasar por ${r.melody}`)),
    d.facts.unison && "una cuerda da la misma altura que la melodía",
    d.facts.above && `${plural(d.facts.above, "nota", "notas")} por encima de la melodía`,
  ].filter(Boolean);
  const out = [rel];
  if (facts.length) out.push(p("why", `${facts.join(" · ")}.`));
  return out;
}

const jointText = (d, f) => `con ${f.main.name} suena ${d.joint}`;

const capital = text => `${text[0].toUpperCase()}${text.slice(1)}.`;

function proposalCard(c, f, key) {
  const li = el("li");
  let k = 0;
  const draw = () => {
    const v = c.voicings[k];
    const d = describe(v.symbol, v.frets, f, tuning.midis);
    const name = markFrets(el("span", { className: "chord", textContent: d.symbol }), v.frets, 0, tuning.midis);
    name.dataset.root = noteName(c.structure.root);
    const head = el("p", { className: "head" });
    head.append(name, " ", el("small", { textContent: jointText(d, f) }));
    const body = el("div", { className: "body" });
    const text = el("div");
    text.append(p("why", capital(natureText(c.structure, key))), ...factsOf(d, f));
    body.append(el("span", { className: "shape", innerHTML: shapeSvg(v.position) }), text);
    const actions = el("p", { className: "cuts" });
    const use = el("button", { type: "button", className: "apply", textContent: "elegir", title: `Poner ${d.symbol} con ${f.notes.map(n => n.name).join(" ")}` });
    use.addEventListener("click", () => { choose(f, v.symbol, v.frets); harmonyPicked(); });
    actions.append(use);
    if (c.voicings.length > 1) {
      const other = el("button", { type: "button", className: "apply", textContent: `otra digitación (${k + 1} de ${c.voicings.length})` });
      other.addEventListener("click", () => { k = (k + 1) % c.voicings.length; draw(); li.querySelector(".cuts button:last-child").focus(); });
      actions.append(other);
    }
    li.replaceChildren(head, body, actions);
  };
  draw();
  return li;
}

function harmonyPicked() {
  preview = null;
  saveHarmony();
  renderHarmony();
}

// Llevarse una armonización al campo de arriba, por el mismo camino que «usar estos
// acordes». Si allí hay otra progresión se enseña y se pregunta antes de cambiarla: en el
// móvil el campo no está a la vista desde aquí abajo. Devuelve el botón y el sitio donde contesta.
const LEADS = [["tab-capo", "Cejilla"], ["tab-subs", "Sustituciones"], ["tab-retune", "Afinaciones"]];
function sendParts(name, steps, fragments) {
  const own = progressionOf(steps, fragments, tuning.midis);
  // Al pulsar y no antes: los diagramas pueden no haber llegado todavía.
  const has = symbol => !db || playablePositions(db, symbol, 1).length > 0;
  const ready = () => own.map(s => drawableFor(s, now.key, has));
  const answer = p("why sent", "");
  answer.setAttribute("role", "status");
  const send = () => {
    const symbols = ready(), text = symbols.join(" ");
    useProgression(symbols, null, `De tu melodía · ${name} · alrededor de ${keyName(now.key)}`);
    const swapped = [...new Set(own.flatMap((s, i) => (s === symbols[i] ? [] : [`${s} va como ${symbols[i]}`])))];
    answer.replaceChildren(`Ya es tu progresión: ${text}. Seguir en `, ...LEADS.flatMap(([id, label]) => [button(label, `Abrir ${label} con esta progresión`, () => {
      const tab = document.querySelector(`#${id}`);
      tab.checked = true;
      tab.dispatchEvent(new Event("change", { bubbles: true }));
      scrollTo(0, 0);
    }), " "]));
    if (swapped.length) answer.append(`${swapped.join(", ")}: Cejilla no tiene diagrama del original.`);
    answer.querySelector("button").focus({ preventScroll: true });
  };
  const ask = button("Enviar a progresión", `Poner ${own.join(" ")} en la progresión de arriba`, () => {
    const text = ready().join(" ");
    const there = input.value.trim().split(/[\s|,]+/).join(" ");
    if (!there || there === text) { send(); return; }
    answer.replaceChildren(`Ahora tienes ${there}. `, button("cambiarla", `Poner ${text} en su lugar`, send), " ",
      button("dejarla", "No tocar la progresión de arriba", () => { answer.replaceChildren(); ask.focus(); }));
    answer.querySelector("button").focus({ preventScroll: true });
  });
  ask.disabled = !own.length;
  return [ask, answer];
}

function pathCard(name, fragments, path) {
  const li = el("li");
  li.append(el("strong", { textContent: name }));
  if (path.length !== fragments.length) {
    li.append(p("why", "No sale ninguno en esta afinación."));
    return li;
  }
  const use = el("button", { type: "button", className: "apply", textContent: "elegir este recorrido", title: "Poner estos acordes en todos los fragmentos" });
  use.addEventListener("click", () => {
    fragments.forEach((f, i) => choose(f, path[i].symbol, path[i].frets));
    harmonyPicked();
  });
  const steps = path.map((v, i) => ({ ...v, sounding: v.symbol, joint: describe(v.symbol, v.frets, fragments[i], tuning.midis).joint, melody: fragments[i].notes.map(n => n.name).join(" ") }));
  const [send, answer] = sendParts(name, path, fragments);
  li.append(" ", use, " ", listenButton(name, path.map(v => ({ symbol: v.symbol, frets: v.frets })), fragments), " ", send, answer,
    chartOf(steps, { midis: tuning.midis, under: s => `${s.melody} → ${s.joint}` }),
    continuityDetails(steps, steps.map(s => s.symbol), tuning.midis));
  return li;
}

melodyTab.addEventListener("change", renderHarmony);
harmonyKnobs.addEventListener("submit", e => e.preventDefault());
harmonyKnobs.addEventListener("change", e => {
  const c = e.target;
  harmony.opt[c.name] = c.type === "range" ? c.value / 100 : c.type === "checkbox" ? c.checked : c.name === "density" ? Number(c.value) : c.value;
  harmonyChanged();
});
harmonyMore.addEventListener("click", () => { harmonyShown = 12; renderHarmony(); });

// Retocar lo elegido: mismo gesto que en el identificador. Deja de llamarse como
// la propuesta y pasa a llamarse como lo que suena.
harmonyBoard.addEventListener("click", e => {
  const cell = e.target.closest("[data-string]");
  const f = fragmentsNow()[harmonySel];
  const c = f && chosenFor(f);
  if (!cell || !c) return;
  const s = Number(cell.dataset.string), fret = Number(cell.dataset.fret);
  const frets = c.frets.with(s, c.frets[s] === fret ? -1 : fret);
  if (frets.every(x => x < 0)) delete harmony.choices[f.id];
  else harmony.choices[f.id] = { ...c, symbol: null, under: c.symbol ?? c.under, frets, seats: null, locked: c.locked.filter(x => frets[x] >= 0) };
  voicesPast = [];
  harmonyPicked();
});
document.querySelector("#harmony-drop").addEventListener("click", () => {
  const f = fragmentsNow()[harmonySel];
  if (f) delete harmony.choices[f.id];
  harmonyPicked();
});

// ── Los modos: qué acordes tiene cada uno desde el mismo centro ─────────────

const modesTable = document.querySelector("#modes-table");
const modesTitle = document.querySelector("#modes-title");
function renderModes(fragments, key) {
  const { opt } = harmony;
  modesTitle.textContent = `Los siete modos de ${noteName(key.tonic)}`;
  const own = new Set(modeChords(key).map(c => c.symbol));
  modesTable.replaceChildren(...MODES.map(m => {
    const here = { ...key, mode: m.id }, tr = el("tr", { className: m.id === key.mode ? "here" : "" });
    const name = el("th", { scope: "row", title: m.id === key.mode ? "El modo en el que estás" : `Se distingue por ${noteName(key.tonic + m.mark)}` });
    if (m.id === key.mode) name.textContent = `${m.name} · aquí`;
    else {
      const label = el("label"), box = el("input", { type: "checkbox", checked: !opt.lenders || opt.lenders.includes(m.id) });
      box.addEventListener("change", () => {
        const next = MODES.map(x => x.id).filter(id => (id === m.id ? box.checked : !opt.lenders || opt.lenders.includes(id)));
        opt.lenders = next.length === MODES.length ? null : next;
        harmonyChanged();
      });
      label.append(box, m.name);
      name.append(label);
    }
    tr.append(name, ...modeChords(here).map(c => {
      const td = el("td"), b = button(c.symbol, `${c.degree} de ${keyName(here)}. Ponerlo con ${fragments[harmonySel].notes.map(n => n.name).join(" ")}`, () => putChord(c.symbol, fragments));
      if (!own.has(c.symbol)) b.classList.add("lent");
      td.append(b, el("small", { textContent: c.degree }));
      return td;
    }));
    return tr;
  }));
}
function putChord(symbol, fragments) {
  const at = i => { const c = fragments[i] && chosenFor(fragments[i]); return c && voicingOf(c.symbol, c.frets, tuning.midis); };
  const f = fragments[harmonySel], v = voiceChord(symbol, f, harmony.opt, tuning.midis, { prev: at(harmonySel - 1), next: at(harmonySel + 1) });
  if (!v) { melodyStatus.textContent = `No encuentro cómo tocar ${symbol} en esta afinación.`; return; }
  choose(f, symbol, v.frets);
  harmonyPicked();
}

// ── El arreglo: todas las líneas en el tiempo, su sonido y lo que se mire de ellas ──
// Tres cosas por separado, para no rehacer lo que no ha cambiado:
//   `now`   lo que hay: la partitura (score.js) de lo elegido, o de la solución que se esté
//           escuchando sin elegirla (`preview`). Se rehace al cambiar la música.
//   el dibujo (arrange.js), que se rehace con eso y con el zoom.
//   `pick`  qué se mira: { who, at }, una línea (o ninguna) y un momento. Cambiarlo solo pone
//           clases, la capa de encima y el panel. Es el mismo para las tres vistas, y abre
//           también la nota, el fragmento o la voz en las demás partes de la pestaña.

const scoreBox = document.querySelector("#score");
const scoreGrid = document.querySelector("#score-grid");
const scoreNote = document.querySelector("#score-note");
const scoreWhat = document.querySelector("#score-what");
const scoreMore = document.querySelector("#score-more");
const scorePanel = document.querySelector("#score-panel");
const scoreStatus = document.querySelector("#score-status");
const scorePreview = document.querySelector("#score-preview");
const scoreUndo = document.querySelector("#score-undo");
const scoreWide = document.querySelector("#score-wide");
const melodyBox = document.querySelector("#melody");
const tracksBox = document.querySelector("#tracks");
const viewsBox = document.querySelector("#views");
const transport = document.querySelector("#transport");
const playButton = document.querySelector("#play");
const playTempo = document.querySelector("#play-tempo");
const playWhere = document.querySelector("#play-where");
const playSource = document.querySelector("#play-source");
const playGroups = document.querySelector("#play-groups");

let preview = null; // { name, steps, about }
let now = null; // { fragments, key, steps, score, what, links, tracks }
let pick = null; // { who, at }
let span = null; // { from, to }: el tramo elegido, en acordes
let zoom = null; // cuánto mide una negra, o null: que quepa entero
let view = "line";
let pathsNow = []; // los recorridos ya calculados, para compararlos
let versus = null; // nombre de la versión con la que se compara
let fretSel = null; // traste por el que se pregunta en la vista de guitarra
const unseen = new Set(); // líneas que no se dibujan
let lit = []; // las notas dibujadas, para encender las que suenan

const trackClass = who => (typeof who === "number" ? `t${who}` : `t-${who}`);
const whoIs = id => (/^\d+$/.test(id) ? Number(id) : id);
const trackName = who => now.tracks.find(t => t.who === who)?.name ?? "";

// ── Sonido ──

const player = createPlayer({ onChange: state => {
  playButton.textContent = state === "playing" ? "Pausar" : "Reproducir";
  if (state === "playing") requestAnimationFrame(followPlay);
  else {
    // Al parar, lo que se mira es donde se ha quedado.
    if (state === "paused" && now) { pick = { who: pick?.who ?? null, at: player.position() }; syncPick(); }
    showPlace();
    if (state === "stopped" && now) drawPanel();
  }
  showSource();
} });
let sounding = "";
const showSource = () => { playSource.textContent = player.solo === null ? sounding : `Suena: solo ${voiceName(player.solo, now?.score ? 1 + Math.max(...now.score.events.map(e => (typeof e.who === "number" ? e.who : 0))) : 6)}`; };

for (const [group, name] of Object.entries(GROUPS)) {
  const label = el("label"), box = el("input", { type: "checkbox", checked: true, name: group });
  box.addEventListener("change", () => { player.mute(group, !box.checked); drawTracks(); });
  label.append(box, name);
  playGroups.append(label);
}
document.querySelector("#play-all").addEventListener("click", () => {
  player.only(null);
  player.unmute();
  showSource();
  drawTracks();
});

// El cursor, las notas encendidas y, si se está tocando, el mástil o el acorde que toca.
let shownStep = null;
function showPlace() {
  const svg = scoreGrid.querySelector("svg");
  if (!svg) return;
  const at = player.position(), playing = player.state === "playing", x = Number(svg.dataset.x0) + at * Number(svg.dataset.px);
  const head = svg.querySelector(".playhead");
  head.setAttribute("x1", x);
  head.setAttribute("x2", x);
  const text = whereText(Math.floor(at / pulseOf(piece.meter) + 1e-6) * pulseOf(piece.meter), piece.meter);
  if (playWhere.textContent !== text) playWhere.textContent = text;
  for (const n of lit) {
    const on = playing && n.from <= at && n.to > at && (player.solo === null || player.solo === n.who) && !player.muted(n.who) && !player.muted(n.group);
    if (on !== n.on) { n.on = on; n.node.classList.toggle("on", on); }
  }
  if (!playing) { shownStep = null; return; }
  if (x < scoreGrid.scrollLeft || x > scoreGrid.scrollLeft + scoreGrid.clientWidth - 40) scoreGrid.scrollLeft = x - 40;
  const step = stepAt(now.score, at);
  if (step !== shownStep) { shownStep = step; if (view === "guitar" || view === "harmony") drawPanel(); }
}
function followPlay() {
  if (player.state !== "playing") return;
  showPlace();
  requestAnimationFrame(followPlay);
}

function playSpan(from, to) {
  player.stop();
  player.range({ from, to });
  player.play();
}

const listenButton = (name, steps, fragments) => button("escuchar", `Oír esta sin elegirla: ${name.toLowerCase()}`, () => listenTo(name, steps, fragments));
function listenTo(name, steps, fragments, play = true) {
  player.stop();
  preview = { name, steps, about: JSON.stringify([fragments.map(f => f.id), tuning.midis]) };
  renderScore(fragments, now.key);
  if (play) player.play();
}

playButton.addEventListener("click", () => {
  if (player.state === "playing") { player.pause(); return; }
  if (player.state === "stopped") player.range(null); // «Reproducir» es todo; un tramo tiene su botón
  player.play();
});
document.querySelector("#play-stop").addEventListener("click", () => { player.stop(); showPlace(); });
document.querySelector("#play-restart").addEventListener("click", () => { player.range(null); player.seek(0); player.play(); });
document.querySelector("#play-loop").addEventListener("change", e => player.repeat(e.target.checked));
playTempo.addEventListener("input", () => {
  const tempo = Number(playTempo.value);
  if (!(tempo >= 20 && tempo <= 300)) return;
  // El tempo es de la pieza, pero no es un cambio que deshacer ni que recalcular.
  piece = { ...piece, tempo };
  try { writePiece(piece); } catch (err) { melodyStatus.textContent = err.message; }
  player.setTempo(tempo * pulseOf(piece.meter));
});
// Al irse a otra pestaña se calla: allí no hay con qué pararla.
document.addEventListener("change", e => { if (e.target.name === melodyTab.name && !melodyTab.checked) { player.pause(); setWide(false); } });

// ── Lo que hay ──

function renderScore(fragments, key) {
  const midis = tuning.midis;
  const about = JSON.stringify([fragments.map(f => f.id), midis]);
  if (preview && preview.about !== about) preview = null;
  const steps = preview?.steps ?? fragments.map(chosenFor);
  const score = scoreOf({ piece, fragments, steps, tuning: midis });
  now = { fragments, key, steps, score, what: happenings(score), links: linksOf(score), tracks: tracksOf(score) };
  if (pick && (!now.tracks.some(t => t.who === pick.who) && pick.who !== null)) pick = { ...pick, who: null };
  // La nota que se está cambiando puede haberse movido de sitio.
  const mine = pick?.who === "melody" && melodySel !== null && score.events.find(e => e.who === "melody" && e.index === melodySel);
  if (mine && noteAt(score, "melody", pick.at) !== mine) pick.at = mine.start;
  if (pick) pick.at = Math.min(pick.at, score.length - 0.001);
  if (span) span = span.to < score.chords.length ? span : null;
  player.load(score);
  player.setTempo((piece.tempo ?? 90) * pulseOf(piece.meter));
  if (document.activeElement !== playTempo) playTempo.value = piece.tempo ?? 90;
  const chosen = steps.filter(Boolean).length;
  sounding = preview ? `Suena: ${preview.name}, sin elegir` : chosen ? `Suena: lo elegido${chosen < steps.length ? ` (${plural(steps.length - chosen, "fragmento", "fragmentos")} sin acorde)` : ""}` : "Suena: la melodía, aún sin acordes";
  showSource();

  scorePreview.hidden = !preview;
  if (preview) {
    scorePreview.replaceChildren(`Estás viendo «${preview.name}», sin elegir. `,
      button("elegir esta", "Ponerla en lugar de la que tenías", () => takeSteps(preview.steps)), " ",
      button("volver a la mía", "Dejar de verla", () => { player.stop(); preview = null; renderScore(fragments, key); }));
  }
  const rhythm = rhythmOf(piece.melody);
  const bassLoose = score.events.some(e => e.who === "bass" && e.assumed);
  const trouble = steps.every(Boolean) ? steps.flatMap((s, k) => (s.shift ?? []).map((_, v) => shiftTrouble(steps, k, v, midis)).filter(Boolean).map(t => `Al llegar al ${k + 1}º acorde, ${t}: el desfase se oye, pero no se puede tocar así.`)) : [];
  scoreNote.textContent = [
    rhythm === "none" && "Esta melodía no tiene ritmo. Para poder oírla suena a una negra por nota (a trazos), pero eso es un supuesto: no se guarda ni se analiza.",
    rhythm === "some" && "Faltan duraciones: las notas a trazos suenan como negras solo para poder oírlas, y no se analiza nada hasta que estén todas.",
    rhythm === "all" && !piece.meter && "Hay duraciones pero no compás, así que no hay tiempos fuertes.",
    bassLoose && "El bajo externo no tiene ritmo propio: se reparte con los acordes o con las notas, si cuadran.",
    !chosen ? "Todavía no hay guitarra: elige acordes o un recorrido entero más abajo, en Armonizar."
      : chosen < steps.length && "Hasta que todos los fragmentos tengan acorde, la guitarra sale acorde a acorde y no como líneas.",
    ...trouble,
  ].filter(Boolean).join(" ");
  const { what } = now;
  scoreMore.hidden = !what.length;
  scoreMore.querySelector("summary").textContent = `Qué pasa en el tiempo (${what.length})`;
  scoreWhat.replaceChildren(...what.map(h => {
    const li = el("li");
    li.append(button(h.where, "Ir ahí", () => { player.seek(h.at); choosePick({ who: h.who, at: h.at }); }), " ", h.text);
    return li;
  }));
  drawTracks();
  drawGrid();
}

// Poner una secuencia entera como la elegida.
function takeSteps(steps) {
  const { fragments, key } = now;
  player.stop();
  preview = null;
  if (voicesNow || steps.length < 2) setSteps(steps, { fragments, fresh: true });
  else { fragments.forEach((f, i) => { choose(f, steps[i].symbol, steps[i].frets); Object.assign(harmony.choices[f.id], { under: steps[i].symbol ?? steps[i].under ?? null, seats: steps[i].seats ?? null }); }); harmonyPicked(); }
}

// Una ficha por línea: su nombre la elige; «ver» la dibuja y «oír» la hace sonar.
function drawTracks() {
  for (const box of playGroups.querySelectorAll("input")) {
    box.checked = !player.muted(box.name);
    box.disabled = !now?.score.events.some(e => e.group === box.name);
  }
  if (!now) return;
  const focused = tracksBox.contains(document.activeElement) ? [...tracksBox.querySelectorAll("button")].indexOf(document.activeElement) : -1;
  tracksBox.replaceChildren(...now.tracks.map(({ who, name }) => {
    const chip = el("span", { className: trackClass(who) });
    const group = now.score.events.find(e => e.who === who).group;
    const toggle = (text, on, title, act) => {
      const b = el("button", { type: "button", className: "small", textContent: text, title });
      b.setAttribute("aria-pressed", on);
      b.setAttribute("aria-label", `${text} ${name}`);
      b.addEventListener("click", act);
      return b;
    };
    const main = el("button", { type: "button", className: "name", textContent: name, title: "Seguir esta línea; las demás se atenúan" });
    main.setAttribute("aria-pressed", pick?.who === who);
    main.addEventListener("click", () => choosePick(pick?.who === who ? { ...pick, who: null } : { who, at: pick?.at ?? 0 }));
    const audible = !player.muted(who) && !player.muted(group);
    chip.append(main,
      toggle("ver", !unseen.has(who), "Dibujarla o no", () => { if (!unseen.delete(who)) unseen.add(who); drawTracks(); drawPick(); }),
      toggle("oír", audible, "Que suene o no", () => {
        // Si la que calla es su grupo entero, se abre el grupo y siguen calladas las otras.
        if (!audible && player.muted(group) && group !== who) {
          for (const t of now.tracks) if (t.who !== who && now.score.events.find(e => e.who === t.who).group === group) player.mute(t.who, true);
          player.mute(group, false);
        }
        player.mute(who, audible);
        drawTracks();
      }));
    return chip;
  }));
  if (focused >= 0) tracksBox.querySelectorAll("button")[focused]?.focus();
  scoreUndo.disabled = !lastEdit();
}

// ── El dibujo ──

function drawGrid() {
  const { score, what, links } = now;
  // «Todo» es que quepa, pero sin estirar una melodía corta más de la cuenta.
  const px = zoom ?? Math.min(melodyBox.classList.contains("wide") ? 160 : 72, fitPx(score, scoreGrid.clientWidth || 700));
  const other = view === "compare" && versionNow();
  const mine = new Set(score.events.map(e => [e.who, e.midi, e.start, e.duration].join()));
  const ghost = other ? other.score.events.filter(e => !mine.has([e.who, e.midi, e.start, e.duration].join())) : [];
  const { scrollLeft } = scoreGrid;
  scoreGrid.innerHTML = gridSvg(score, { what, links, px, ghost });
  scoreGrid.scrollLeft = scrollLeft;
  lit = [...scoreGrid.querySelectorAll(".ev")].map(node => {
    const e = score.events[node.dataset.i];
    return { node, from: e.start, to: e.start + e.duration, who: e.who, group: e.group, on: false };
  });
  drawPick();
  showPlace();
}

function setZoom(next) {
  const svg = scoreGrid.querySelector("svg"), px = Number(svg.dataset.px);
  // Lo que se mira (o el centro) se queda donde estaba.
  const mid = scoreGrid.clientWidth / 2, at = (scoreGrid.scrollLeft + mid) / px, own = pick && pick.at * px - scoreGrid.scrollLeft;
  const inside = own !== null && own >= 0 && own <= scoreGrid.clientWidth;
  zoom = next && Math.max(3, Math.min(240, next(px)));
  drawGrid();
  const now2 = Number(scoreGrid.querySelector("svg").dataset.px);
  scoreGrid.scrollLeft = inside ? pick.at * now2 - own : at * now2 - mid;
}
document.querySelector("#zoom-in").addEventListener("click", () => setZoom(px => px * 1.5));
document.querySelector("#zoom-out").addEventListener("click", () => setZoom(px => px / 1.5));
document.querySelector("#zoom-fit").addEventListener("click", () => setZoom(null));
addEventListener("resize", () => { if (now && zoom === null && melodyTab.checked) drawGrid(); });

// Ampliar es la misma sección a toda la ventana, con lo demás de la pestaña escondido.
function setWide(on) {
  if (melodyBox.classList.contains("wide") === on) return;
  melodyBox.classList.toggle("wide", on);
  scoreWide.setAttribute("aria-pressed", on);
  scoreWide.textContent = on ? "Volver" : "Ampliar";
  if (now) renderHarmony();
  if (!on) scoreBox.scrollIntoView({ block: "start" });
}
scoreWide.addEventListener("click", () => setWide(!melodyBox.classList.contains("wide")));
document.addEventListener("keydown", e => { if (e.key === "Escape" && melodyBox.classList.contains("wide")) setWide(false); });

// ── Lo que se mira ──

// Lo elegido, con clases y la capa de encima. No toca la partitura ni el dibujo.
function drawPick() {
  if (!now) return;
  const svg = scoreGrid.querySelector("svg"), { score } = now, who = pick?.who ?? null;
  const at = pick && noteAt(score, who, pick.at), step = pick ? stepAt(score, pick.at) : null;
  for (const node of svg.querySelectorAll("[data-who]")) {
    const id = whoIs(node.dataset.who);
    node.classList.toggle("gone", unseen.has(id));
    node.classList.toggle("dim", who !== null && id !== who);
    if (node.dataset.i) node.classList.toggle("picked", !!at && score.events[node.dataset.i] === at);
  }
  for (const node of svg.querySelectorAll("[data-pair]")) node.classList.toggle("gone", node.dataset.pair.split(",").some(id => unseen.has(whoIs(id))));
  for (const node of svg.querySelectorAll(".chordspan")) {
    const k = Number(node.dataset.step);
    node.classList.toggle("picked", span ? k >= span.from && k <= span.to : k === step);
  }
  const px = Number(svg.dataset.px), band = svg.querySelector(".range"), edge = span && spanBeats();
  band.setAttribute("x", edge ? Number(svg.dataset.x0) + edge.from * px : 0);
  band.setAttribute("width", edge ? (edge.to - edge.from) * px : 0);
  svg.querySelector(".overlay").innerHTML = pick ? overlaySvg(score, { hi: Number(svg.dataset.hi), px }, { at: pick.at, who, links: now.links, hidden: unseen, against: unseen.has("melody") && who !== "bass" && now.tracks.some(t => t.who === "bass") ? "bass" : "melody" }) : "";
  for (const b of tracksBox.querySelectorAll(".name")) b.setAttribute("aria-pressed", trackName(who) === b.textContent);
  drawPanel();
}
const spanBeats = () => {
  const { chords } = now.score, last = chords[span.to];
  return { from: chords[span.from].start, to: last.start + last.duration };
};

// Elegir desde el arreglo: se abre lo mismo en el editor de la melodía, en Armonizar y en las
// voces. Eso último cuesta más y no se está mirando, así que espera a que se deje de elegir.
let syncing = null;
function choosePick(next, nextSpan = null) {
  pick = next;
  span = nextSpan;
  warn("");
  if (player.state !== "playing" && pick) player.seek(pick.at);
  syncPick();
}
function syncPick() {
  drawPick();
  showPlace();
  const step = pick ? stepAt(now.score, pick.at) : harmonySel;
  const e = pick && noteAt(now.score, pick.who, pick.at);
  const sel = pick?.who === "melody" && e ? e.index : null;
  if (sel !== melodySel) { melodySel = sel; paintMelody(); }
  const voice = e && typeof pick.who === "number" && !preview ? { voice: pick.who, step } : null;
  const moved = step !== harmonySel || voice?.voice !== voiceSel?.voice || voice?.step !== voiceSel?.step;
  harmonySel = step;
  voiceSel = voice;
  if (!moved) return;
  clearTimeout(syncing);
  // Ampliado, lo demás no se ve: se pone al día al volver.
  if (!melodyBox.classList.contains("wide")) syncing = setTimeout(renderHarmony, 250, "below");
}
// Pasar a otro momento sin soltar la línea.
const go = at => choosePick({ who: pick?.who ?? null, at });

scoreGrid.addEventListener("click", e => {
  const svg = scoreGrid.querySelector("svg");
  const at = Math.max(0, Math.min(now.score.length - 0.001, (e.clientX - svg.getBoundingClientRect().left - Number(svg.dataset.x0)) / Number(svg.dataset.px)));
  const chord = e.target.closest(".chordspan"), note = e.target.closest(".ev");
  if (chord) {
    const k = Number(chord.dataset.step), from = span?.from ?? (pick ? stepAt(now.score, pick.at) : k);
    choosePick({ who: pick?.who ?? null, at: now.score.chords[k].start }, e.shiftKey ? { from: Math.min(from, k), to: Math.max(span?.to ?? from, k) } : { from: k, to: k });
  } else if (note) {
    const x = now.score.events[note.dataset.i];
    choosePick({ who: x.who, at: Math.max(x.start, Math.min(at, x.start + x.duration - 0.001)) });
  } else {
    player.seek(at);
    choosePick({ who: null, at });
  }
});
scoreGrid.addEventListener("keydown", e => {
  const sideways = { ArrowLeft: -1, ArrowRight: 1 }[e.key], vertical = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (e.key === " ") { e.preventDefault(); playButton.click(); return; }
  if (!sideways && !vertical) return;
  e.preventDefault();
  const { score } = now, who = pick?.who ?? null, at = pick?.at ?? 0;
  if (vertical && e.shiftKey) { nudge(-vertical); return; }
  if (vertical) {
    const seen = now.tracks.filter(t => !unseen.has(t.who)), i = seen.findIndex(t => t.who === who);
    const next = seen[i < 0 ? 0 : Math.max(0, Math.min(seen.length - 1, i + vertical))];
    if (next) choosePick({ who: next.who, at });
    return;
  }
  const starts = (who === null ? score.chords : score.events.filter(x => x.who === who)).map(x => x.start).sort((a, b) => a - b);
  const cur = starts.findLastIndex(t => t <= at + 1e-6), next = starts[Math.max(0, Math.min(starts.length - 1, cur + sideways))];
  go(next);
  const svg = scoreGrid.querySelector("svg"), x = next * Number(svg.dataset.px);
  if (x < scoreGrid.scrollLeft + 20 || x > scoreGrid.scrollLeft + scoreGrid.clientWidth - 60) scoreGrid.scrollLeft = x - scoreGrid.clientWidth / 2;
});

// ── Tocar lo elegido ──

scoreUndo.addEventListener("click", () => {
  if (lastEdit() === "melody") undoMelody(melodySel);
  else if (lastEdit()) undoVoices();
});
// Elegir un acorde nuevo olvida los cambios de las voces, y aquí también.
function lastEdit() {
  while (edits.at(-1) === "voices" && !voicesPast.length) edits.pop();
  return edits.at(-1);
}

const pickedNote = () => pick && pick.who !== null ? noteAt(now.score, pick.who, pick.at) : null;
// Subir o bajar la nota elegida, sea de quien sea.
function nudge(d) {
  const e = pickedNote();
  if (!e) return;
  if (e.who === "melody") setMelody(shiftNote(piece.melody, e.index, d, tuning.midis));
  else if (e.who === "bass") setPiece({ ...piece, bass: shiftNote(piece.bass, e.index, d, tuning.midis) });
  else if (preview) warn("Esto es una muestra: elígela para poder cambiarla.");
  else if (voicesNow) moveVoice(e.who, cellAt(now.score, e, pick.at).step, d);
  else warn("Para mover una voz hacen falta acordes en todos los fragmentos.");
}

// Melodía y bajo externo se editan igual: altura, figura, silencio y sitio.
function lineTools(e) {
  const bass = e.who === "bass", line = bass ? piece.bass : piece.melody, i = e.index, note = line.notes[i];
  const put = next => (bass ? setPiece({ ...piece, bass: next }) : setMelody(next));
  const acts = el("p", { className: "cuts" });
  const figure = (label, first, value, set) => {
    const wrap = el("label", { textContent: `${label} ` }), select = el("select");
    select.append(...figures(first));
    setFigure(select, value);
    select.addEventListener("change", () => put(set(select.value ? Number(select.value) : null)));
    wrap.append(select);
    return wrap;
  };
  const slide = d => {
    const next = slideNote(line, i, d);
    if (!next) { warn("Ahí no cabe: no hay silencio ni nota al lado que pueda ceder ese tiempo."); return; }
    pick = { ...pick, at: Math.max(0, e.start + d) };
    put(next);
  };
  acts.append(
    button("−1", "Bajar esta nota un semitono", () => nudge(-1)), button("+1", "Subir esta nota un semitono", () => nudge(1)),
    button("−8ª", "Bajarla una octava", () => nudge(-12)), button("+8ª", "Subirla una octava", () => nudge(12)), " ",
    figure("dura", "sin decir", note.duration, v => setDuration(line, i, v)), " ",
    figure("silencio antes", "ninguno", note.rest, v => setRest(line, i, v ?? 0)));
  if (!e.assumed) acts.append(" ", button("← antes", "Que entre una corchea antes, sin mover las demás", () => slide(-0.5)), button("después →", "Que entre una corchea después, sin mover las demás", () => slide(0.5)));
  return acts;
}

// ── Los paneles ──
// El mismo momento, mirado de tres maneras, y la comparación con otra versión.

const VIEWS = { line: "Líneas", guitar: "Guitarra", harmony: "Armonía", compare: "Comparar" };
viewsBox.append(...Object.entries(VIEWS).map(([id, textContent]) => {
  const b = el("button", { type: "button", textContent });
  b.dataset.view = id;
  b.addEventListener("click", () => { const redraw = view === "compare" || id === "compare"; view = id; if (redraw) drawGrid(); else drawPanel(); });
  return b;
}));

function drawPanel() {
  if (!now) return;
  for (const b of viewsBox.children) b.setAttribute("aria-pressed", b.dataset.view === view);
  // Mientras suena se mira donde va el cursor; parado, lo elegido.
  const at = player.state === "playing" ? player.position() : pick?.at ?? null;
  const controls = () => [...scorePanel.querySelectorAll("button, select, input")];
  const focused = scorePanel.contains(document.activeElement) ? controls().indexOf(document.activeElement) : -1;
  const strip = scorePanel.querySelector(".strip")?.scrollLeft ?? 0;
  scorePanel.replaceChildren(...{ line: linePanel, guitar: guitarPanel, harmony: harmonyPanel, compare: comparePanel }[view](at));
  if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });
  const row = scorePanel.querySelector(".strip"), here = row?.querySelector('[aria-pressed="true"]');
  if (row) {
    row.scrollLeft = strip;
    if (here && (here.offsetLeft - row.offsetLeft < strip || here.offsetLeft - row.offsetLeft + here.offsetWidth > strip + row.clientWidth)) row.scrollLeft = here.offsetLeft - row.offsetLeft - row.clientWidth / 3;
  }
}

const swatch = who => el("span", { className: `swatch ${trackClass(who)}` });
const spanText = () => { const { chords } = now.score; return span.from === span.to ? chords[span.from].name ?? "sin acorde" : `${span.to - span.from + 1} acordes`; };

// Escuchar lo elegido: el tramo, o la nota, o el acorde.
function listenTools() {
  const acts = el("p", { className: "cuts" }), { score } = now, last = score.chords.length - 1;
  const step = stepAt(score, pick.at), e = pickedNote(), chord = score.chords[step];
  if (span) {
    acts.append(button("oír el tramo", "Tocar solo lo que está marcado", () => { const x = spanBeats(); playSpan(x.from, x.to); }));
  } else {
    if (e) acts.append(button("oír esta nota y lo que suena con ella", "Tocar lo que dura esta nota", () => playSpan(e.start, e.start + e.duration)));
    acts.append(button("oír este acorde", "Tocar lo que dura el acorde", () => playSpan(chord.start, chord.start + chord.duration)));
  }
  const from = span?.from ?? step, to = span?.to ?? step;
  if (to < last) acts.append(button(span ? "alargar un acorde" : "elegir un tramo desde aquí", "El tramo coge también el acorde siguiente", () => { span = { from, to: to + 1 }; drawPick(); }));
  if (span && to > from) acts.append(button("acortar", "Quitar el último acorde del tramo", () => { span = { from, to: to - 1 }; drawPick(); }));
  acts.append(button("oír desde aquí", "Tocar desde este momento hasta el final", () => { player.stop(); player.seek(span ? score.chords[from].start : pick.at); player.play(); }));
  return acts;
}

// Líneas: la nota o el momento, lo que suena con ella y cómo editarla.
function linePanel() {
  if (!pick) return [p("why", "Pulsa una nota para ver qué suena con ella y cambiarla, un acorde para oír ese tramo, o el nombre de una línea para seguirla.")];
  const { score, links, what } = now, e = pickedNote(), out = [];
  const m = momentAt(score, pick.at, pick.who ?? "melody"), me = m.notes.find(n => n.who === pick.who);
  const where = whereText(e ? e.start : pick.at, piece.meter), chordName = m.chord.name;
  const title = el("h3");
  if (me) {
    title.append(swatch(pick.who), `${pitchName(me.midi)}, ${me.name}`);
    out.push(title, p("why", [
      `${where[0].toUpperCase()}${where.slice(1)}`, e.assumed ? "duración supuesta" : figureName(e.duration),
      chordName && (me.degree && me.own ? `${me.degree} de ${m.chord.s.symbol}` : me.own === false ? `no es de ${m.chord.s.symbol}` : `sobre ${chordName}`),
      me.cell && `${6 - me.cell.string}ª cuerda, ${me.cell.fret ? `traste ${me.cell.fret}` : "al aire"}`,
    ].filter(Boolean).join(" · ") + "."));
  } else {
    title.textContent = span ? `Tramo: ${spanText()}` : `${where[0].toUpperCase()}${where.slice(1)}${pick.who !== null ? `: ${trackName(pick.who)} calla` : ""}`;
    out.push(title);
  }
  if (e && !preview) {
    if (typeof e.who === "string") out.push(lineTools(e));
    else if (voicesNow) out.push(voiceTools(e.who, me.cell.step)[1]);
  }
  out.push(listenTools());

  // Con qué suena. Cómo se mueve cada una al llegar aquí y al irse sale de sus enlaces.
  if (m.notes.length) {
    const table = el("table"), head = el("tr");
    const refName = m.ref && (pick.who === null ? "la melodía" : "esta nota");
    head.append(...["suena", "", chordName ? `en ${chordName}` : "", refName ? `con ${refName}` : "", "después"].map(textContent => el("th", { textContent })));
    table.append(head, ...m.notes.map(n => {
      const tr = el("tr"), name = el("td"), next = links.find(l => l.from === n.event);
      const b = button(n.name, `Seguir ${n.name}`, () => choosePick({ who: n.who, at: pick.at }));
      name.append(swatch(n.who), b);
      tr.append(name, el("td", { textContent: `${pitchName(n.midi)}${n.held ? " (ya sonaba)" : ""}` }),
        el("td", { textContent: n.own === false ? "ajena" : n.degree ?? "", className: n.own === false ? "rub" : "" }),
        el("td", { textContent: n.distance === null ? "" : `${intervalName(n.distance)}${n.distance ? n.distance < 0 ? " por debajo" : " por encima" : ""}`, className: n.kind ?? "" }),
        el("td", { textContent: !next ? n.event.start + n.event.duration > score.length - 0.001 ? "hasta el final" : "termina" : next.rest ? "calla" : next.delta ? `${next.delta > 0 ? "sube" : "baja"} a ${pitchName(next.to.midi)}` : "se repite" }));
      return tr;
    }));
    const wrap = el("div", { className: "scroll" });
    wrap.append(table);
    out.push(wrap);
  }
  // Lo que ya sabe decir score.js de esa nota, y cómo va la línea respecto a la melodía.
  const mine = what.filter(h => (pick.who === null ? h.at <= pick.at + 1e-6 && h.until > pick.at : h.who === pick.who && e && h.at < e.start + e.duration && h.until > e.start));
  const story = mine.slice(0, 6).map(h => h.text);
  if (pick.who !== null && pick.who !== "melody") {
    const moves = motionsOf(score, links, pick.who, "melody"), count = k => moves.filter(x => x.motion === k).length;
    const parts = Object.entries(MOTION_MARKS).filter(([k]) => count(k)).map(([k, [mark, name]]) => `${name} ${mark}, ${count(k)}`);
    if (parts.length) story.push(`De ${plural(moves.length, "movimiento", "movimientos")} de esta línea respecto a la melodía: ${parts.join("; ")}.`);
  }
  if (story.length) {
    const ul = el("ul", { className: "story" });
    ul.append(...story.map(textContent => el("li", { textContent })));
    out.push(ul);
  }
  return out;
}

// Guitarra: el acorde del momento en el mástil, cada nota del color de su voz.
function guitarPanel(at) {
  const { score, steps, tracks } = now, midis = tuning.midis;
  const step = at === null ? 0 : stepAt(score, at), chord = score.chords[step], playing = player.state === "playing";
  if (!steps[step]) return [p("why", "Aquí no hay acorde todavía: elígelo en Armonizar, o pon un recorrido entero.")];
  const t = at ?? 0, m = momentAt(score, t), who = typeof pick?.who === "number" ? pick.who : null;
  const labels = [], marks = [];
  // El recorrido de la voz elegida: por qué trastes pasa antes y después, numerados por acorde.
  const near = 6;
  if (who !== null) {
    const spots = new Map();
    for (const e of score.events.filter(x => x.who === who)) {
      for (const c of e.cells) {
        if (Math.abs(c.step - step) > near) continue;
        const id = `${c.string},${c.fret}`, x = spots.get(id) ?? { string: c.string, fret: c.fret, cls: `track old ${trackClass(who)}`, orders: [] };
        if (!x.orders.includes(c.step + 1)) x.orders.push(c.step + 1);
        spots.set(id, x);
      }
    }
    marks.push(...[...spots.values()].map(x => ({ ...x, tag: x.orders.length > 2 ? `${x.orders[0]}…${x.orders.at(-1)}` : x.orders.join("·") })));
  }
  const frets = [-1, -1, -1, -1, -1, -1];
  for (const n of m.notes) {
    if (!n.cell) continue;
    frets[n.cell.string] = n.cell.fret;
    labels[n.cell.string] = n.short ?? "";
    marks.push({ string: n.cell.string, fret: n.cell.fret, cls: `track ${trackClass(n.who)}${n.who === who ? " here" : ""}`, tag: n.who === who ? String(step + 1) : "" });
  }
  const top = m.notes.find(n => n.who === "melody");
  if (top) {
    const note = piece.melody.notes[top.event.index], place = placedAt(note, midis) ?? positionsOf(top.midi, midis).find(x => frets[x.string] !== x.fret);
    if (place && frets[place.string] !== place.fret) marks.push({ ...place, cls: "track t-melody" });
  }
  const title = el("h3", { textContent: `${chord.name}, acorde ${step + 1} de ${score.chords.length}` });
  const board = el("div", { className: "board", innerHTML: fretboardSvg(frets, { tuning: midis, labels, marks }) });
  board.addEventListener("click", e => {
    const cell = e.target.closest("[data-string]");
    if (!cell || player.state === "playing") return;
    fretSel = { string: Number(cell.dataset.string), fret: Number(cell.dataset.fret) };
    drawPanel();
  });
  const out = [title, board, p("why", `Cada color es una voz; a trazos, la melodía, que no la toca la guitarra; a la derecha, qué es cada nota del acorde.${who !== null ? ` Apagado, por dónde pasa ${trackName(who)} en los ${near} acordes de cada lado, con su número.` : " Elige una voz para ver su recorrido."}`)];
  const hands = el("p", { className: "why" });
  hands.append(...m.notes.filter(n => n.cell).flatMap(n => { const s = el("span"); s.append(swatch(n.who), `${n.name}: ${pitchName(n.midi)}, ${6 - n.cell.string}ª ${n.cell.fret ? `traste ${n.cell.fret}` : "al aire"}`); return [s, " · "]; }).slice(0, -1));
  out.push(hands);
  if (playing) return out;
  out.push(...fretAnswer(step, who));

  // Las mismas notas en otro sitio: cambia la mano y no lo que suena.
  if (voicesNow && !preview) {
    const others = fingerings(voicesNow.steps, step, midis).slice(0, 10);
    if (others.length > 1) {
      const box = el("div", { className: "hands" });
      box.append(...others.map(x => {
        const v = voicingOf(steps[step].symbol, x.frets, midis);
        const b = el("button", { type: "button", title: x.frets.map(f => (f < 0 ? "×" : f)).join(" "), innerHTML: compactSvg(v) ? shapeSvg(v.position) : x.frets.map(f => (f < 0 ? "×" : f)).join(" ") });
        b.setAttribute("aria-pressed", x.frets.join() === steps[step].frets.join());
        b.addEventListener("click", () => setSteps(voicesNow.steps.with(step, x)));
        return b;
      }));
      out.push(p("why", "Las mismas notas, en otros sitios del mástil:"), box);
    } else out.push(p("why", "Estas notas, con cuatro dedos, no se pueden tocar en otro sitio."));
  }
  if (!playable(steps[step].frets)) out.push(p("why", "Con cuatro dedos no se llega a este acorde."));
  return out;
}

// Preguntar por un traste: qué voz pasa por ahí y cuándo; y, con una voz elegida, llevarla.
function fretAnswer(step, who) {
  if (!fretSel) return [];
  const { string, fret } = fretSel, { score } = now, midi = tuning.midis[string] + fret;
  const uses = score.events.filter(e => e.cells?.some(c => c.string === string && c.fret === fret)).map(e => ({ who: e.who, at: e.start })).sort((a, b) => a.at - b.at);
  const row = el("p", { className: "cuts" });
  row.append(`${pitchName(midi)}, ${6 - string}ª cuerda, ${fret ? `traste ${fret}` : "al aire"}: `);
  if (!uses.length) row.append("ninguna voz pasa por ahí. ");
  for (const u of uses.slice(0, 12)) row.append(button(`${trackName(u.who)}, ${whereText(u.at, piece.meter)}`, "Ir a ese momento", () => choosePick(u)), " ");
  if (uses.length > 12) row.append(`y ${uses.length - 12} veces más. `);
  if (who !== null && voicesNow && !preview) {
    const at = voicesNow.map.lines[who]?.[step];
    if (at && (at.string !== string || at.fret !== fret)) {
      row.append(button(`llevar aquí ${trackName(who)}`, "En este acorde, esa voz toca esta nota", () => {
        const next = placeVoice(voicesNow.steps, step, who, { string, fret }, tuning.midis);
        if (next) { fretSel = null; setSteps(next); } else warn("Esa cuerda ya la usa otra voz en este acorde.");
      }));
    }
  }
  return [row];
}

// Armonía: la sucesión de acordes y, del que se mira, de dónde viene, qué se queda y qué roza.
function harmonyPanel(at) {
  const { score, key } = now, step = at === null ? 0 : stepAt(score, at), c = chordAt(score, step, key);
  const strip = el("div", { className: "strip" });
  strip.append(...score.chords.map((x, k) => {
    const b = el("button", { type: "button", textContent: x.name ?? "sin acorde" });
    const v = x.name && chordAt(score, k, key);
    b.append(el("small", { textContent: whereText(x.start, piece.meter) }));
    if (v) b.append(el("small", { textContent: k ? v.kept.length ? `${v.kept.length === 1 ? "se queda" : "se quedan"} ${v.kept.map(pitchName).join(" ")}` : "cambia entero" : "empieza" }));
    b.setAttribute("aria-pressed", k === step);
    b.addEventListener("click", () => choosePick({ who: pick?.who ?? null, at: x.start }));
    return b;
  }));
  const out = [p("why", `Alrededor de ${keyName(key)}.${KEY_SOURCES[key.source]}`), strip];
  if (!c.name) return [...out, p("why", "Este fragmento no tiene acorde.")];
  const m = momentAt(score, at ?? 0), list = tensionsAt(score, at ?? 0);
  const names = list2 => list2.map(pitchName).join(", ");
  out.push(el("h3", { textContent: c.name }), p("why", [
    c.nature && `${c.nature[0].toUpperCase()}${c.nature.slice(1)}`, c.relation && `${c.relation[0].toUpperCase()}${c.relation.slice(1)}`,
    `Suenan ${m.notes.map(n => `${pitchName(n.midi)}${n.short ? ` (${n.own ? n.short : "ajena"})` : ""}`).join(", ")}`,
  ].filter(Boolean).join(". ") + "."));
  if (step) out.push(p("why", `Al llegar: ${[c.kept.length && `se ${c.kept.length === 1 ? "queda" : "quedan"} ${names(c.kept)}`, c.gone.length && `se ${c.gone.length === 1 ? "va" : "van"} ${names(c.gone)}`, c.added.length && `${c.added.length === 1 ? "entra" : "entran"} ${names(c.added)}`].filter(Boolean).join("; ")}.`));
  const ul = el("ul", { className: "story" });
  ul.append(...list.map(x => el("li", { textContent: tensionText(x), className: x.kind })));
  out.push(list.length ? ul : p("why", "En este momento no roza nada, ni hay tensiones con la melodía."));
  return out;
}

// ── Comparar ──

// Con qué se puede comparar lo que se ve: lo elegido, su partida, lo guardado y lo buscado.
function versionsNow() {
  if (!now) return [];
  const { fragments } = now, midis = tuning.midis.join(), mine = fragments.map(chosenFor);
  const base = fragments.map(f => harmony.base[f.id]).map(b => (b?.tuning.join() === midis ? b : null));
  return [
    preview && mine.every(Boolean) && { name: "Lo elegido", steps: mine },
    base.every(Boolean) && mine.every(Boolean) && !sameFrets(base, mine) && { name: "La propuesta de partida", steps: base },
    ...harmony.versions.map((v, i) => v.steps.length === fragments.length && v.steps[0].tuning.join() === midis && { name: `Guardada: ${v.name}`, steps: v.steps, saved: i }),
    ...pathsNow, ...exploredNow,
  ].filter(v => v && v.steps.length === fragments.length);
}
function versionNow() {
  if (!now.steps.every(Boolean)) return null;
  const all = versionsNow(), v = all.find(x => x.name === versus) ?? all[0];
  return v ? { ...v, score: scoreOf({ piece, fragments: now.fragments, steps: v.steps, tuning: tuning.midis }) } : null;
}
// Ha llegado otra versión con la que comparar.
function fillVersions() { if (now && view === "compare" && !scorePanel.contains(document.activeElement)) drawGrid(); }

function saveVersion(given) {
  let name = given;
  for (let i = 2; harmony.versions.some(v => v.name === name); i++) name = `${given} (${i})`;
  harmony.versions = [...harmony.versions, { name, steps: now.steps.map(({ symbol, under = null, frets, seats = null, locked = [], shift = null }) => ({ symbol, under: symbol ?? under, frets, seats, locked, shift, tuning: [...tuning.midis] })) }];
  saveHarmony();
  drawPanel();
}

function comparePanel() {
  const { score, steps, fragments, key } = now;
  if (!steps.every(Boolean)) return [p("why", "Para comparar hace falta un arreglo con acorde en todos los fragmentos.")];
  const out = [], all = versionsNow(), other = versionNow();
  const keep = el("p", { className: "cuts" }), name = el("input", { value: `Versión ${harmony.versions.length + 1}`, ariaLabel: "Nombre de la versión" });
  keep.append("Guardar lo que se ve como ", name, " ", button("guardar", "Queda en este navegador, para comparar", () => saveVersion(name.value.trim() || "Sin nombre")));
  const more = button("buscar más", "Lo mismo que «Explorar»: cromática, contraria, con pedales, libre…", () => { more.disabled = true; more.textContent = "buscando…"; more.blur(); runExplore(); });
  if (!other) {
    const row = el("p", { className: "cuts" });
    row.append("Todavía no hay otra versión con la que comparar. ", more);
    return [row, keep];
  }
  const row = el("p", { className: "cuts" }), select = el("select", { ariaLabel: "Con qué comparar" });
  select.append(...all.map(v => el("option", { value: v.name, textContent: v.name })));
  select.value = other.name;
  select.addEventListener("change", () => { versus = select.value; drawGrid(); });
  const mine = preview?.name ?? "Lo que tienes";
  row.append(`${mine}, frente a `, select, " ", more);
  if (other.saved !== undefined) row.append(button("borrar", "Quitar esta versión guardada", () => { harmony.versions = harmony.versions.filter((_, i) => i !== other.saved); saveHarmony(); versus = null; drawGrid(); }));
  const listen = el("p", { className: "cuts" });
  listen.append(button("oír la que se ve", mine, () => { player.stop(); player.play(); }),
    button("ver y oír la otra", other.name, () => { versus = preview ? preview.name : "Lo elegido"; listenTo(other.name.replace(/^[^:]+: /, ""), other.steps, fragments); }),
    button("elegir la otra", "Ponerla en lugar de la que tenías; se puede deshacer", () => takeSteps(other.steps)));
  out.push(row, listen);

  const d = diffOf({ steps, score }, other, { fragments, key, tuning: tuning.midis });
  const facts = el("ul", { className: "story" }), say = textContent => facts.append(el("li", { textContent }));
  say(d.chords.length ? `Cambian ${d.chords.length} de ${steps.length} acordes: ${d.chords.slice(0, 8).map(c => `${c.a} → ${c.b} (${whereText(c.at, piece.meter)})`).join(", ")}${d.chords.length > 8 ? "…" : ""}.` : "Los acordes son los mismos.");
  if (d.sizes[0] !== d.sizes[1]) say(`Una tiene ${d.sizes[0]} voces y la otra ${d.sizes[1]}: se comparan desde arriba, y los bajos entre sí.`);
  for (const v of d.voices) say(v.changed.length ? `${v.name[0].toUpperCase()}${v.name.slice(1)}: cambia en ${v.changed.length} de ${steps.length} acordes.` : `${v.name[0].toUpperCase()}${v.name.slice(1)}: igual.`);
  if (d.refingered.length) say(`En ${plural(d.refingered.length, "acorde", "acordes")} suena lo mismo, pero se toca en otro sitio.`);
  const table = el("table"), head = el("tr");
  head.append(el("th"), el("th", { textContent: mine }), el("th", { textContent: other.name }));
  const reg = r => `${pitchName(r.low)} a ${pitchName(r.high)}, en torno a ${pitchName(Math.round(r.mean))}`;
  const line = (label, a, b) => { const tr = el("tr"); tr.append(el("th", { textContent: label }), el("td", { textContent: a }), el("td", { textContent: b })); return tr; };
  table.append(head, line("registro", ...d.register.map(reg)), ...Object.entries({ ...COLUMNS.music, ...COLUMNS.hand }).map(([k, label]) => line(label, d.rows[0][k], d.rows[1][k])));
  const wrap = el("div", { className: "scroll" });
  wrap.append(table);
  out.push(p("why", "En la cuadrícula, a trazos blancos, las notas de la otra que no coinciden. Son diferencias, no una nota: ninguna es la buena."), facts, wrap, keep);
  return out;
}

// ── Explorar: acordes y líneas a la vez ─────────────────────────────────────
// Los perfiles, la búsqueda y las frases son de counterpoint.js. Se busca al pedirlo, y
// no a cada cambio: son varias secuencias enteras.

const exploreProfiles = document.querySelector("#explore-profiles");
const exploreWhy = document.querySelector("#explore-why");
const exploreTune = document.querySelector("#explore-tune");
const exploreSources = document.querySelector("#explore-sources");
const exploreWeights = document.querySelector("#explore-weights");
const exploreStatus = document.querySelector("#explore-status");
const exploreTable = document.querySelector("#explore-table");
const exploreList = document.querySelector("#explore-list");
let exploring = readExplore(harmony.explore);
let exploreNow = null; // de qué depende la búsqueda
let exploreRun = 0;
let exploredNow = []; // las últimas soluciones, para poder compararlas

const exploreChanged = () => {
  harmony.explore = exploring;
  saveHarmony();
  renderHarmony();
};

function renderExplore(fragments, key) {
  const { opt } = harmony;
  const profile = PROFILES.find(x => x.id === exploring.profile);
  exploreProfiles.replaceChildren(...[null, ...PROFILES].map(x => {
    const b = el("button", { type: "button", textContent: x?.name ?? "Uno de cada" });
    b.setAttribute("aria-pressed", x === (profile ?? null));
    b.addEventListener("click", () => { exploring = readExplore({ profile: x?.id }); exploreChanged(); });
    return b;
  }));
  exploreWhy.textContent = profile?.why ?? "Una armonización convencional y una de cada perfil, para oír la misma melodía de maneras que no se parecen.";
  const bass = bassFor(piece, fragments);
  exploreTune.hidden = !profile;
  if (profile) {
    exploreSources.replaceChildren(...Object.entries(SOURCES).map(([id, name]) => {
      const label = el("label"), box = el("input", { type: "checkbox", checked: exploring.sources.includes(id) });
      box.addEventListener("change", () => {
        exploring.sources = Object.keys(SOURCES).filter(s => (s === id ? box.checked : exploring.sources.includes(s)));
        exploreChanged();
      });
      label.append(box, name);
      return label;
    }));
    exploreWeights.replaceChildren(...weightSliders(exploring.weights, k => k !== "bass" || bass, exploreChanged));
  }
  // Si hay notas fijadas en Las voces, mandan también aquí.
  const chosen = fragments.map(chosenFor);
  const steps = chosen.some(c => c?.locked.length) ? chosen : null;
  const about = JSON.stringify([fragmentsKey(fragments), key, opt.density, opt.register, tuning.midis, bass, exploring, steps?.map(c => c?.locked.length ? [c.frets, c.locked] : 0)]);
  const stale = exploreNow && exploreNow.about !== about;
  exploreNow = { about, fragments, key, steps, bass, short: fragments.length < 2 };
  if (!stale) return;
  exploreRun++;
  exploredNow = [];
  if (exploreList.children.length) exploreStatus.textContent = "Ha cambiado lo que se pide: vuelve a explorar.";
  exploreList.replaceChildren();
  exploreTable.replaceChildren();
}

function runExplore() {
  const { fragments, key, steps, bass, short } = exploreNow;
  const run = ++exploreRun, midis = tuning.midis;
  exploreList.replaceChildren();
  exploreTable.replaceChildren();
  if (short) { exploreStatus.textContent = "Hacen falta al menos dos fragmentos para que haya movimiento."; return; }
  exploreStatus.textContent = "Buscando…";
  exploredNow = [];
  const search = explore({ fragments, key, opt: harmony.opt, tuning: midis, bass, steps, ...exploring });
  const rows = [];
  let dropped = 0;
  const next = () => {
    if (run !== exploreRun) return;
    const { value: out, done } = search.next();
    if (done) {
      exploreStatus.textContent = !rows.length ? "No sale ninguna en esta afinación con esas voces. Prueba con otro número de notas."
        : dropped ? `${plural(dropped, "idea no ha dado", "ideas no han dado")} nada, o nada distinto de lo que ya hay.` : "";
      return;
    }
    if (out) {
      const name = exploring.profile ? out.idea.name : out.profile.name;
      rows.push([name, compareRow(out.steps, { fragments, key, tuning: midis })]);
      exploreList.append(solutionCard({ name, why: exploring.profile ? "" : `${out.profile.why} Se ha pedido: ${out.idea.name.toLowerCase()}.`, steps: out.steps, fragments, key, count: 6 }, () => {
        // Se sigue conduciendo con lo mismo que la ha hecho.
        lead = { plans: out.plans.map(plan => ({ ...plan })), weights: { ...out.weights } };
        leadChanged();
        voiceSel = null;
        setSteps(out.steps, { fragments, fresh: true });
        document.querySelector("#voices-title").scrollIntoView({ block: "start" });
      }));
      renderExploreTable(rows);
      exploredNow.push({ name: `Explorada: ${name.toLowerCase()}`, steps: out.steps });
      fillVersions();
    } else dropped++;
    setTimeout(next, 0);
  };
  setTimeout(next, 0);
}

// Lo que se oye y lo que hace la mano, en columnas y sin sumar: qué compensa lo decides tú.
function renderExploreTable(rows) {
  const columns = [...Object.entries(COLUMNS.music), ...Object.entries(COLUMNS.hand)];
  const table = el("table"), groups = el("tr"), names = el("tr");
  groups.append(el("td"), el("th", { textContent: "se oye", colSpan: Object.keys(COLUMNS.music).length, scope: "colgroup" }), el("th", { textContent: "en la mano", colSpan: Object.keys(COLUMNS.hand).length, scope: "colgroup" }));
  names.append(el("td"), ...columns.map(([, textContent]) => el("th", { textContent, scope: "col" })));
  table.append(groups, names, ...rows.map(([name, values]) => {
    const tr = el("tr");
    tr.append(el("th", { textContent: name, scope: "row" }), ...columns.map(([k]) => el("td", { textContent: values[k] })));
    return tr;
  }));
  exploreTable.replaceChildren(table);
}
document.querySelector("#explore-run").addEventListener("click", runExplore);
document.querySelector("#explore-reset").addEventListener("click", () => { exploring = readExplore({ profile: exploring.profile }); exploreChanged(); });

// ── Voces: qué línea hace cada nota de la guitarra ──────────────────────────
// Con todos los fragmentos elegidos, la secuencia se lee en horizontal. La identidad de
// las voces, la búsqueda y las ediciones están en voices.js; aquí se pinta y se escribe
// el resultado en lo elegido, que sigue siendo la única secuencia que hay.

const voicesHint = document.querySelector("#voices-hint");
const voicesBody = document.querySelector("#voices-body");
const voicesMap = document.querySelector("#voices-map");
const voicesCell = document.querySelector("#voices-cell");
const voicesFacts = document.querySelector("#voices-facts");
const voicesBoard = document.querySelector("#voices-board");
const voicesCompare = document.querySelector("#voices-compare");
const voicesPlans = document.querySelector("#voices-plans");
const voicesWeights = document.querySelector("#voices-weights");
const voicesCount = document.querySelector("#voices-count");
const voicesStatus = document.querySelector("#voices-status");
const voicesWays = document.querySelector("#voices-ways");
const voicesUndo = document.querySelector("#voices-undo");

let lead = readLead(harmony.lead);
let voiceSel = null; // { voice, step }
let voicesPast = []; // { choices, base } antes de cada cambio
let voicesNow = null; // lo que hay pintado, para los gestos

const button = (textContent, title, onclick) => {
  const b = el("button", { type: "button", className: "apply", textContent, title });
  b.addEventListener("click", onclick);
  return b;
};

function renderVoices(fragments, key) {
  const midis = tuning.midis;
  const steps = fragments.map(chosenFor);
  const missing = steps.filter(x => !x).length;
  const ready = !missing && fragments.length > 1;
  voicesBody.hidden = !ready;
  voicesHint.textContent = ready
    ? "Cada nota de la guitarra, como una línea. Pulsa una para moverla, fijarla o decir de qué voz es."
    : fragments.length < 2 ? "Hacen falta al menos dos fragmentos para que haya movimiento."
    : `Elige acorde en todos los fragmentos (${missing === 1 ? "falta uno" : `faltan ${missing}`}), o un recorrido entero, para ver cómo se mueve cada voz.`;
  if (!ready) { voicesNow = null; voicesWays.replaceChildren(); delete voicesWays.dataset.about; return; }

  const base = fragments.map((f, i) => {
    const b = harmony.base[f.id];
    return b && b.tuning.join() === midis.join() ? b : steps[i];
  });
  const melody = fragments.map(f => f.main.midi);
  const bass = bassFor(piece, fragments);
  const map = linesOf(steps, midis);
  if (voiceSel && !map.lines[voiceSel.voice]?.[voiceSel.step]) voiceSel = null;
  // Cuántas voces se conducen: de fábrica, las que más se repiten en la secuencia.
  if (!lead.plans) {
    const sizes = steps.map(s => s.frets.filter(f => f >= 0).length);
    const usual = sizes.toSorted((a, b) => sizes.filter(x => x === b).length - sizes.filter(x => x === a).length)[0];
    lead.plans = Array.from({ length: Math.min(6, Math.max(3, usual)) }, () => makePlan());
  }
  voicesNow = { fragments, steps, base, melody, bass, key, map };

  const heads = steps.map((s, i) => {
    const d = describe(s.symbol, s.frets, fragments[i], midis);
    return { position: compactSvg(d) && d.position, title: d.symbol, sub: `suena ${d.joint}` };
  });
  voicesMap.innerHTML = contourSvg(map.lines, heads, {
    sel: voiceSel,
    roles: cellRoles(map.lines, steps, midis),
    outside: [{ cls: "melody", midis: melody }, ...(bass ? [{ cls: "bass", midis: bass }] : [])],
  });
  renderVoiceCell();
  renderCompare();
  renderPlans();
  renderWays();
}

// Escribir una secuencia nueva: se puede deshacer, y la propuesta de partida no se toca.
// Con `fresh`, sí: es una solución nueva entera, y pasa a ser ella la de partida.
function setSteps(next, { fragments = voicesNow.fragments, fresh = false } = {}) {
  if (!next) return;
  voicesPast.push({ choices: harmony.choices, base: harmony.base });
  edits.push("voices");
  harmony.choices = { ...harmony.choices };
  harmony.base = { ...harmony.base };
  fragments.forEach((f, i) => {
    const { symbol, under = null, frets, seats = null, locked = [], shift = null } = next[i];
    const c = { symbol, under: symbol ?? under, frets, seats, locked, shift, tuning: [...tuning.midis] };
    harmony.choices[f.id] = c;
    if (fresh) harmony.base[f.id] = c;
    else harmony.base[f.id] ??= voicesNow.base[i];
  });
  warn("");
  voicesChanged();
}
// Repinta y deja el foco en la nota que se estaba tocando.
function voicesChanged() {
  const here = scoreBox.contains(document.activeElement);
  harmonyPicked();
  if (!here) voicesMap.querySelector(".picked")?.focus({ preventScroll: true });
}
// Los avisos se dicen donde se esté tocando: abajo y en el arreglo.
const warn = text => { voicesStatus.textContent = scoreStatus.textContent = text; };

function moveVoice(v, k, d) {
  const { steps, map } = voicesNow, midi = map.lines[v][k].midi + d;
  const next = setVoicePitch(steps, k, v, midi, tuning.midis);
  if (next) setSteps(next);
  else warn(`${pitchName(midi)} no tiene dónde ponerse en este mástil sin quitar otra nota.`);
}

// Una nota de guitarra: cuál es y todo lo que se le puede hacer. Lo usan el mapa de voces y el arreglo.
function voiceTools(v, k) {
  const { steps, map, fragments } = voicesNow;
  const midis = tuning.midis, c = map.lines[v][k];
  const move = d => moveVoice(v, k, d);
  const title = el("p", { className: "head" });
  title.append(el("strong", { className: `v${v}`, textContent: `${voiceName(v, map.n)}, ${pitchName(c.midi)}` }),
    ` · ${6 - c.string}ª cuerda, ${c.fret ? `traste ${c.fret}` : "al aire"}, con ${fragments[k].main.name}`);
  const acts = el("p", { className: "cuts" });
  acts.append(
    button("−1", "Bajar esta nota un semitono", () => move(-1)),
    button("+1", "Subir esta nota un semitono", () => move(1)),
    button("−2", "Bajarla un tono", () => move(-2)),
    button("+2", "Subirla un tono", () => move(2)),
    button(c.locked ? "soltar" : "fijar", "Al conducir, esta nota no se toca", () => setSteps(toggleLock(steps, k, v, midis))),
    button("que sea pedal", `Pedir que esta voz se quede en ${pitchName(c.midi)}`, () => {
      if (lead.plans.length !== map.n) lead.plans = Array.from({ length: Math.max(3, map.n) }, () => makePlan());
      lead.plans[v] = makePlan("pedal", { note: c.midi });
      leadChanged();
      runLead();
    }),
  );
  // Las mismas alturas en otras cuerdas: la que sigue a la que está puesta.
  const others = fingerings(steps, k, midis);
  const at = others.findIndex(o => o.frets.join() === steps[k].frets.join());
  if (others.length > (at < 0 ? 0 : 1)) {
    acts.append(button("mismas notas, otra digitación", "Cambia la mano y no lo que suena", () => setSteps(steps.with(k, others[(at + 1) % others.length]))));
  }
  const swap = el("select", { title: "Desde este acorde, las dos voces cambian de línea. No cambia ninguna nota" });
  swap.append(el("option", { value: "", textContent: "desde aquí es…" }),
    ...map.lines.map((_, u) => u).filter(u => u !== v).map(u => el("option", { value: u, textContent: `la ${voiceName(u, map.n)}`.replace("la bajo", "el bajo") })));
  swap.addEventListener("change", () => {
    const u = Number(swap.value);
    voiceSel = { voice: u, step: k };
    if (pick?.who === v) pick = { ...pick, who: u };
    setSteps(swapVoices(steps, k, v, u, midis));
  });
  // La línea entera, con su dibujo: a otra altura o vuelta del revés.
  const whole = el("select", { title: "Mueve todas las notas de esta voz a la vez" });
  const shifts = [["", "la línea…"], ["-1,0", "entera, un semitono abajo"], ["1,0", "entera, un semitono arriba"], ["-12,0", "entera, una octava abajo"], ["12,0", "entera, una octava arriba"],
    ...(k ? [[`-1,${k}`, "desde aquí, un semitono abajo"], [`1,${k}`, "desde aquí, un semitono arriba"]] : []), ["flip", "del revés: donde sube, que baje"]];
  whole.append(...shifts.map(([value, textContent]) => el("option", { value, textContent })));
  whole.addEventListener("change", () => {
    const next = whole.value === "flip" ? invertLine(steps, v, midis) : shiftLine(steps, v, ...(([d, from]) => [Number(d), midis, Number(from)])(whole.value.split(",")));
    if (next) setSteps(next);
    else { warn("Alguna nota de la línea no tiene dónde ponerse sin quitar otra: se queda como estaba."); whole.value = ""; }
  });
  // Con ritmo, una voz puede llegar tarde a su acorde (un retardo) o antes (una anticipación).
  if (k && c.delta && !c.gap && fragments[k].at !== undefined) {
    const arrive = el("select", { title: "Cuándo llega esta voz a su nota, respecto al acorde" });
    const now = steps[k].shift?.[v] ?? 0;
    const fits = [-2, -1, -0.5, -0.25, 0, 0.25, 0.5, 1, 1.5, 2, 3].filter(d => (d > 0 ? d < fragments[k].duration : -d < fragments[k - 1].duration));
    arrive.append(...fits.map(d => el("option", { value: d, textContent: !d ? "llega a tiempo" : `llega una ${figureName(Math.abs(d))} ${d > 0 ? "tarde" : "antes"}` })));
    arrive.value = now;
    arrive.addEventListener("change", () => setSteps(setShift(steps, k, v, Number(arrive.value), midis)));
    acts.append(" ", arrive);
  }
  acts.append(" ", button("escuchar sola", `Oír solo ${voiceName(v, map.n)}`, () => {
    player.stop();
    if (preview) { preview = null; renderScore(fragments, voicesNow.key); }
    player.only(v);
    player.play();
  }));
  const role = cellRoles(map.lines, steps, midis)[v][k];
  if (role) title.append(` · ${NOTE_ROLES[role]}, no es de ${steps[k].symbol ?? steps[k].under}`);
  acts.append(" ", swap, " ", whole);
  return [title, acts];
}

function renderVoiceCell() {
  const { melody, bass, map } = voicesNow;
  const midis = tuning.midis;
  voicesCell.replaceChildren();
  voicesFacts.replaceChildren();
  voicesBoard.hidden = !voiceSel;
  if (!voiceSel) return;
  const { voice: v, step: k } = voiceSel;
  const [title, acts] = voiceTools(v, k);
  acts.append(" ", button("cerrar", "Dejar de mirar esta voz", () => { voiceSel = null; pick = null; renderHarmony(); }));
  voicesCell.append(title, acts);

  // La línea frente a la melodía, y en el mástil.
  const facts = (name, line) => {
    const row = el("p", { className: "relations" });
    row.append(el("span", { textContent: `Frente ${name}:` }));
    against(map.lines[v], line).forEach((r, i) => {
      if (!r) return;
      row.append(el("span", {
        className: r.kind,
        textContent: `${r.motion ? `${MOTIONS[r.motion]} → ` : ""}${map.lines[v][i].note} ${r.degree}${r.resolves ? " (se resuelve)" : ""}`,
        title: `${pitchName(map.lines[v][i].midi)} con ${pitchName(line[i])}`,
      }));
    });
    return row;
  };
  voicesFacts.append(facts("a la melodía", melody), ...(bass ? [facts("al bajo externo", bass)] : []));
  const spots = new Map();
  map.lines[v].forEach((x, i) => {
    if (!x) return;
    const id = `${x.string},${x.fret}`;
    const m = spots.get(id) ?? { string: x.string, fret: x.fret, orders: [], here: false };
    m.orders.push(i + 1);
    m.here ||= i === k;
    spots.set(id, m);
  });
  voicesBoard.innerHTML = fretboardSvg([], {
    tuning: midis,
    marks: [...spots.values()].map(m => ({ ...m, cls: m.here ? "placed selected" : "placed", tag: m.orders.length > 3 ? `${m.orders[0]}…${m.orders.at(-1)}` : m.orders.join("·") })),
  });
}

// Lo que ha salido, en palabras. Primero lo que se oye y luego lo que hace la mano.
function reportText(r) {
  const { music: m, hand: h } = r;
  const some = (n, one, many) => n && plural(n, one, many);
  return [
    ["Se oye", [
      `${plural(m.moved, "semitono", "semitonos")} de movimiento en total`,
      some(m.held, "nota que se queda", "notas que se quedan"), some(m.chromatic, "paso de semitono", "pasos de semitono"),
      some(m.leaps, "salto", "saltos"), some(m.contrary, "movimiento contrario a la melodía", "movimientos contrarios a la melodía"),
      some(m.parallel, "movimiento en paralelo", "movimientos en paralelo"), some(m.suspended, "retardo", "retardos"), some(m.anticipated, "anticipación", "anticipaciones"),
      some(m.crossed, "cruce", "cruces"), some(m.rubs, "roce con la melodía", "roces con la melodía"),
      some(m.resolved, "tensión que se resuelve", "tensiones que se resuelven"),
    ]],
    ["En la mano", [
      h.shift ? `${plural(h.shift, "traste", "trastes")} de recorrido` : "no se desplaza",
      some(h.still, "cuerda sin tocar", "cuerdas sin tocar"), some(h.strings, "voz que cambia de cuerda", "voces que cambian de cuerda"),
      some(h.open, "cuerda al aire", "cuerdas al aire"),
      h.hard && `${plural(h.hard, "acorde al que la mano no llega", "acordes a los que la mano no llega")}`,
    ]],
  ].map(([name, parts]) => p("why", `${name}: ${parts.filter(Boolean).join(", ")}.`));
}

// Una voz por renglón, con sus notas seguidas.
function linesText(steps) {
  const { lines, n } = linesOf(steps, tuning.midis);
  const box = el("div", { className: "voicetext" });
  lines.forEach((l, v) => {
    const row = el("p", {});
    row.append(el("span", { className: `v${v}`, textContent: voiceName(v, n) }), ` ${l.map(c => (c ? pitchName(c.midi) : "–")).join(" ")}`);
    box.append(row);
  });
  return box;
}

// Qué pasa ahí, en frases: las saca counterpoint.js de las notas, así que al retocar cambian.
function storyList(steps, { fragments, key }, count = 5) {
  const ul = el("ul", { className: "story" });
  ul.append(...highlights(storyOf(steps, { fragments, key, tuning: tuning.midis }), count).map(x => el("li", { textContent: x.text })));
  return ul;
}

const sameFrets = (a, b) => a.every((s, i) => s.frets.join() === b[i].frets.join());

function renderCompare() {
  const { steps, base, melody } = voicesNow;
  const block = (name, list, ...extra) => {
    const li = el("li");
    const head = el("p", { className: "head" });
    head.append(name, " ", listenButton(name, list, voicesNow.fragments), ...extra);
    li.append(head, linesText(list), storyList(list, voicesNow), ...reportText(report(list, tuning.midis, melody)));
    return li;
  };
  const changed = !sameFrets(steps, base);
  const unreachable = steps.flatMap((s, i) => (playable(s.frets) ? [] : [voicesNow.fragments[i].main.name]));
  voicesCompare.replaceChildren(
    block(changed ? "Ahora" : "Tal como está", steps),
    ...(changed ? [block("La propuesta de partida", base, " ", button("volver a ella", "Dejar los acordes como se eligieron", () => setSteps(base)))] : []),
  );
  if (unreachable.length) voicesCompare.firstChild.append(p("why", `Con cuatro dedos no se llega al acorde de ${unreachable.join(", ")}.`));
  voicesUndo.disabled = !voicesPast.length;
}

const leadChanged = () => {
  harmony.lead = lead;
  saveHarmony();
};

// Una fila por voz: qué se le pide, y lo que haga falta para que se entienda.
function renderPlans() {
  const { plans, weights } = lead;
  const n = plans.length;
  voicesCount.value = n;
  voicesPlans.replaceChildren(...plans.map((plan, v) => {
    const li = el("li");
    const pick = (value, options, set, label) => {
      const s = el("select", { ariaLabel: label });
      s.append(...options.map(([val, text]) => el("option", { value: val, textContent: text })));
      s.value = value;
      s.addEventListener("change", () => { set(s.value); leadChanged(); renderPlans(); });
      return s;
    };
    li.append(el("span", { className: `v${v} name`, textContent: voiceName(v, n) }), " ",
      pick(plan.type, Object.entries(BEHAVIORS).map(([id, b]) => [id, b.name]), x => { plans[v] = { ...plan, type: x }; }, `Qué hace la ${voiceName(v, n)}`));
    const b = BEHAVIORS[plan.type];
    if (b.ref) {
      li.append(" ", pick(plan.ref, [["melody", "la melodía"], ...plans.map((_, u) => [u, `la ${voiceName(u, n)}`]).filter(([u]) => u !== v)],
        x => { plans[v] = { ...plan, ref: x === "melody" ? x : Number(x) }; }, "Respecto a qué"));
    }
    if (b.dir) li.append(" ", pick(plan.dir, [[-1, "hacia abajo"], [1, "hacia arriba"]], x => { plans[v] = { ...plan, dir: Number(x) }; }, "Hacia dónde"));
    if (b.note) {
      const open = tuning.midis.map((m, i) => [m, `${pitchName(m)}, la ${6 - i}ª al aire`]).reverse();
      const mine = plan.note !== null && !open.some(([m]) => m === plan.note) ? [[plan.note, pitchName(plan.note)]] : [];
      li.append(" ", pick(plan.note ?? "", [["", "la nota con la que empiece"], ...mine, ...open], x => { plans[v] = { ...plan, note: x === "" ? null : Number(x) }; }, "Qué nota"));
    }
    li.append(" ", button("mover solo esta", `Conducir la ${voiceName(v, n)} y dejar las demás como están`.replace("la bajo", "el bajo"), () => {
      const out = conductVoice(v, { ...leadArgs(), plans });
      if (out && !sameFrets(out.steps, voicesNow.steps)) setSteps(out.steps);
      else voicesStatus.textContent = out ? "Con los demás acordes quietos, no encuentra nada mejor para esa voz." : "No sale moviendo solo esa voz: hacen falta las mismas voces en todos los acordes, y tantas como filas hay aquí.";
    }));
    return li;
  }));
  // Los acordes ya están puestos: lo que pesa al buscarlos no pinta nada aquí.
  voicesWeights.replaceChildren(...weightSliders(weights, k => !WEIGHTS[k].search && (k !== "bass" || voicesNow?.bass), () => { leadChanged(); renderWays(); }));
}

const weightSliders = (weights, shown, changed) => Object.entries(WEIGHTS).filter(([k]) => shown(k)).map(([k, w]) => {
  const label = el("label", { textContent: w.name });
  const range = el("input", { type: "range", min: 0, max: 100, step: 5, value: weights[k] * 100 });
  range.addEventListener("change", () => { weights[k] = range.value / 100; changed(); });
  label.append(range);
  return label;
});

// Lo que se conduce es la armonización de partida, con lo que se haya fijado a mano.
const leadArgs = () => ({
  steps: voicesNow.steps.map((s, i) => ({ ...s, symbol: voicesNow.base[i].symbol ?? voicesNow.base[i].under ?? describe(null, voicesNow.base[i].frets, voicesNow.fragments[i], tuning.midis).symbol })),
  fragments: voicesNow.fragments, weights: lead.weights, opt: harmony.opt, tuning: tuning.midis, bass: voicesNow.bass,
});

function runLead() {
  const out = conduct({ ...leadArgs(), plans: lead.plans });
  if (out) setSteps(out.steps);
  else voicesStatus.textContent = `No sale con ${lead.plans.length} voces en todos los acordes${voicesNow.steps.some(s => s.locked.length) ? " y lo que has fijado" : ""}. Prueba con otro número.`;
}

let waysRun = 0;
function renderWays() {
  const { base, steps, fragments, bass } = voicesNow;
  const n = lead.plans.length;
  // Dependen de la partida, no de lo que se esté retocando, salvo lo fijado.
  const locks = steps.some(s => s.locked.length) ? steps.map(s => [s.frets, s.locked, s.seats]) : null;
  const about = JSON.stringify([base.map(b => [b.symbol, b.frets]), locks, n, lead.weights, harmony.opt, tuning.midis, bass, fragmentsKey(fragments)]);
  if (voicesWays.dataset.about === about) return;
  // Son varias secuencias enteras: si son largas, no se buscan hasta que se vayan a ver.
  if (melodyBox.classList.contains("wide") || (fragments.length > 24 && laterFor(voicesWays))) {
    waysRun++;
    voicesWays.replaceChildren(p("why", "Se buscan al llegar aquí."));
    delete voicesWays.dataset.about;
    return;
  }
  voicesWays.dataset.about = about;
  const run = ++waysRun;
  const args = leadArgs();
  if (!locks) args.steps = args.steps.map((s, i) => ({ ...base[i], symbol: s.symbol }));
  // Una manera que apenas se distingue de la partida o de otra ya puesta no ayuda a comparar.
  const cards = [], known = [base];
  if (!voicesWays.children.length) voicesWays.replaceChildren(p("why", "Buscando maneras…"));
  const next = i => {
    if (run !== waysRun || !voicesNow) return;
    if (i === STRATEGIES.length) {
      voicesWays.replaceChildren(...(cards.length ? cards : [p("why", known.length > 1 ? "Con estos acordes todas salen casi como la de partida." : `Con ${n} voces no sale ninguna en estos acordes: prueba con otro número.`)]));
      return;
    }
    const out = strategy(STRATEGIES[i], n, args);
    if (out && known.every(x => distance(x, out.steps, tuning.midis) > 0.1)) cards.push(wayCard(STRATEGIES[i], out, fragments));
    if (out) known.push(out.steps);
    setTimeout(next, 0, i + 1);
  };
  setTimeout(next, laterFor(voicesWays), 0);
}

new IntersectionObserver(seen => { if (seen.at(-1).isIntersecting && voicesNow) renderWays(); }).observe(voicesWays);

const wayCard = (s, out, fragments) => solutionCard({ name: s.name, why: s.why, steps: out.steps, fragments, key: voicesNow.key, count: 3 }, () => {
  lead.plans = out.plans.map(plan => ({ ...plan }));
  leadChanged();
  setSteps(out.steps);
});

// Una secuencia entera para comparar: diagramas, líneas, qué pasa en ella y los números.
function solutionCard({ name, why, steps, fragments, key, count }, pick) {
  const li = el("li");
  const head = el("p", { className: "head" });
  const [send, answer] = sendParts(name, steps, fragments);
  head.append(name, " ", listenButton(name, steps, fragments), " ", button("elegir", `Poner esta: ${name.toLowerCase()}`, pick), " ", send);
  const chart = steps.map((x, i) => {
    const d = describe(x.symbol, x.frets, fragments[i], tuning.midis);
    return { ...x, sounding: d.symbol, changed: x.altered, joint: d.joint };
  });
  li.append(head, answer, p("why", why), chartOf(chart, { midis: tuning.midis, under: x => (x.altered ? `sobre ${x.under}` : `suena ${x.joint}`) }), linesText(steps),
    storyList(steps, { fragments, key }, count), ...reportText(report(steps, tuning.midis, fragments.map(f => f.main.midi))));
  return li;
}

voicesMap.addEventListener("click", e => {
  const node = e.target.closest(".vnode");
  if (!node) return;
  voiceSel = { voice: Number(node.dataset.voice), step: Number(node.dataset.step) };
  warn("");
  if (now) pick = { who: voiceSel.voice, at: now.score.chords[voiceSel.step].start };
  renderVoices(voicesNow.fragments, voicesNow.key);
  drawPick();
  voicesMap.querySelector(".picked")?.focus({ preventScroll: true });
});
voicesMap.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const node = e.target.closest(".vnode");
  if (!node) return;
  e.preventDefault();
  node.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
document.querySelector("#voices-lead").addEventListener("click", runLead);
voicesCount.addEventListener("change", () => {
  const n = Number(voicesCount.value);
  // La de arriba y el bajo siguen siendo ellas; las que sobran o faltan son de dentro.
  const old = lead.plans, inner = old.slice(1, -1);
  lead.plans = [old[0], ...Array.from({ length: n - 2 }, (_, i) => inner[i] ?? makePlan()), old.at(-1)]
    .map(plan => (plan.ref !== "melody" && plan.ref >= n ? { ...plan, ref: "melody" } : plan));
  leadChanged();
  renderPlans();
  renderWays();
});
voicesUndo.addEventListener("click", () => {
  undoVoices();
});
function undoVoices() {
  forget("voices");
  Object.assign(harmony, voicesPast.pop());
  voicesChanged();
}

// ── Pestaña "Canción": título e intérprete → progresiones por partes ────────

const songQuery = document.querySelector("#song-query");
const songStatus = document.querySelector("#song-status");
const songResults = document.querySelector("#song-results");
const songSections = document.querySelector("#song-sections");

// Autocompletado con <datalist>: el desplegable, las teclas y el filtrado los
// pone el navegador; aquí solo se rellenan las opciones con un pequeño debounce.
// ponytail: sin dropdown propio; si el datalist nativo se queda corto, hacerlo a mano
const songSuggest = document.querySelector("#song-suggest");
let suggestTimer;
songQuery.addEventListener("input", () => {
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(async () => {
    const typed = songQuery.value;
    const list = await suggestions(typed);
    if (songQuery.value !== typed) return; // respuesta tardía: ya se teclea otra cosa
    songSuggest.replaceChildren(...list.map(s => el("option", { value: s })));
  }, 200);
});

// Una respuesta que llega tarde, cuando ya se teclea otra cosa, no debe pintar
// nada: cada búsqueda se queda con su número y solo pinta la de turno.
let searching = 0;

document.querySelector("#song-form").addEventListener("submit", e => {
  e.preventDefault();
  songResults.replaceChildren();
  songSections.replaceChildren();
  songStatus.textContent = "";
  const text = songQuery.value.trim();
  if (!text) return;
  const mine = ++searching;
  songStatus.textContent = "Buscando…";
  onUltimateGuitar(text, mine);
});

async function onUltimateGuitar(text, mine) {
  try {
    const results = await searchSongs(text);
    if (mine !== searching) return;
    songStatus.textContent = results.length ? "" : "Sin transcripciones de acordes para esa búsqueda.";
    for (const r of results.slice(0, 10)) {
      const li = document.createElement("li");
      li.dataset.url = r.url;
      li.append(
        el("strong", { textContent: r.song }),
        ` — ${r.artist} `,
        el("small", {
          textContent: `★ ${r.rating?.toFixed(1) ?? "?"} (${r.votes} votos)`,
        }),
      );
      songResults.append(li);
    }
  } catch (err) {
    if (mine === searching) songStatus.textContent = err.message;
  }
}

// Las partes de una canción, venga de donde venga. Cada una se puede usar como
// progresión o guardar en el cancionero sin pasar por usarla, que al mirar una
// canción interesa quedarse con dos o tres de golpe.
function renderSections(meta, sections, titulo) {
  songSections.replaceChildren(el("h3", { textContent: titulo }));
  for (const sec of sections) {
    const box = el("div", { className: "section" });
    box.append(el("strong", { textContent: sec.name }));
    const chords = el("div", { className: "chords" });
    for (const sym of sec.chords) chords.append(chordSpan(sym));
    const theirs = { ...meta, part: sec.name };
    const use = el("button", { type: "button", textContent: "Usar" });
    use.addEventListener("click", () => useSection(theirs, sec.chords));
    const keep = el("button", { type: "button", textContent: "Guardar" });
    keep.addEventListener("click", () => {
      const msg = saveToLibrary(theirs, sec.chords);
      if (!msg) return;
      keep.textContent = msg;
      keep.disabled = true;
    });
    chords.append(use, keep);
    box.append(chords);
    songSections.append(box);
  }
}

songResults.addEventListener("click", async e => {
  const li = e.target.closest("[data-url]");
  if (!li) return;
  songSections.replaceChildren();
  songStatus.textContent = "Cargando acordes…";
  try {
    const s = await fetchSong(li.dataset.url);
    songStatus.textContent = "";
    renderSections(
      { song: s.song, artist: s.artist, key: s.key, url: li.dataset.url },
      s.sections,
      `${s.song} — ${s.artist}${s.key ? ` · tonalidad ${s.key}` : ""}`,
    );
  } catch (err) {
    songStatus.textContent = err.message;
  }
});

// ── Cancionero: las progresiones que se guardan en este navegador ───────────

const songBox = document.querySelector("#song-box");
const libraryBox = document.querySelector("#library-box");
document.querySelector("#open-song").addEventListener("click", () => songBox.showModal());
document.querySelector("#open-library").addEventListener("click", () => libraryBox.showModal());
for (const b of document.querySelectorAll("dialog .close")) {
  b.addEventListener("click", () => b.closest("dialog").close());
}
const libraryList = document.querySelector("#library-list");
const libraryCount = document.querySelector("#library-count");
const libraryStatus = document.querySelector("#library-status");
const librarySong = document.querySelector("#library-song");
const libraryPart = document.querySelector("#library-part");

let lib = readLibrary();

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Toda escritura pasa por aquí: si el navegador no deja guardar, la pantalla no
// puede quedarse enseñando un cancionero que en realidad no se ha almacenado.
const commit = (next, done = "") => {
  try {
    writeLibrary(next);
  } catch (err) {
    libraryStatus.textContent = err.message;
    return false;
  }
  lib = next;
  renderLibrary();
  libraryStatus.textContent = done;
  return true;
};

// Usar una parte: la progresión sube al campo de arriba y de ahí sigue el camino
// de siempre —requestSubmit escribe el hash, y el hash es lo que pinta—, así que
// el cancionero no es una segunda fuente de verdad, solo otra forma de rellenarlo.
function useSection(meta, chords) {
  input.value = chords.join(" ");
  songContext = {
    ...meta,
    label: `${meta.song}${meta.artist ? ` — ${meta.artist}` : ""} · ${meta.part}`,
    chords: input.value,
  };
  // El formulario de guardar queda apuntando a esta parte: retocar la progresión
  // y volver a guardarla actualiza la que ya está, sin teclear los nombres otra vez.
  librarySong.value = meta.song;
  libraryPart.value = meta.part;
  songBox.close(); // los diálogos se cierran: la progresión ya está en la columna
  libraryBox.close();
  form.requestSubmit();
}

// Devuelve qué contarle al usuario, o null si no se ha podido guardar (que con
// localStorage pasa de verdad: cuota llena o almacenamiento desactivado).
function saveToLibrary(meta, chords) {
  let next, added;
  try {
    ({ lib: next, added } = saveSection(lib, meta, { name: meta.part, chords }));
  } catch (err) {
    libraryStatus.textContent = err.message;
    if (!libraryBox.open) libraryBox.showModal();
    return null;
  }
  if (!commit(next)) {
    if (!libraryBox.open) libraryBox.showModal();
    return null;
  }
  return added ? "Guardada" : "Ya la tenías";
}

function renderLibrary() {
  const parts = lib.songs.reduce((n, s) => n + s.sections.length, 0);
  libraryCount.textContent = parts
    ? `(${plural(lib.songs.length, "canción", "canciones")}, ${plural(parts, "parte", "partes")})`
    : "";

  libraryList.replaceChildren();
  // Por título, que es lo primero que se lee de cada línea; el intérprete solo
  // desempata. Ordenar por intérprete pondría delante las progresiones propias,
  // que no tienen ninguno. El orden en que se guardaron se queda en el fichero,
  // donde lo que importa es que exportar dos veces dé lo mismo.
  const songs = [...lib.songs].sort((a, b) => a.song.localeCompare(b.song) || a.artist.localeCompare(b.artist));
  // Compacto: una línea por canción y las partes como chips con solo el nombre.
  // Pulsar el chip carga la parte; la progresión se ve en el tooltip, y para
  // leerla con calma ya está la cabecera tras cargarla. La × quita esa parte.
  for (const s of songs) {
    const key = songKey(s);
    const block = el("div", { className: "libsong" });
    const head = document.createElement("h3");
    head.append(s.song);
    const detail = [s.artist, s.key && `tonalidad ${s.key}`].filter(Boolean).join(" · ");
    if (detail) head.append(el("small", { textContent: `— ${detail}` }));
    const dropSong = el("button", { type: "button", textContent: "Borrar" });
    dropSong.addEventListener("click", () => commit(removeSong(lib, key), `Borrada "${s.song}".`));
    head.append(dropSong);
    block.append(head);

    const parts = el("div", { className: "parts" });
    s.sections.forEach((sec, i) => {
      const chip = el("span", { className: "part" });
      const meta = { song: s.song, artist: s.artist, key: s.key, url: s.url, part: sec.name };
      const use = el("button", { type: "button", className: "use", textContent: sec.name });
      use.addEventListener("click", () => useSection(meta, sec.chords));
      const drop = el("button", {
        type: "button", className: "x", textContent: "×", title: `Quitar "${sec.name}"`,
      });
      drop.addEventListener("click", () => commit(removeSection(lib, key, i), `Quitada la parte "${sec.name}".`));
      chip.append(use, drop, el("span", {
        className: "tip", textContent: sec.chords.join(" "),
      }));
      parts.append(chip);
    });
    block.append(parts);
    libraryList.append(block);
  }
}

// Guardar lo que hay escrito arriba, que es la vía para las progresiones propias:
// las de Ultimate Guitar ya tienen su botón junto a cada parte.
document.querySelector("#library-form").addEventListener("submit", e => {
  e.preventDefault();
  let progression;
  try {
    progression = parseProgression(input.value);
  } catch (err) {
    libraryStatus.textContent = err.message;
    return;
  }
  if (!progression.length) {
    libraryStatus.textContent = "Escribe primero una progresión ahí arriba y luego guárdala con un nombre.";
    return;
  }
  const song = librarySong.value.trim();
  if (!song) {
    librarySong.focus();
    libraryStatus.textContent = "Ponle nombre a la canción para poder encontrarla luego.";
    return;
  }
  // Si el nombre coincide con el de la canción cargada se conservan sus datos:
  // retocar una progresión traída de Ultimate Guitar y volver a guardarla no
  // debería perder el intérprete ni el enlace de la transcripción.
  const from = songContext?.song === song ? songContext : {};
  const meta = { song, artist: from.artist ?? "", key: from.key, url: from.url, part: libraryPart.value.trim() };
  const msg = saveToLibrary(meta, progression.map(c => c.symbol));
  if (msg) libraryStatus.textContent = `${msg}: ${song} · ${meta.part || "Progresión"}.`;
});

// Descargar y cargar son lo que compensa que el cancionero viva en un navegador:
// la copia de seguridad, el paso a otro dispositivo y la manera de compartirlo.
document.querySelector("#library-download").addEventListener("click", () => {
  if (!lib.songs.length) {
    libraryStatus.textContent = "El cancionero está vacío: no hay nada que descargar.";
    return;
  }
  const url = URL.createObjectURL(new Blob([libraryJson(lib)], { type: "application/json" }));
  const a = el("a", { href: url, download: "cancionero-jangle.json" });
  a.click();
  URL.revokeObjectURL(url);
  libraryStatus.textContent = "Descargado cancionero-jangle.json.";
});

document.querySelector("#library-file").addEventListener("change", async e => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = ""; // sin esto, cargar dos veces el mismo fichero no vuelve a disparar el evento
  try {
    const { lib: incoming, dropped } = parseLibrary(await file.text());
    const { lib: next, songs, sections } = mergeLibrary(lib, incoming);
    const notice = dropped ? ` Se ha descartado ${plural(dropped, "entrada por el formato", "entradas por el formato")}.` : "";
    if (!songs && !sections) {
      libraryStatus.textContent = `Ese cancionero ya lo tenías entero: no hay nada nuevo que añadir.${notice}`;
      return;
    }
    commit(next, `Cargado: ${plural(songs, "canción nueva", "canciones nuevas")} y ${plural(sections, "parte nueva", "partes nuevas")}.${notice}`);
  } catch (err) {
    libraryStatus.textContent = err.message;
  }
});

renderIdent();
renderMelody();
renderLibrary();

// Al cargar o navegar por el historial, la progresión de la URL manda.
function applyHash() {
  const p = decodeURIComponent(location.hash.slice(1)).replaceAll("-", " ").trim();
  if (p && p !== input.value.trim()) {
    input.value = p;
    form.requestSubmit();
  }
}
window.addEventListener("hashchange", applyHash);
applyHash();

// ── Pedir una progresión común ──────────────────────────────────────────────
// La tercera manera de rellenar el campo, para componer: cuando todavía no hay
// progresión. Las firmas más frecuentes del tomo, realizadas en el tono que se
// pida y cribadas por cuánto dan de sí en la guitarra (progressions.js).
const suggestBox = document.querySelector("#suggest-box");
const suggestKey = document.querySelector("#suggest-key");
const suggestLength = document.querySelector("#suggest-length");
const suggestRare = document.querySelector("#suggest-rare");
const suggestStatus = document.querySelector("#suggest-status");
const suggestResults = document.querySelector("#suggest-results");
// Mayores y sus relativos menores. «En Em» es «en Sol alrededor del Em»: la
// app solo sabe de mayores, y el menor es lo que arranca y gira sobre el vi.
suggestKey.append(
  ...KEYS.map(k => el("option", { value: k, textContent: k })),
  ...MINORS.map(m => el("option", { value: m, textContent: m })),
);
const chosenKey = () => (MINORS.includes(suggestKey.value)
  ? { key: MINORS.indexOf(suggestKey.value), minor: true }
  : { key: KEYS.indexOf(suggestKey.value), minor: false });

// El fichero se pide la primera vez que hace falta, no al cargar: son 124 KB
// que la mayoría de las visitas no van a usar. Si falla, se vuelve a intentar.
let corpus = null;
const corpusReady = () => corpus ??= fetch("progressions.json")
  .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
  .catch(err => { corpus = null; throw err; });

const suggestPart = document.querySelector("#suggest-part");

// Lo que hay en el campo, si es una progresión: es de lo que «otra parte» parte.
const written = () => {
  try { return parseProgression(input.value).map(c => c.symbol); } catch { return []; }
};

document.querySelector("#open-suggest").addEventListener("click", () => {
  // El tono de partida es el de lo que ya hay escrito; sin nada, Sol, que es
  // donde la guitarra suena más sola.
  const have = written();
  // Si lo escrito arranca en el relativo menor de su tono, se ofrece en menor.
  suggestKey.value = transposeBox.hidden ? "G"
    : have.length && readChord(have[0]) === `${(currentKey + 9) % 12}m` ? MINORS[currentKey]
    : KEYS[currentKey];
  suggestPart.hidden = !have.length;
  suggestBox.showModal();
  corpusReady().catch(() => {});
});

document.querySelector("#suggest-form").addEventListener("submit", e => { e.preventDefault(); askCommon(null); });
// Otra parte de la misma canción, en barato: comparte acordes con la que hay,
// arranca en otro y no es el mismo bucle girado (related, en progressions.js).
suggestPart.addEventListener("click", () => askCommon(written()));

async function askCommon(from) {
  suggestResults.replaceChildren();
  suggestStatus.textContent = "Buscando…";
  await dbReady;
  let data;
  try { data = await corpusReady(); } catch { suggestStatus.textContent = "No se ha podido cargar el tomo de progresiones."; return; }
  const { key, minor } = chosenKey();
  const list = propose(db, data, { key, minor, length: Number(suggestLength.value), rare: suggestRare.value / 100, from: from?.length ? from : null });
  const how = db ? "de más a menos cuerdas al aire por acorde, una vez adornada" : "sin las posiciones de guitarra no hay criba: van por frecuencia";
  suggestStatus.textContent = !list.length ? "No ha salido ninguna: prueba otra vez."
    : from?.length ? `Comparten acordes con ${from.join(" ")} y arrancan en otro sitio; ${how}. Pulsa una para usarla.`
    : `${how[0].toUpperCase()}${how.slice(1)}. Pulsa una para usarla.`;
  for (const s of list) {
    const li = el("li");
    li.append(
      el("strong", { textContent: s.chords.join(" ") }),
      el("span", { className: "why", textContent: ` ${s.roman} · ${s.total.toLocaleString("es")} canciones${s.open === null ? "" : ` · ${s.open.toFixed(1)} al aire por acorde`}` }),
    );
    li.addEventListener("click", () => useSuggestion(s, suggestKey.value, !!from?.length));
    suggestResults.append(li);
  }
}

// Igual que usar una parte de canción: al campo, y de ahí el camino de siempre.
function useSuggestion(s, keyName, part) {
  input.value = s.chords.join(" ");
  songContext = {
    label: `${part ? "Otra parte" : "Progresión común"} · ${s.roman} en ${keyName} · ${s.total.toLocaleString("es")} canciones en el tomo`,
    chords: input.value,
  };
  suggestBox.close();
  form.requestSubmit();
}
