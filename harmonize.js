import { Chord, Note } from "tonal";
import { noteName } from "./notes.js";
import { detectKey, parseProgression } from "./rules.js";
import { generateShapes, voicingOf } from "./generate.js";
import { readings, degreeName, COMMON } from "./identify.js";
import { linkCost, openStrings } from "./reharm.js";
import { splitsOf } from "./melody.js";
import { timeline, rhythmOf, spansOf, strength } from "./time.js";

// Armonizar una melodía: qué puede tocar la guitarra debajo (o encima) de una voz
// que ya está puesta. Cuatro cosas distintas, que no se mezclan:
//
// - la melodía y el bajo, voces externas: vienen de melody.js y aquí solo se leen;
// - la estructura: el acorde que toca LA GUITARRA (`symbol`), sin contar la melodía;
// - el voicing: esa estructura en unos trastes (los de generate.js);
// - la sonoridad: lo que resulta de juntar el voicing con la melodía.
//
// Que la melodía no esté en el acorde no se penaliza en ningún sitio. Un F#m
// debajo de un D no es «un acorde que no contiene la nota»: es un Dmaj7 entre los
// dos. Lo que se mira son los intervalos que se forman de verdad.
//
// Nada se prohíbe: todo son costes, y los mandos deciden hasta el signo de algunos.

// ── Leer la melodía ─────────────────────────────────────────────────────────

const isStep = d => d !== 0 && Math.abs(d) <= 2;

export const ROLES = {
  structural: "nota de apoyo",
  passing: "nota de paso",
  neighbor: "bordadura",
  appoggiatura: "apoyatura",
  resolution: "resolución",
};
const isWeak = role => role === "passing" || role === "neighbor";

// Qué hace cada nota respecto a sus vecinas. Sin compás no hay partes fuertes, así
// que manda el dibujo; donde hay duraciones, una nota más larga que sus vecinas
// no puede ser de paso, y con compás, tampoco la que cae en un tiempo fuerte. Una escala entera no es toda de paso: a la tercera se apoya.
export function rolesOf(notes, meter = null) {
  const roles = [], times = timeline({ notes });
  notes.forEach((n, i) => {
    const prev = notes[i - 1], next = notes[i + 1];
    const a = prev ? n.midi - prev.midi : null;
    const b = next ? next.midi - n.midi : null;
    const long = n.duration !== null && [prev, next].some(x => x && x.duration !== null && x.duration < n.duration);
    const strong = times[i].start !== null && strength(times[i].start, meter) >= 2;
    const run = isWeak(roles[i - 1]) && isWeak(roles[i - 2]);
    let role = "structural";
    if (prev && next && !long && !strong && !run && isStep(a) && isStep(b)) {
      if (Math.sign(a) === Math.sign(b)) role = "passing";
      else if (next.midi === prev.midi) role = "neighbor";
    } else if (prev && next && Math.abs(a) > 2 && isStep(b) && Math.sign(a) !== Math.sign(b)) role = "appoggiatura";
    else if (prev && !next && isStep(a)) role = "resolution";
    roles.push(role);
  });
  return roles;
}

// Los trozos de melodía que comparten acorde. Las notas de paso y las bordaduras
// se quedan con el acorde anterior, salvo que `everyNote` o la propia nota
// (`change`) digan otra cosa. Cada nota pesa lo que su papel y lo que dura.
//
// Una nota puede además cambiar de acorde mientras suena (`splits`): da un fragmento por
// tramo, y en los que no la atacan va marcada (`held`). `offset` es cuánto después de empezar
// la nota `start` empieza el fragmento.
//
// Con el ritmo completo, cada uno dice cuándo cae (`at`), cuánto dura (`duration`) y cuánto se
// nota (`stress`, alrededor de 1): un roce en un acorde largo o en tiempo fuerte cuesta más.
export function fragmentsOf(line, { everyNote = false, meter = null } = {}) {
  const roles = rolesOf(line.notes, meter);
  const out = [];
  line.notes.forEach((note, index) => {
    const role = roles[index], cuts = [0, ...splitsOf(note)];
    cuts.forEach((offset, i) => {
      const length = note.duration === null ? null : (cuts[i + 1] ?? note.duration) - offset;
      const n = { ...note, index, role, held: offset > 0, weight: (isWeak(role) ? 0.35 : 1) * (length ?? 1) };
      if (!index || offset || (note.change ?? (everyNote || !isWeak(role)))) out.push({ start: index, offset, notes: [n] });
      else out.at(-1).notes.push(n);
    });
  });
  const spans = out.length && rhythmOf(line) === "all" ? spansOf(out, line) : null;
  const mean = spans && spans.reduce((sum, x) => sum + x.duration, 0) / spans.length;
  const stressOf = ({ start, duration }) =>
    Math.min(1.5, Math.max(0.6, Math.sqrt(duration / mean) * (meter ? 0.9 + 0.1 * strength(start, meter) : 1)));
  const times = new Map();
  return out.map((f, k) => {
    const midis = f.notes.map(n => (n.held ? "~" : "") + n.midi).join(".");
    times.set(midis, (times.get(midis) ?? 0) + 1);
    const total = f.notes.reduce((s, n) => s + n.weight, 0);
    const notes = f.notes.map(n => ({ ...n, weight: n.weight / total }));
    return {
      start: f.start,
      offset: f.offset,
      ...(spans && { at: spans[k].start, duration: spans[k].duration, stress: stressOf(spans[k]) }),
      notes,
      // La que manda en el nombre conjunto: la de más peso.
      main: notes.reduce((a, b) => (b.weight > a.weight ? b : a)),
      // Por sus notas y no por su sitio: insertar algo antes no pierde lo elegido.
      id: `${midis}#${times.get(midis)}`,
    };
  });
}

// Los siete modos, del más claro al más oscuro: cada uno baja una nota del anterior, y
// `mark` es la que lo distingue. "major" y "minor" son el jónico y el eólico.
export const MODES = [
  { id: "lydian", name: "lidio", steps: [0, 2, 4, 6, 7, 9, 11], mark: 6 },
  { id: "major", name: "mayor", steps: [0, 2, 4, 5, 7, 9, 11], mark: 11, also: "jónico" },
  { id: "mixolydian", name: "mixolidio", steps: [0, 2, 4, 5, 7, 9, 10], mark: 10 },
  { id: "dorian", name: "dórico", steps: [0, 2, 3, 5, 7, 9, 10], mark: 9 },
  { id: "minor", name: "menor", steps: [0, 2, 3, 5, 7, 8, 10], mark: 8, also: "eólico" },
  { id: "phrygian", name: "frigio", steps: [0, 1, 3, 5, 7, 8, 10], mark: 1 },
  { id: "locrian", name: "locrio", steps: [0, 1, 3, 5, 6, 8, 10], mark: 6 },
];
const SCALES = Object.fromEntries(MODES.map(m => [m.id, m.steps]));
export const keyName = key => `${noteName(key.tonic)} ${MODES.find(m => m.id === key.mode).name}`;
const farness = (a, b) => Math.abs(MODES.findIndex(m => m.id === a) - MODES.findIndex(m => m.id === b));

// De qué modos del mismo centro se puede tomar prestado, del más cercano al más lejano.
// `key.lenders` los limita; sin él, todos.
const lenders = key => MODES.map(m => m.id)
  .filter(id => id !== key.mode && (!key.lenders || key.lenders.includes(id)))
  .sort((a, b) => farness(a, key.mode) - farness(b, key.mode));
// Los que contienen todas esas notas: de ahí puede venir un acorde.
export const lendersOf = (chromas, key) => lenders(key).filter(id => chromas.every(c => SCALES[id].includes((c - key.tonic + 12) % 12)));

// Los acordes de cada grado de un modo, por terceras, con su cifrado romano.
const NUMERALS = ["I", "bII", "II", "bIII", "III", "IV", "bV", "V", "bVI", "VI", "bVII", "VII"];
const SEVENTHS = { "4.7.11": "maj7", "4.7.10": "7", "3.7.10": "m7", "3.6.10": "m7b5" };
export function modeChords(key) {
  const steps = SCALES[key.mode];
  return steps.map((step, i) => {
    const suffix = SEVENTHS[[2, 4, 6].map(j => (steps[(i + j) % 7] - step + 12) % 12).join(".")];
    const minor = suffix.startsWith("m") && suffix !== "maj7";
    const numeral = step === 6 && key.mode === "lydian" ? "#IV" : NUMERALS[step];
    return { symbol: noteName(key.tonic + step) + suffix, degree: (minor ? numeral.replace(/[IV]+/, x => x.toLowerCase()) : numeral) + (suffix === "m7b5" ? "°" : "") };
  });
}

// Desde qué centro se lee. Si no se ha dicho, se saca de los acordes del contexto
// o de las notas, y `source` lo cuenta para que la pantalla no lo dé por cierto.
export function keyOf(piece) {
  const given = piece.key && Note.chroma(piece.key.tonic);
  if (piece.key?.mode) return { tonic: given, mode: piece.key.mode, source: "given" };
  if (!piece.key && piece.chords) {
    return { tonic: detectKey(parseProgression(piece.chords.map(c => c.symbol).join(" "))), mode: "major", source: "chords" };
  }
  const { notes } = piece.melody;
  if (!notes.length) return { tonic: given ?? 0, mode: "major", source: given == null ? "melody" : "mode" };
  let best = null;
  for (let tonic = 0; tonic < 12; tonic++) {
    if (given != null && tonic !== given) continue;
    // Con el centro dicho se puede afinar el modo. Sin él, las mismas notas son de siete a la
    // vez: se queda en mayor o menor, que es lo que menos supone. Los empates, para el primero.
    for (const mode of given == null ? ["major", "minor"] : ["major", "minor", "mixolydian", "dorian", "lydian", "phrygian", "locrian"]) {
      const step = n => (n.midi - tonic + 120) % 12;
      const triad = [0, SCALES[mode][2], SCALES[mode][4]];
      const score = notes.reduce((s, n) => s + (SCALES[mode].includes(step(n)) ? 1 : 0) + (triad.includes(step(n)) ? 0.2 : 0), 0)
        + (step(notes.at(-1)) === 0 ? 0.7 : 0) + (step(notes[0]) === 0 ? 0.5 : 0);
      if (!best || score > best.score) best = { tonic, mode, score };
    }
  }
  return { tonic: best.tonic, mode: best.mode, source: given == null ? "melody" : "mode" };
}

// Cuánto se sale una nota del centro: 0 si es de la escala, poco la sensible del
// menor, medio si la tiene un modo cercano, algo más si uno lejano, y entero si es cromática.
function outsideness(chroma, key) {
  const step = (chroma - key.tonic + 12) % 12;
  if (SCALES[key.mode].includes(step)) return 0;
  if (key.mode === "minor" && step === 11) return 0.25;
  const from = lenders(key).find(id => SCALES[id].includes(step));
  return !from ? 1 : [0, 0.5, 0.5, 0.5, 0.75][farness(from, key.mode)] ?? 1;
}

// ── Estructuras ─────────────────────────────────────────────────────────────

// El repertorio y cuánto color lleva cada una, de 0 (tríada) a 3. Añadir una
// estructura es añadir una línea, con un sufijo que entienda tonal.
const STRUCTURES = {
  "": 0, m: 0, 5: 0, dim: 0.6, aug: 1,
  sus2: 0.9, sus4: 0.9, 6: 1, m6: 1.3, add9: 1.2, madd9: 1.3,
  maj7: 1.5, m7: 1.3, 7: 1.3, m7b5: 1.6, dim7: 1.7, mMaj7: 2, "7sus4": 1.7,
  maj9: 2.2, m9: 2.2, 9: 2.2, "69": 2.1, "9sus4": 2.4, "7b9": 2.6, "7#9": 2.7,
  m11: 2.8, "maj7#11": 2.8, 13: 3, maj13: 3,
};

export const ALL = Array.from({ length: 12 }, (_, root) => Object.entries(STRUCTURES).map(([suffix, color]) => {
  const symbol = noteName(root) + suffix;
  const chord = Chord.get(symbol);
  const steps = chord.notes.map(n => (Note.chroma(n) - root + 12) % 12);
  return { symbol, root, suffix, color, chromas: chord.notes.map(Note.chroma), third: steps.includes(3) || steps.includes(4) };
})).flat();

// La estructura de un símbolo cualquiera, también de los que no están en el
// repertorio (un acorde retocado a mano se llama como lo que suena).
export function structureOf(symbol) {
  const known = ALL.find(s => s.symbol === symbol);
  if (known) return known;
  const chord = Chord.get(symbol.split("/")[0]);
  const chromas = chord.notes.map(Note.chroma);
  return { symbol, root: chromas[0] ?? -1, suffix: chord.aliases?.[0] ?? "", color: 0, chromas, third: true };
}

// ── Sonoridad: la melodía contra la guitarra ────────────────────────────────

// Cómo se oye cada distancia real entre dos notas. El semitono y la novena menor
// rozan; a más de dos octavas el roce se deshace en color.
export function hear(distance) {
  const d = Math.abs(distance), pc = d % 12;
  if (pc === 0) return "double";
  if (pc === 1) return d > 24 ? "color" : "rub";
  return [2, 6, 10, 11].includes(pc) ? "color" : "consonant";
}

// Una nota de melodía contra un voicing: los hechos, sin opinar. `relations` va de
// grave a aguda y dice qué es cada nota de la guitarra VISTA DESDE la melodía.
export function sonority(melody, midis) {
  const relations = midis.map(midi => ({
    midi,
    note: noteName(midi),
    distance: midi - melody,
    degree: midi % 12 === melody % 12 ? (midi === melody ? "unísono" : "la misma nota") : degreeName(noteName(melody), noteName(midi)),
    kind: hear(midi - melody),
  }));
  const count = kind => relations.filter(r => r.kind === kind).length;
  return {
    relations,
    rubs: count("rub"), colors: count("color"), doubles: count("double"),
    unison: midis.includes(melody),
    above: midis.filter(m => m > melody).length,
    near: midis.filter(m => m !== melody && Math.abs(m - melody) <= 2).length,
  };
}

// Lo que un voicing tiene de suyo, sin melodía. `mud`: notas demasiado juntas
// en el registro grave, donde se emborronan. `cluster`: notas a un tono o menos.
export function measure(v) {
  let mud = 0, cluster = 0, fourths = 0;
  for (let i = 1; i < v.midis.length; i++) {
    const gap = v.midis[i] - v.midis[i - 1];
    if (v.midis[i - 1] < 43 ? gap <= 5 : v.midis[i - 1] < 50 && gap <= 4) mud++;
    if (gap <= 2) cluster++;
    if (gap === 5 || gap === 6) fourths++; // apilado por cuartas
  }
  return {
    ...v, mud, cluster, fourths,
    open: openStrings(v.frets),
    mean: v.midis.reduce((a, b) => a + b, 0) / v.midis.length,
    span: v.midis.at(-1) - v.midis[0],
  };
}

// ── Mandos y enfoques ───────────────────────────────────────────────────────

// Todos llegan al coste. `freedom`, `tension` y `ring` van de 0 a 1; `density` es
// cuántas notas toca la guitarra; `register`, dónde.
export const REGISTERS = [
  { id: "any", name: "da igual", mean: null },
  { id: "low", name: "grave", mean: 48 },
  { id: "mid", name: "medio", mean: 56 },
  { id: "high", name: "agudo", mean: 65 },
];

// Un enfoque es un punto de partida para tres de los mandos: no hay otro motor
// detrás, y moverlos a mano es un quinto enfoque tan bueno como estos.
export const APPROACHES = [
  { id: "diatonic", name: "Diatónica", why: "Se queda en las notas del centro tonal. Cambia de acorde sin cambiar de sitio.", w: { freedom: 0, tension: 0.1, ring: 0.45 } },
  { id: "color", name: "Color", why: "Séptimas, novenas y suspensiones: la melodía pasa a ser una nota más de un acorde más grande.", w: { freedom: 0.3, tension: 0.7, ring: 0.45 } },
  { id: "open", name: "Abierta", why: "Pocas certezas: acordes a medias, notas comunes y cuerdas al aire que se quedan sonando.", w: { freedom: 0.2, tension: 0.4, ring: 1 } },
  { id: "free", name: "Libre", why: "Acordes prestados del otro modo y cromatismos: la misma melodía vista desde otra habitación.", w: { freedom: 1, tension: 0.5, ring: 0.45 } },
];
export const DEFAULTS = { ...APPROACHES[0].w, density: 4, register: "any", everyNote: false, lenders: null };

// Lo que cuesta la estructura en este centro, antes de saber dónde se toca. Con
// libertad alta el signo se da la vuelta, pero solo para la primera nota de fuera
// (o dos prestadas): con más, el centro deja de oírse y ya no hay de qué salirse.
function structureCost(s, fragment, key, opt) {
  const outside = s.chromas.reduce((n, c) => n + outsideness(c, key), 0);
  // Una melodía que no está en el acorde ya le pone color.
  const added = s.chromas.includes(fragment.main.midi % 12) ? 0 : 0.8;
  return Math.min(1, outside) * (4 - 5.5 * opt.freedom) + Math.max(0, outside - 1) * (4 - 2.8 * opt.freedom)
    + 1.2 * Math.abs(s.color + added - 3 * opt.tension)
    + (s.third ? 0 : 1.4 * (0.75 - opt.ring));
}

// ── De dónde sale un acorde ─────────────────────────────────────────────────

// Hasta dónde se deja uno ir desde el tono. Cada procedencia abierta mete sus acordes
// en la búsqueda y los abarata; cerrada, los encarece. Ninguna prohíbe nada.
export const SOURCES = {
  borrowed: "prestados de otros modos",
  secondary: "dominantes secundarios",
  tritone: "sustitutos de tritono",
  passing: "disminuidos de paso",
  chromatic: "cromáticos",
  ambiguous: "sin tercera",
  quartal: "por cuartas",
};

const has = (s, ...steps) => steps.every(x => s.chromas.includes((s.root + x) % 12));
const isDominant = s => has(s, 4, 10);
const isDiminished = s => has(s, 3, 6) && !has(s, 10);
const isIn = (s, key, limit) => s.chromas.every(c => outsideness(c, key) <= limit);

// Qué es un acorde mirado solo, sin saber a dónde va. La sensible del menor cuenta
// como de casa.
export function originOf(s, key) {
  if (isIn(s, key, 0.25)) return "diatonic";
  if (isDominant(s)) return "dominant";
  if (isDiminished(s)) return "passing";
  return lendersOf(s.chromas, key).length ? "borrowed" : "chromatic";
}

// Lo mismo para contarlo: de dónde puede venir y si su función se queda en el aire. Un
// acorde puede tener varias explicaciones a la vez, y entonces se dan todas.
export function natureOf(s, key) {
  const origin = originOf(s, key), from = origin === "diatonic" ? [] : lendersOf(s.chromas, key);
  const ambiguous = !s.third ? "sin tercera"
    : has(s, 3, 6, 9) || has(s, 4, 8) ? "simétrico, vale desde varias fundamentales"
    : origin === "dominant" && from.length ? "vale como dominante y como prestado" : null;
  return { origin, from, ambiguous };
}
export function natureText(s, key) {
  const { origin, from, ambiguous } = natureOf(s, key);
  const lent = from.map(mode => keyName({ ...key, mode }));
  const parts = [
    origin === "diatonic" ? `de ${keyName(key)}`
      : lent.length ? `prestado de ${lent.length > 1 ? `${lent.slice(0, -1).join(", ")} o ${lent.at(-1)}` : lent[0]}`
      : origin === "dominant" ? "dominante de fuera del tono" : "cromático",
    ambiguous && `función ambigua: ${ambiguous}`,
  ];
  return parts.filter(Boolean).join(" · ");
}

// Y qué es para el que viene detrás, que es cuando un dominante lo es de alguien. Por
// intervalos entre fundamentales, así que vale para cualquier pareja.
export function relationOf(s, next) {
  const up = (next.root - s.root + 12) % 12;
  if (isDominant(s)) return up === 5 ? "dominant" : up === 11 ? "tritone" : null;
  if (isDiminished(s)) return up === 1 || up === 11 ? "passing" : null;
  return up === 5 ? "fall" : null;
}

// Lo que cuesta pasar de uno a otro: cuenta que lleve a algún sitio, no que sea del tono.
export function progressCost(s, next, key, sources) {
  const relation = relationOf(s, next), home = originOf(s, key) === "diatonic";
  if (relation === "fall") return -0.7;
  if (relation === "dominant") return home || sources.includes("secondary") ? -2 : 0;
  if (relation) return sources.includes(relation) ? -2.5 : 0;
  // Un dominante o un disminuido de fuera que no va a ninguna parte.
  return !home && (isDominant(s) || isDiminished(s)) ? 1.5 : 0.3;
}

// Lo que se puede poner en un fragmento cuando el acorde también está por decidir: lo
// que mejor le va en general y algo de cada procedencia abierta, para que las líneas
// tengan por dónde ir. `base` es lo que cuesta la estructura antes de digitarla.
export function optionsAt(fragment, key, opt, sources) {
  const open = {
    diatonic: true, borrowed: sources.includes("borrowed"), chromatic: sources.includes("chromatic"),
    dominant: sources.includes("secondary") || sources.includes("tritone"), passing: sources.includes("passing"),
  };
  const all = ALL.map(s => {
    const origin = originOf(s, key);
    // Un dominante que además es de otro modo entra por cualquiera de las dos puertas.
    const lent = open.borrowed && origin === "dominant" && lendersOf(s.chromas, key).length > 0;
    const base = structureCost(s, fragment, key, opt) + (open[origin] || lent ? 0 : 3)
      - (sources.includes("ambiguous") && !s.third ? 1.2 : 0);
    return { s, base, origin, guess: base + 0.4 * rubCost(opt) * expectedRubs(s, fragment) };
  }).sort((a, b) => a.guess - b.guess);
  const out = all.slice(0, 10);
  const add = (test, n) => out.push(...all.filter(x => !out.includes(x) && test(x)).slice(0, n));
  add(x => x.origin === "diatonic", 3);
  for (const origin of ["borrowed", "chromatic", "passing"]) if (open[origin]) add(x => x.origin === origin, 2);
  if (open.dominant) add(x => x.origin === "dominant", 4);
  if (sources.includes("ambiguous") || sources.includes("quartal")) add(x => !x.s.third, 3);
  return out;
}

const rubCost = opt => 3 - 2 * opt.tension;

// Para no digitar trescientas estructuras: los roces que se pueden prever sabiendo
// solo los nombres (la melodía un semitono por encima de una nota del acorde). Pesan
// poco: puesta esa nota por encima de la melodía, el roce es una séptima mayor.
const expectedRubs = (s, fragment) => fragment.notes.reduce((sum, n) =>
  sum + n.weight * s.chromas.filter(c => (n.midi - c + 120) % 12 === 1).length, 0);

// Lo que cuesta tocarla así: contra cada nota del fragmento, según su peso, y por
// cómo cae en la guitarra.
export function voicingCost(v, s, fragment, opt) {
  let cost = 0;
  for (const n of fragment.notes) {
    let c = 0;
    for (const m of v.midis) {
      const kind = hear(m - n.midi);
      if (kind === "rub") c += rubCost(opt) * (fragment.stress ?? 1);
      else if (kind === "color") c += 0.3 - 0.6 * opt.tension;
      else if (kind === "double") c += m === n.midi ? 0.7 : 0.35;
      if (m > n.midi) c += 0.15; // la guitarra asoma por encima de la voz
      if (kind === "color" && Math.abs(m - n.midi) === 2) c += 0.4; // y aquí se le pega
    }
    cost += n.weight * c;
  }
  cost += 1.3 * Math.abs(v.midis.length - opt.density);
  cost += 1.2 * v.mud + 0.4 * v.cluster;
  // De cerrado (-1) a abierto (+1): cuerdas al aire y notas separadas.
  cost -= (2 * opt.ring - 1) * (0.9 * v.open + 0.8 * Math.min(2, v.span / 12 - 1));
  const { mean } = REGISTERS.find(r => r.id === opt.register);
  // Dando igual el registro, un empujón leve hacia donde la guitarra respira.
  cost += mean === null ? Math.abs(v.mean - 54) / 6 : Math.abs(v.mean - mean) / 2.5;
  // La fundamental puede ponerla la melodía; si no la pone nadie, se echa de menos.
  if (!v.pcs.has(s.root) && fragment.main.midi % 12 !== s.root) cost += 1.2;
  // Una tríada a medias dice menos de lo que promete, salvo que se busque eso.
  if (s.chromas.length === 3 && v.pcs.size < 3) cost += 1.2 * (1.2 - opt.ring);
  if (v.bass % 12 !== s.root) cost += 0.4;
  return cost + 0.1 * v.baseFret;
}

const shapes = new Map();
export function shapesFor(symbol, tuning) {
  const key = `${symbol}|${tuning.join()}`;
  if (!shapes.has(key)) shapes.set(key, generateShapes(symbol, tuning, Infinity, { loose: true }).map(measure));
  return shapes.get(key);
}

// ── Propuestas ──────────────────────────────────────────────────────────────

// Cómo se lleva una propuesta con la de al lado: la mano cerca, notas que se
// quedan y no repetir el mismo acorde. La conducción voz a voz es otra fase.
const NEIGHBOR = { w: { hand: 0.25, still: 0.4, common: 0.4, repeat: 2.5 } };

const TRIED = 60; // estructuras que se llegan a digitar por fragmento
const VARIANTS = 4; // digitaciones distintas de cada una

// Dos digitaciones son la misma idea si caen en el mismo sitio con el mismo grosor.
const alike = (a, b) => Math.abs(a.mean - b.mean) < 3 && Math.abs(a.baseFret - b.baseFret) < 3;

// Todo lo que se puede hacer en un fragmento, una entrada por estructura con sus
// mejores digitaciones, de menos a más coste. `prev` y `next` son los voicings
// elegidos a los lados, si los hay.
export function candidates(fragment, key, opt, tuning, { prev = null, next = null } = {}) {
  return ALL
    .map(s => ({ s, base: structureCost(s, fragment, key, opt) }))
    .map(x => ({ ...x, guess: x.base + 0.4 * rubCost(opt) * expectedRubs(x.s, fragment) }))
    .sort((a, b) => a.guess - b.guess)
    .slice(0, TRIED)
    .map(({ s, base }) => {
      const ranked = shapesFor(s.symbol, tuning)
        .map(v => ({
          v,
          cost: base + voicingCost(v, s, fragment, opt)
            + (prev ? linkCost(prev, v, NEIGHBOR) : 0) + (next ? linkCost(v, next, NEIGHBOR) : 0),
        }))
        .sort((a, b) => a.cost - b.cost);
      const picks = [];
      for (const x of ranked) {
        if (picks.length === VARIANTS) break;
        if (!picks.some(p => alike(p.v, x.v))) picks.push(x);
      }
      return { structure: s, cost: picks[0]?.cost, voicings: picks.map(x => ({ ...x.v, cost: x.cost })) };
    })
    .filter(c => c.voicings.length)
    .sort((a, b) => a.cost - b.cost);
}

// La mejor manera de tocar un acorde concreto debajo de un fragmento, o null si no hay.
export function voiceChord(symbol, fragment, opt, tuning, { prev = null, next = null } = {}) {
  const s = structureOf(symbol);
  const price = v => voicingCost(v, s, fragment, opt) + (prev ? linkCost(prev, v, NEIGHBOR) : 0) + (next ? linkCost(v, next, NEIGHBOR) : 0);
  return shapesFor(symbol, tuning).map(v => ({ v, cost: price(v) })).reduce((a, b) => (!a || b.cost < a.cost ? b : a), null)?.v ?? null;
}

// Cuánto se parecen dos propuestas al oído: las mismas notas son la misma idea
// aunque una se llame Am7 y la otra C6.
function likeness(a, b) {
  const x = a.voicings[0].pcs, y = b.voicings[0].pcs;
  let common = 0;
  for (const c of x) if (y.has(c)) common++;
  const overlap = common / (x.size + y.size - common);
  return 4 * overlap ** 2 + (overlap === 1 ? 6 : 0)
    + (a.structure.root === b.structure.root ? 1.5 : 0)
    + (a.structure.suffix === b.structure.suffix ? 0.7 : 0);
}

// Pocas y distintas: cada una se elige por lo que cuesta y por lo que se parece a
// las que ya están. Por eso no salen ordenadas por coste ni llevan puntuación.
export function proposeFor(fragment, key, opt, tuning, around = {}, count = 6) {
  const pool = candidates(fragment, key, opt, tuning, around);
  const out = [];
  while (out.length < count && pool.length) {
    let best = 0, bestCost = Infinity;
    pool.forEach((c, i) => {
      const cost = c.cost + out.reduce((n, o) => Math.max(n, likeness(c, o)), 0);
      if (cost < bestCost) { best = i; bestCost = cost; }
    });
    out.push(pool.splice(best, 1)[0]);
  }
  return out;
}

// Volver enseguida al mismo acorde se paga; volver más tarde es forma, y es gratis.
const RECENT = 3, RETURN = 1.3, BEAM = 40;

// Una armonización entera, para comparar la melodía vista de varias maneras. Los
// enlaces son los del motor de siempre, pero no va por bestChain: ese camino solo
// recuerda el acorde anterior, y aquí hace falta saber los últimos para no quedarse
// alternando dos. Haz en vez de óptimo, que tampoco hay una solución que encontrar.
// Lo que cabe en cada fragmento no depende de los demás, y es casi todo el trabajo: se recuerda,
// y así retocar una nota de una melodía larga solo vuelve a buscar su fragmento.
const layers = new Map();
function layerFor(f, key, opt, tuning) {
  const id = JSON.stringify([f.notes.map(n => [n.midi, n.weight, n.role]), f.main.midi, f.stress, key, opt, tuning]);
  let layer = layers.get(id);
  if (!layer) {
    if (layers.size > 1500) layers.clear();
    layers.set(id, layer = proposeFor(f, key, opt, tuning, {}, 12).flatMap(c => c.voicings.slice(0, 3)));
  }
  return layer;
}

export function pathFor(fragments, key, opt, tuning) {
  let beam = [{ cost: 0, chain: [] }];
  for (const f of fragments) {
    const layer = layerFor(f, key, opt, tuning);
    beam = beam
      .flatMap(b => layer.map(v => ({
        chain: [...b.chain, v],
        cost: b.cost + v.cost
          + (b.chain.length ? linkCost(b.chain.at(-1), v, NEIGHBOR) : 0)
          + RETURN * b.chain.slice(-RECENT, -1).filter(p => p.symbol === v.symbol).length,
      })))
      .sort((a, b) => a.cost - b.cost)
      .slice(0, BEAM);
  }
  return beam[0]?.chain ?? [];
}

// El acorde que se pone solo donde no hay ninguno: la primera propuesta que se note, o sea,
// que no sea el de antes ni el de después ni vuelva al de hace dos. `chosen` es lo elegido por fragmento, o null.
export function chordFor(fragments, k, chosen, key, opt, tuning) {
  const voicing = c => (c ? voicingOf(c.symbol, c.frets, tuning) : null);
  const list = proposeFor(fragments[k], key, opt, tuning, { prev: voicing(chosen[k - 1]), next: voicing(chosen[k + 1]) }, 8);
  const near = [k - 1, k + 1, k - 2].map(i => chosen[i]?.symbol);
  const first = n => list.find(c => !near.slice(0, n).includes(c.voicings[0].symbol));
  return (first(3) ?? first(1) ?? list[0])?.voicings[0] ?? null;
}

// ── Contarlo ────────────────────────────────────────────────────────────────

// Lo que hay que enseñar de un voicing puesto debajo de un fragmento. Vale igual
// para una propuesta que para unos trastes retocados a mano (sin `symbol`: se lee).
export function describe(symbol, frets, fragment, tuning) {
  const v = voicingOf(symbol, frets, tuning);
  if (!v) return null;
  const { main } = fragment;
  const guitar = [...new Set(v.midis.map(noteName))];
  const name = symbol ?? readings(guitar)[0]?.symbol ?? guitar[0];
  const chord = Chord.get(name.split("/")[0]);
  const root = chord.tonic && noteName(Note.chroma(chord.tonic));
  const missing = chord.notes.map(n => noteName(Note.chroma(n))).filter(n => !guitar.includes(n));

  // El nombre de las dos cosas juntas. Si desde la fundamental de la guitarra sale
  // un cifrado corriente, se lee desde ahí; si no, desde donde sí salga.
  const together = [...new Set([...v.midis, main.midi].sort((a, b) => a - b).map(noteName))];
  const read = readings(together);
  const own = read.find(r => r.root === root);
  const joint = own && COMMON.has(own.suffix) ? own : read.find(r => COMMON.has(r.suffix)) ?? own ?? read[0];
  return {
    ...v, symbol: name, guitar, missing,
    inversion: root && guitar[0] !== root && guitar.includes(root) ? guitar[0] : null,
    joint: joint?.symbol ?? together[0],
    melodyDegree: joint ? degreeName(joint.root, noteName(main.midi)) : null,
    facts: sonority(main.midi, v.midis),
    // Las otras notas del fragmento solo se nombran si rozan: es lo que se oirá.
    passingRubs: fragment.notes.filter(n => n !== main)
      .flatMap(n => sonority(n.midi, v.midis).relations.filter(r => r.kind === "rub").map(r => ({ melody: n.name, note: r.note }))),
  };
}

// Una armonización como progresión corriente: un símbolo por acorde, con lo que toca la
// guitarra (sin la melodía) y su bajo si no es la fundamental. Lo que solo existe aquí —qué
// voz va en cada cuerda, los desfases, el bajo externo— no cabe en un cifrado. Un acorde
// retocado se llama como suena, y si eso no se puede escribir, como el acorde del que salió.
export function progressionOf(steps, fragments, tuning) {
  const legible = symbol => symbol && !/[\s|,-]/.test(symbol) && Chord.get(symbol).tonic;
  return steps.flatMap((step, i) => {
    if (!step) return []; // un fragmento sin acorde
    const d = describe(step.symbol, step.frets, fragments[i], tuning);
    // Con una sola nota distinta no hay acorde que leer: su letra parecería una tríada.
    const read = d && (step.symbol || d.guitar.length > 1) && legible(d.symbol) ? d.symbol : null;
    const symbol = read ?? step.under;
    if (!legible(symbol)) return [];
    const whole = read && d.inversion && !read.includes("/") ? `${read}/${d.inversion}` : symbol;
    return [legible(whole) ? whole : symbol];
  });
}

// El acorde más parecido con la misma fundamental que tenga diagrama (`has`), con el bajo que
// llevara. Cejilla no saca nada de una progresión en cuanto uno no lo tiene, y aquí salen a
// menudo (E5, A9sus4). A igual parecido, el más del tono y el más sencillo: E5 en Do es Em.
export function drawableFor(symbol, key, has) {
  if (has(symbol)) return symbol;
  const [chord, bass] = symbol.split("/");
  const { root, chromas } = structureOf(chord);
  const cost = s => 10 * (s.chromas.filter(c => !chromas.includes(c)).length + chromas.filter(c => !s.chromas.includes(c)).length)
    + s.chromas.reduce((n, c) => n + outsideness(c, key), 0) * 2 + s.color;
  const best = ALL.filter(s => s.root === root && has(s.symbol)).sort((a, b) => cost(a) - cost(b))[0];
  return !best ? symbol : bass ? `${best.symbol}/${bass}` : best.symbol;
}

// ── Lo elegido, en este navegador ───────────────────────────────────────────
// Va aparte de la pieza: la melodía es lo dado y esto, una lectura suya. Cada
// elección es { symbol, under, frets, tuning, seats, locked } por fragmento: `symbol` null si es
// a mano, y entonces `under` es el acorde del que salió, si se sabe; `seats`, qué cuerda lleva cada voz (voices.js), o null para que se deduzca;
// `locked`, las cuerdas que no se tocan al conducir; `shift`, cuántas negras llega tarde (o
// antes, en negativo) cada voz, o null (score.js). `base` es la propuesta de la que
// salió cada una, para poder comparar y volver; `lead`, lo pedido a las voces; y `versions`,
// arreglos enteros guardados para comparar: { name, steps }, un paso por fragmento.

export const KEY = "jangle.harmony";

// Al cambiar la melodía, cada fragmento se queda con el acorde que sonaba en su sitio, aunque
// ya no tenga las mismas notas: retocar una nota no debe tirar la armonía. `before` y `after`
// son { line, fragments }. Una nota insertada no trae acorde de ningún sitio.
export function carryChoices(choices, before, after) {
  const a = before.line.notes, b = after.line.notes;
  let head = 0, tail = 0;
  const most = Math.min(a.length, b.length);
  while (head < most && a[head].midi === b[head].midi) head++;
  while (tail < most - head && a[a.length - 1 - tail].midi === b[b.length - 1 - tail].midi) tail++;
  const from = i => (a.length === b.length || i < head ? i : i >= b.length - tail ? i - b.length + a.length : null);
  const out = { ...choices };
  for (const f of after.fragments) {
    const i = from(f.start);
    if (i === null) continue;
    const old = before.fragments.findLast(x => x.start < i || (x.start === i && x.offset <= f.offset));
    const c = old && choices[old.id];
    if (!c) delete out[f.id];
    // Partir un acorde deja el mismo a los dos lados, pero un desfase es del que llega.
    else out[f.id] = old.start === i && old.offset === f.offset ? c : { ...c, shift: null };
  }
  return out;
}
const within = (v, lo, hi, d) => (Number.isFinite(v) && v >= lo && v <= hi ? v : d);

const ints = (a, n, lo, hi) => Array.isArray(a) && (n === null || a.length === n) && a.every(x => Number.isInteger(x) && x >= lo && x <= hi);
const validChoices = choices => Object.fromEntries(Object.entries(choices ?? {})
  .filter(([, c]) => ints(c?.frets, 6, -1, 15) && ints(c?.tuning, 6, 0, 127))
  .map(([id, c]) => [id, {
    symbol: typeof c.symbol === "string" && Chord.get(c.symbol).tonic ? c.symbol : null,
    frets: c.frets, tuning: c.tuning,
    under: typeof c.under === "string" && Chord.get(c.under).tonic ? c.under : null,
    seats: Array.isArray(c.seats) && c.seats.length <= 6 && ints(c.seats.filter(x => x !== null), null, 0, 5) ? c.seats : null,
    locked: ints(c.locked, null, 0, 5) ? c.locked : [],
    shift: Array.isArray(c.shift) && c.shift.length <= 6 && c.shift.every(x => Number.isFinite(x) && Math.abs(x) <= 8) ? c.shift : null,
  }]));

export function parseHarmony(raw) {
  const { opt = {}, choices, base, lead, explore, versions } = JSON.parse(raw) ?? {};
  return {
    opt: {
      freedom: within(opt.freedom, 0, 1, DEFAULTS.freedom),
      tension: within(opt.tension, 0, 1, DEFAULTS.tension),
      ring: within(opt.ring, 0, 1, DEFAULTS.ring),
      density: within(opt.density, 3, 6, DEFAULTS.density),
      register: REGISTERS.some(r => r.id === opt.register) ? opt.register : DEFAULTS.register,
      everyNote: opt.everyNote === true,
      lenders: Array.isArray(opt.lenders) ? MODES.map(m => m.id).filter(id => opt.lenders.includes(id)) : null,
    },
    choices: validChoices(choices),
    base: validChoices(base),
    versions: (Array.isArray(versions) ? versions : []).flatMap(v => {
      const steps = Array.isArray(v?.steps) ? Object.values(validChoices({ ...v.steps })) : [];
      return steps.length && steps.length === v.steps.length ? [{ name: String(v.name ?? "Versión").slice(0, 60), steps }] : [];
    }),
    explore: explore && typeof explore === "object" ? explore : {}, // y esto, counterpoint.js
    lead: lead && typeof lead === "object" ? lead : {}, // lo valida voices.js, que es quien sabe leerlo
  };
}

export function readHarmony(storage) {
  try {
    return parseHarmony((storage ?? globalThis.localStorage).getItem(KEY) ?? "{}");
  } catch {
    return { opt: { ...DEFAULTS }, choices: {}, base: {}, versions: [], lead: {}, explore: {} };
  }
}

export function writeHarmony(harmony, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(KEY, JSON.stringify(harmony));
  } catch {
    throw new Error("El navegador no ha dejado guardar la armonización: se perderá al cerrar la página.");
  }
}
