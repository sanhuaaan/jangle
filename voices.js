import { TUNINGS, MAX_FRET, shapeSvg } from "./guitar.js";
import { noteName } from "./notes.js";
import { voicesOf } from "./continuity.js";
import { linkCost, stillBetween } from "./reharm.js";
import { voicingOf, playable } from "./generate.js";
import { shapesFor, structureOf, voicingCost, measure, hear, progressCost } from "./harmonize.js";
import { degreeName } from "./identify.js";
import { pitchName } from "./melody.js";
import { timeline, rhythmOf } from "./time.js";

// Conducción de voces: cada nota de un voicing como parte de una línea que sigue.
//
// Tres preguntas distintas, que aquí no se mezclan:
// - cuánto cambia la ALTURA de un acorde al siguiente (`delta`);
// - si la mano se queda en el SITIO (`sameString`, `still`);
// - si es la MISMA VOZ. Eso no se deduce de las otras dos: se declara.
//
// La identidad es una tabla, `seats[k][v]`: en qué cuerda está la voz v en el acorde
// k, o null si calla. Una cuerda da una nota, así que con eso basta. La voz 0 es la
// de arriba. pairVoices (el mapa de voces de las otras pestañas) no sirve para esto:
// mira dos acordes, nunca cruza dos voces y corta la línea en cuanto cambia el
// número de notas. Vale para medir continuidad, no para decir quién es quién.
//
// Tampoco la cercanía decide sola aquí: `seat` propone un reparto, el buscador
// devuelve el suyo, y quien escribe puede cambiar cualquiera de los dos.

export const voiceName = (v, n) => (v === 0 ? "voz superior" : v === n - 1 ? "bajo de guitarra" : n === 3 ? "voz interior" : `voz interior ${v}`);

// ── Quién es quién ──────────────────────────────────────────────────────────

const sounding = (frets, tuning) => voicesOf(frets, tuning).reverse(); // de aguda a grave
const crossings = midis => {
  let n = 0;
  for (let a = 0; a < midis.length; a++) {
    for (let b = a + 1; b < midis.length; b++) if (midis[a] !== null && midis[b] !== null && midis[a] < midis[b]) n++;
  }
  return n;
};

// Las maneras de repartir m notas (de aguda a grave) entre n voces: para cada voz, el
// orden de su nota, o null. Una voz se puede desviar un par de puestos del suyo, que
// da para cruces de verdad sin probar los 720 repartos de seis voces.
const dealt = new Map();
function deals(n, m) {
  const key = `${n}.${m}`;
  if (dealt.has(key)) return dealt.get(key);
  const out = [], slack = n - m + (n > 5 ? 1 : 2);
  const walk = (row, used) => {
    const v = row.length;
    if (v === n) { if (used.size === m) out.push(row); return; }
    if (n - v > m - used.size) walk([...row, null], used);
    for (let r = 0; r < m; r++) if (!used.has(r) && Math.abs(v - r) <= slack) walk([...row, r], new Set([...used, r]));
  };
  walk([], new Set());
  dealt.set(key, out);
  return out;
}

// El reparto más natural de un acorde sabiendo de dónde viene cada voz: moverse
// poco, no cruzarse sin motivo, seguir en la cuerda y seguir hacia donde se iba.
function seat(notes, from) {
  let best = null;
  for (const deal of deals(from.length, notes.length)) {
    let cost = 0;
    deal.forEach((r, v) => {
      if (r === null) return;
      const d = notes[r].midi - from[v].midi;
      cost += Math.abs(d) - (notes[r].string === from[v].string ? 0.5 : 0)
        - (d && Math.abs(d) <= 2 && Math.sign(d) === from[v].dir ? 0.5 : 0);
    });
    cost += 2 * crossings(deal.map(r => (r === null ? null : notes[r].midi)));
    if (!best || cost < best.cost) best = { cost, deal };
  }
  return best.deal.map(r => (r === null ? null : notes[r].string));
}

// Un reparto guardado vale si sienta exactamente las cuerdas que suenan.
const fits = (row, notes, n) => row?.length === n
  && row.filter(s => s !== null).sort().join() === notes.map(x => x.string).sort().join();

// La tabla entera. Respeta lo que traigan los pasos en `seats` y completa lo que
// falte o haya dejado de valer, partiendo de un acorde donde suenan todas las voces y
// yendo hacia los dos lados. Una voz que calla guarda su última nota: al volver, es ella.
export function seatsOf(steps, tuning) {
  const cols = steps.map(s => sounding(s.frets, tuning));
  const n = Math.max(0, ...cols.map(c => c.length));
  const rows = steps.map((s, k) => (fits(s.seats, cols[k], n) ? s.seats : null));
  let anchor = rows.findIndex((r, k) => r && cols[k].length === n);
  if (anchor < 0) {
    anchor = cols.findIndex(c => c.length === n);
    if (anchor < 0) return { n: 0, seats: [] };
    rows[anchor] = cols[anchor].map(x => x.string);
  }
  for (const dir of [1, -1]) {
    const last = rows[anchor].map(string => ({ string, midi: cols[anchor].find(x => x.string === string).midi, dir: 0 }));
    for (let k = anchor + dir; k >= 0 && k < steps.length; k += dir) {
      rows[k] ??= seat(cols[k], last);
      rows[k].forEach((string, v) => {
        if (string === null) return;
        const { midi } = cols[k].find(x => x.string === string);
        last[v] = { string, midi, dir: Math.sign(midi - last[v].midi) };
      });
    }
  }
  return { n, seats: rows };
}

// Las líneas, listas para pintar y contar: `lines[v][k]` es la nota de la voz v en el
// acorde k (null si calla), con los tres criterios por separado.
export function linesOf(steps, tuning) {
  const { n, seats } = seatsOf(steps, tuning);
  const lines = Array.from({ length: n }, (_, v) => {
    let prev = null;
    return steps.map((s, k) => {
      const string = seats[k][v];
      if (string === null) return null;
      const fret = s.frets[string], midi = tuning[string] + fret;
      const delta = prev && midi - prev.midi;
      const sameString = !!prev && prev.string === string;
      const c = {
        midi, note: noteName(midi), string, fret, delta, sameString,
        still: sameString && delta === 0,
        gap: !!prev && prev.k !== k - 1, // vuelve después de callar
        locked: !!s.locked?.includes(string),
      };
      prev = { midi, string, k };
      return c;
    });
  });
  // Un cruce es de una pareja, y se marca en las dos.
  steps.forEach((_, k) => lines.forEach((a, i) => lines.slice(i + 1).forEach(b => {
    if (a[k] && b[k] && a[k].midi < b[k].midi) a[k].crossed = b[k].crossed = true;
  })));
  return { n, seats, lines };
}

// Cómo se mueven dos voces entre sí en un paso.
export function motion(a, b) {
  if (!a && !b) return "still";
  if (!a || !b) return "oblique";
  if (Math.sign(a) !== Math.sign(b)) return "contrary";
  return a === b ? "parallel" : "similar";
}
export const MOTIONS = { still: "quietas las dos", oblique: "oblicuo", contrary: "contrario", parallel: "paralelo", similar: "directo" };

// Una voz frente a otra línea externa (la melodía o el bajo), acorde a acorde: qué es
// respecto a ella, cómo se mueven y si una tensión se resuelve por grado conjunto.
export function against(line, melody) {
  return line.map((c, k) => {
    if (!c || melody[k] === null) return null;
    const kind = hear(c.midi - melody[k]);
    const next = melody[k + 1] == null ? null : line[k + 1];
    return {
      kind,
      degree: c.midi === melody[k] ? "unísono" : c.midi % 12 === melody[k] % 12 ? "la misma nota" : degreeName(noteName(melody[k]), c.note),
      motion: k && c.delta !== null && !c.gap && melody[k - 1] !== null ? motion(c.delta, melody[k] - melody[k - 1]) : null,
      resolves: ["rub", "color"].includes(kind) && !!next && !next.gap && Math.abs(next.delta) <= 2
        && ["consonant", "double"].includes(hear(next.midi - melody[k + 1])),
    };
  });
}

// El acorde que hay debajo de un paso, aunque una voz se haya salido de él: es respecto a
// lo que una nota es ajena. Si ya no quedan dos notas suyas, ahí no hay tal acorde.
export function underOf(step, tuning) {
  const symbol = step.symbol ?? step.under;
  if (!symbol) return null;
  const s = structureOf(symbol);
  const own = new Set(voicesOf(step.frets, tuning).map(x => x.midi % 12).filter(c => s.chromas.includes(c)));
  return own.size > 1 ? s : null;
}

// Qué hace una nota que no es de su acorde. Se lee en la secuencia de cambios, que es lo
// que hay: un retardo dura aquí un acorde entero, sin decir en qué parte del compás cae.
export const NOTE_ROLES = {
  suspension: "retardo", anticipation: "anticipación", passing: "nota de paso",
  neighbor: "bordadura", pedal: "nota pedal", tension: "nota añadida",
};
// `roles[v][k]`: null si la nota es del acorde, o si no se sabe cuál es.
export function cellRoles(lines, steps, tuning) {
  const under = steps.map(s => underOf(s, tuning));
  const foreign = (c, k) => !!c && !!under[k] && !under[k].chromas.includes(c.midi % 12);
  return lines.map(line => line.map((c, k) => {
    if (!foreign(c, k)) return null;
    const prev = c.gap ? null : line[k - 1], next = line[k + 1];
    const a = prev ? c.delta : null, b = next ? next.midi - c.midi : null;
    const step = d => d !== null && d !== 0 && Math.abs(d) <= 2;
    if (a === 0 && !foreign(prev, k - 1) && step(b) && !foreign(next, k + 1)) return "suspension";
    if (b === 0 && a !== 0 && under[k + 1] && !foreign(next, k + 1)) return "anticipation";
    if (step(a) && step(b)) return Math.sign(a) === Math.sign(b) ? "passing" : a === -b ? "neighbor" : "tension";
    return a === 0 && (b === 0 || b === null) ? "pedal" : "tension";
  }));
}

// ── Qué ha salido ───────────────────────────────────────────────────────────

const handAt = frets => { const f = frets.filter(x => x > 0); return f.length ? Math.min(...f) : null; };

// Los números de una secuencia, con lo musical y lo físico aparte: la conducción más
// fina puede ser la más incómoda, y al revés. Sin nota final.
export function report(steps, tuning, melody) {
  const { lines } = linesOf(steps, tuning);
  const cells = lines.flat().filter(c => c && c.delta !== null);
  const rel = lines.flatMap(l => against(l, melody)).filter(Boolean);
  let shift = 0, still = 0, hand = null;
  steps.forEach((s, k) => {
    const at = handAt(s.frets);
    if (at !== null && hand !== null) shift += Math.abs(at - hand);
    hand = at ?? hand;
    if (k) still += stillBetween(steps[k - 1], s);
  });
  const count = f => cells.filter(f).length;
  const roles = cellRoles(lines, steps, tuning).flat();
  let parallel = 0;
  steps.forEach((_, k) => lines.forEach((a, i) => lines.slice(i + 1).forEach(b => {
    if (k && a[k]?.delta && a[k].delta === b[k]?.delta) parallel++;
  })));
  return {
    music: {
      moved: cells.reduce((n, c) => n + Math.abs(c.delta), 0),
      held: count(c => c.delta === 0),
      steps: count(c => Math.abs(c.delta) === 1 || Math.abs(c.delta) === 2),
      chromatic: count(c => Math.abs(c.delta) === 1),
      leaps: count(c => Math.abs(c.delta) > 4),
      crossed: steps.reduce((n, _, k) => n + crossings(lines.map(l => l[k]?.midi ?? null)), 0),
      contrary: rel.filter(r => r.motion === "contrary").length,
      oblique: rel.filter(r => r.motion === "oblique").length,
      rubs: rel.filter(r => r.kind === "rub").length,
      resolved: rel.filter(r => r.resolves).length,
      parallel,
      foreign: roles.filter(Boolean).length,
      suspended: roles.filter(r => r === "suspension").length,
      anticipated: roles.filter(r => r === "anticipation").length,
    },
    hand: {
      shift, still,
      strings: count(c => !c.sameString),
      open: steps.reduce((n, s) => n + s.frets.filter(f => f === 0).length, 0),
      hard: steps.filter(s => !playable(s.frets)).length,
    },
  };
}

// ── Lo que se le pide a cada voz ────────────────────────────────────────────

// Un comportamiento es un coste (o un premio) por cada movimiento de esa voz. `d` es lo
// que se mueve en semitonos; `ref`, lo que se mueve la voz de referencia; `dir`, hacia
// dónde va; `hit`, si está en la nota pedal. Son preferencias: con bastante en contra,
// ceden. `ref`/`dir`/`note` dicen qué más hay que preguntar, y `wants`, qué alturas
// querría aunque no sean del acorde.
//
// Para los que miran la distancia, `gap` y `before` son los semitonos hasta la voz de
// referencia ahora y antes, y `late`, si ya se ha pasado de la mitad. Para los que juegan
// con el acorde, `foreign` y `was` dicen si la nota es ajena ahora y si lo era antes;
// `hung`, si estaba en un retardo; `last`, que ya no queda dónde resolver.
export const BEHAVIORS = {
  minimal: { name: "moverse poco", cost: ({ d }) => 0.8 * Math.abs(d) },
  common: { name: "guardar notas comunes", cost: ({ d }) => (d === 0 ? -2 : 0.5 * Math.min(4, Math.abs(d))) },
  step: { name: "ir por grados", cost: ({ d }) => { const s = Math.abs(d); return s === 0 ? 1.5 : s <= 2 ? -4 : 1 + 0.5 * s; } },
  contrary: {
    name: "ir al contrario de", ref: true,
    cost: ({ d, ref }) => (!ref ? 0 : !d ? 2 : Math.sign(d) === Math.sign(ref) ? 5 : Math.abs(d) <= 4 ? -5 : -3),
  },
  oblique: {
    name: "quedarse si se mueve", ref: true,
    cost: ({ d, ref }) => (ref ? (d ? 3 + 0.3 * Math.abs(d) : -4) : d ? -1 : 0),
  },
  chromatic: {
    name: "ir cromática", dir: true, wants: ({ m, dir }) => [m + dir],
    cost: ({ d, dir }) => (d === dir ? -8 : Math.abs(d) === 1 ? 2 : 3 + 0.5 * Math.abs(d)),
  },
  pedal: { name: "ser pedal en", note: true, wants: ({ target }) => [target], cost: ({ hit }) => (hit ? -6 : 6) },
  parallel: {
    name: "ir en paralelo con", ref: true,
    // Un semitono de diferencia sigue siendo ir juntas: son las terceras de una escala.
    cost: ({ d, ref }) => (!ref ? (d ? 2 : 0) : d === ref ? -5 : d && Math.sign(d) === Math.sign(ref) && Math.abs(d - ref) === 1 ? -4 : 4),
  },
  converge: { name: "acercarse a", ref: true, cost: ({ d, gap, before }) => approach(d, before - gap, gap <= 3) },
  diverge: { name: "alejarse de", ref: true, cost: ({ d, gap, before }) => approach(d, gap - before, gap >= 24) },
  wedge: {
    name: "acercarse y luego alejarse de", ref: true,
    cost: ({ d, gap, before, late }) => (late ? approach(d, gap - before, gap >= 24) : approach(d, before - gap, gap <= 3)),
  },
  suspend: {
    name: "retardar", wants: ({ m, was }) => (was ? [] : [m]),
    cost: ({ d, foreign, was, hung, last }) => {
      const s = Math.abs(d);
      if (hung) return !foreign && s && s <= 2 ? -7 : 4;
      if (!d && foreign && !was) return last ? 5 : -5;
      return s ? (s <= 2 ? -0.5 : 1 + 0.3 * s) : 0.5;
    },
  },
  anticipate: {
    name: "anticipar", wants: ({ m, was }) => (was ? [m] : [m - 1, m + 1, m - 2, m + 2]),
    cost: ({ d, foreign, was, last }) => {
      const s = Math.abs(d);
      if (was) return !d && !foreign ? -8 : 5;
      if (foreign) return last ? 5 : s && s <= 2 ? -4 : 1;
      return s ? (s <= 2 ? 0 : 1 + 0.3 * s) : 0.5;
    },
  },
  free: { name: "ir a su aire", cost: () => 0 },
};

// Ganar o perder distancia, sin saltos y hasta que ya no quede sitio.
function approach(d, gained, there) {
  if (there) return 0.3 * Math.abs(d);
  return gained > 0 ? (gained <= 4 ? -4 : -2) : gained < 0 ? 4 : 1.5;
}

// Un plan por voz: { type, ref, dir, note }. `ref` es "melody" o el número de otra voz;
// `note`, la altura del pedal, o null para «la nota con la que empiece».
export const makePlan = (type = "minimal", { ref = "melody", dir = -1, note = null } = {}) => ({ type, ref, dir, note });

// Lo que importa cada cosa en general, de 0 (da igual) a 1 (mucho). En 0.5 todo pesa
// lo que dicen los costes de abajo.
export const WEIGHTS = {
  move: { name: "moverse poco en total", value: 0.5 },
  common: { name: "notas que se quedan", value: 0.5 },
  leap: { name: "evitar saltos", value: 0.5 },
  cross: { name: "evitar cruces", value: 0.5 },
  register: { name: "cada voz en su registro", value: 0.5 },
  hand: { name: "comodidad de la mano", value: 0.5 },
  chord: { name: "respetar el acorde", value: 0.5 },
  melody: { name: "llevarse bien con la melodía", value: 0.5 },
  bass: { name: "llevarse bien con el bajo externo", value: 0.5 },
  // Los de contrapunto valen cero de fábrica: quien solo conduce unos acordes no los pide.
  line: { name: "que cada voz siga su línea", value: 0 },
  apart: { name: "que no vayan todas a una", value: 0 },
  resolve: { name: "que las tensiones resuelvan", value: 0 },
  harmony: { name: "que un acorde lleve al siguiente", value: 0, search: true }, // solo si se buscan acordes
};
export const defaultWeights = () => Object.fromEntries(Object.entries(WEIGHTS).map(([k, w]) => [k, w.value]));

// Lo físico es del motor de siempre: distancia de la mano y dedos quietos.
const HAND = { w: { hand: 0.3, still: 0.4 } };

function voiceCost(plan, move, w) {
  const { d, m, home } = move;
  const far = Math.max(0, Math.abs(m - home) - 5);
  let cost = BEHAVIORS[plan.type].cost(move) + w.register * 0.4 * far;
  // A su aire de verdad: tampoco se le cobra el movimiento general.
  if (plan.type === "free") return cost;
  cost += w.move * 0.5 * Math.abs(d);
  if (d === 0) cost -= w.common;
  if (Math.abs(d) > 4) cost += w.leap * (2 + (Math.abs(d) - 4) * 0.5);
  return cost;
}

// Que una voz tenga dibujo: seguir por grados hacia donde iba, no dar vueltas entre dos
// notas y, después de un salto, volver hacia dentro.
function lineCost(d, last) {
  const s = Math.abs(d), same = Math.sign(d) === Math.sign(last);
  if (!s) return last ? 0 : 0.4; // descansar está bien; no moverse nunca, menos
  if (s <= 2) return last && same && Math.abs(last) <= 2 ? -1.6 : d === -last ? 0.8 : Math.abs(last) > 4 && !same ? -1 : -0.5;
  return Math.abs(last) > 4 && same ? 1.5 : 0.3;
}

// Dos voces frente a frente. El paralelo no se veta: solo pesa algo más si es de octava o
// de quinta, que es cuando dos voces suenan a una.
const PAIR = { still: 0, oblique: -0.35, contrary: -0.7, similar: 0.3 };
const pairCost = (a, b, gap) => {
  const m = motion(a, b);
  return m === "parallel" ? (gap % 12 === 0 || gap % 12 === 7 ? 0.9 : 0.4) : PAIR[m];
};

const BEAM = 24, SHAPES = 70, ALTERED = 25;
// Buscando también los acordes hay muchos más caminos: se digita menos de cada uno, y los
// repartos raros solo se prueban en lo que ya promete con el reparto llano.
const WIDE = { beam: 18, shapes: 7, tried: 26 };
// Volver enseguida al mismo acorde se paga; repetir el que suena, más.
const RECENT = 3, RETURN = 1.3, REPEAT = 2;

// Qué nota del bajo externo suena con cada fragmento. Con ritmo en los dos, la que está
// sonando cuando llega el acorde, o null si ahí calla. Sin él, una por fragmento o una por nota
// de la melodía. Con otro número no se sabe cómo cuadran, y es mejor no inventarlo.
export function bassFor(piece, fragments) {
  const notes = piece.bass?.notes ?? [];
  if (!notes.length) return null;
  if (fragments[0]?.at !== undefined && rhythmOf(piece.bass) === "all") {
    const times = timeline(piece.bass);
    const midis = fragments.map(f => times.find(n => n.start <= f.at + 1e-6 && n.start + n.duration > f.at + 1e-6)?.midi ?? null);
    return midis.some(m => m !== null) ? midis : null;
  }
  if (notes.length === fragments.length) return notes.map(n => n.midi);
  return notes.length === piece.melody.notes.length ? fragments.map(f => notes[f.main.index].midi) : null;
}

// Cambiar una nota de una digitación por otra altura, en la misma cuerda.
function withPitch(v, string, midi, tuning) {
  const fret = midi - tuning[string];
  if (fret < 0 || fret > MAX_FRET) return null;
  const frets = v.frets.with(string, fret);
  return playable(frets) ? { ...measure(voicingOf(null, frets, tuning)), altered: true } : null;
}

// Conducir una secuencia: qué digitación de cada acorde y qué voz en cada cuerda, de
// manera que cada voz haga lo que se le pide.
//
//   steps    [{ symbol, frets, seats?, locked? }]  la armonización de partida
//   plans    un plan por voz, de arriba abajo; cuántos hay es cuántas voces suenan
//   weights  ver WEIGHTS
//
// Un paso puede traer `options` ([{ s, base }], de optionsAt) en vez de `symbol`: entonces el
// acorde también se busca, y con `key` y `sources` cuenta cómo lleva cada uno al siguiente.
// `avoid` son soluciones ya dadas: repetir sus notas en el mismo sitio se paga.
//
// Las voces cromáticas, los pedales, los retardos y las anticipaciones pueden pisar una nota
// que no es del acorde: se paga (`chord`), no se prohíbe. Las notas fijadas se respetan
// siempre. Es un haz y no un óptimo: devuelve una buena, o null si en esta afinación no hay.
export function conduct({
  steps, fragments, plans, weights = defaultWeights(), opt, tuning = TUNINGS[0].midis, bass = null,
  key = null, sources = [], avoid = [],
}) {
  const n = plans.length;
  const wide = steps.some(s => s.options);
  const melody = fragments.map(f => f.main.midi);
  // Los pesos van de 0 a 1 y 0.5 es lo normal.
  const w = Object.fromEntries(Object.keys(WEIGHTS).map(k => [k, 2 * (weights[k] ?? WEIGHTS[k].value)]));
  const pedals = plans.flatMap(p => (p.type === "pedal" && p.note !== null ? [p.note] : []));
  const current = steps.every(s => s.frets) ? seatsOf(steps, tuning) : { n: 0 };
  const colorOf = v => [...v.pcs].sort((a, b) => a - b).join();

  const pools = steps.map((step, k) => {
    const fixed = (step.locked ?? []).filter(x => step.frets?.[x] >= 0).map(string => ({
      string, fret: step.frets[string],
      voice: current.n === n ? current.seats[k].indexOf(string) : null,
    }));
    const force = v => {
      const frets = [...v.frets];
      for (const x of fixed) frets[x.string] = x.fret;
      if (frets.every((f, i) => f === v.frets[i])) return v;
      return playable(frets) ? { ...measure(voicingOf(null, frets, tuning)), altered: true } : null;
    };
    const used = avoid.map(steps => colorOf(voicingOf(null, steps[k].frets, tuning)));
    const seen = new Set();
    const pool = (step.options ?? [{ s: structureOf(step.symbol), base: 0 }]).flatMap(({ s, base }) => {
      const price = v => {
        let cost = 0.6 * (base + w.melody * voicingCost(v, s, fragments[k], { ...opt, density: n }));
        if (bass && bass[k] !== null) for (const m of v.midis) cost += w.bass * ((hear(m - bass[k]) === "rub" ? 1.5 : 0) + (m < bass[k] ? 0.6 : 0));
        if (sources.includes("quartal")) cost -= 0.9 * v.fourths;
        if (used.length) { const color = colorOf(v); cost += 1.5 * used.filter(x => x === color).length; }
        return cost;
      };
      // La digitación de partida entra siempre, pero si trae una nota de fuera no es el acorde.
      const mine = step.frets && !step.options ? measure(voicingOf(step.symbol, step.frets, tuning)) : null;
      const own = mine ? [[...mine.pcs].every(c => s.chromas.includes(c)) ? mine : { ...mine, symbol: null, altered: true }] : [];
      const ranked = [...shapesFor(s.symbol, tuning), ...own]
        .filter(v => fixed.length || v.midis.length === n)
        .map(v => (fixed.length ? force(v) : v))
        .filter(v => v && v.midis.length === n && !seen.has(v.frets.join()) && seen.add(v.frets.join()))
        .map(v => ({ v, s, k, fixed, price, cost: price(v) + (v.altered ? 2 * w.chord : 0) }))
        .sort((a, b) => a.cost - b.cost);
      const top = wide ? WIDE.shapes : SHAPES;
      // Las que ya traen un pedal pedido entran aunque no estén entre las primeras.
      const withPedal = pedals.length ? ranked.slice(top).filter(x => x.v.midis.some(m => pedals.includes(m))).slice(0, wide ? 5 : 40) : [];
      return [...ranked.slice(0, top), ...withPedal];
    });
    return wide ? pool.sort((a, b) => a.cost - b.cost) : pool;
  });
  if (!n || !pools.length || pools.some(pool => !pool.length)) return null;

  const deal = deals(n, n);
  const straight = [Array.from({ length: n }, (_, v) => v)];
  const isForeign = (x, midi) => !x.s.chromas.includes(midi % 12);
  // Lo que no depende de quién lleve cada nota: la mano y cómo se llega a este acorde.
  const arrive = (state, x) => {
    let cost = state.cost + x.cost + w.hand * linkCost(state.x.v, x.v, HAND);
    if (!key) return cost;
    cost += w.harmony * progressCost(state.x.s, x.s, key, sources);
    if (state.x.s === x.s) cost += REPEAT;
    for (let back = state.prev, i = 1; back && i < RECENT; back = back.prev, i++) if (back.x.s === x.s) cost += RETURN;
    return cost;
  };
  const place = (state, x, deals) => {
    const notes = sounding(x.v.frets, tuning);
    const foreign = notes.map(c => isForeign(x, c.midi));
    const tense = notes.map((c, r) => foreign[r] || hear(c.midi - melody[x.k]) === "rub");
    const led = state ? melody[x.k] - melody[x.k - 1] : 0;
    let best = null;
    for (const order of deals) {
      if (x.fixed.some(f => f.voice !== null && f.voice >= 0 && notes[order[f.voice]].string !== f.string)) continue;
      const midis = order.map(r => notes[r].midi);
      const deltas = midis.map((m, v) => (state ? m - state.midis[v] : 0));
      const home = state?.home ?? midis;
      let cost = 2 * w.cross * crossings(midis);
      plans.forEach((plan, v) => {
        const target = plan.note ?? home[v];
        const hit = midis[v] === target;
        if (!state) { if (plan.type === "pedal" && !hit) cost += 4; return; }
        const d = deltas[v], outside = plan.ref === "melody" || !(plan.ref < n);
        cost += voiceCost(plan, {
          d, m: midis[v], home: home[v], dir: plan.dir, hit,
          ref: outside ? led : deltas[plan.ref],
          gap: Math.abs(midis[v] - (outside ? melody[x.k] : midis[plan.ref])),
          before: Math.abs(state.midis[v] - (outside ? melody[x.k - 1] : state.midis[plan.ref])),
          foreign: foreign[order[v]], was: state.foreign[v], hung: state.hung[v],
          late: x.k > steps.length / 2, last: x.k === steps.length - 1,
        }, w);
        if (notes[order[v]].string !== state.seats[v]) cost += 0.25 * w.hand;
        if (w.line && plan.type !== "pedal") cost += w.line * lineCost(d, state.deltas[v]);
        if (w.resolve && state.tense[v]) cost += w.resolve * (d && Math.abs(d) <= 2 && !tense[order[v]] ? -1.2 : d ? 0.8 : 0.3);
        if (w.apart) {
          cost += w.apart * pairCost(d, led, Math.abs(midis[v] - melody[x.k]));
          for (let u = v + 1; u < n; u++) cost += w.apart * pairCost(d, deltas[u], Math.abs(midis[v] - midis[u]));
        }
      });
      if (!best || cost < best.cost) best = { cost, midis, deltas, home, order };
    }
    if (!best) return null;
    const { midis, deltas, home, order } = best;
    const far = order.map(r => foreign[r]);
    return {
      cost: best.cost + (state ? arrive(state, x) : x.cost),
      midis, deltas, home, x, prev: state,
      foreign: far, tense: order.map(r => tense[r]),
      hung: far.map((f, v) => !!state && f && !deltas[v] && !state.foreign[v]),
      seats: order.map(r => notes[r].string),
    };
  };

  // Lo que una voz querría aquí aunque no sea del acorde, metido a la fuerza en las
  // digitaciones que ya tienen una nota al lado.
  const bend = (state, pool) => {
    const out = [];
    const seen = new Set(pool.map(x => x.v.frets.join()));
    plans.forEach((plan, v) => {
      const wants = BEHAVIORS[plan.type].wants?.({ m: state.midis[v], dir: plan.dir, target: plan.note ?? state.home[v], was: state.foreign[v] }) ?? [];
      for (const want of wants) for (const x of pool.slice(0, ALTERED)) {
        if (x.v.midis.includes(want)) continue;
        for (const note of sounding(x.v.frets, tuning)) {
          if (Math.abs(note.midi - want) > 3 || x.fixed.some(f => f.string === note.string)) continue;
          const bent = withPitch(x.v, note.string, want, tuning);
          if (!bent || seen.has(bent.frets.join())) continue;
          // Eligiendo también el acorde, tiene que seguir oyéndose alguno debajo.
          if (wide && [...bent.pcs].filter(c => x.s.chromas.includes(c)).length < 2) continue;
          seen.add(bent.frets.join());
          out.push({ ...x, v: bent, cost: x.price(bent) + 2 * w.chord });
        }
      }
    });
    return out;
  };

  const byCost = (a, b) => a.cost - b.cost;
  const grow = (state, pool) => {
    const all = [...pool, ...bend(state, pool)];
    if (!wide) return all.map(x => place(state, x, deal));
    return all.map(x => place(state, x, straight)).filter(Boolean).sort(byCost).slice(0, WIDE.tried).map(s => place(state, s.x, deal));
  };

  // Empezar donde se estaba, si se puede: es la misma armonización, conducida.
  const start = wide ? null : steps[0].frets.join();
  let beam = pools[0].map(x => {
    const s = place(null, x, straight);
    return s && { ...s, cost: s.cost - (x.v.frets.join() === start ? 1.5 : 0) };
  }).filter(Boolean).sort(byCost).slice(0, 3 * BEAM);
  for (const pool of pools.slice(1)) {
    beam = beam.flatMap(state => grow(state, pool)).filter(Boolean).sort(byCost).slice(0, wide ? WIDE.beam : BEAM);
  }
  if (!beam[0]) return null;
  const chain = [];
  for (let s = beam[0]; s; s = s.prev) chain.unshift(s);
  return {
    cost: beam[0].cost,
    steps: chain.map(({ x, seats }, k) => ({
      symbol: x.v.altered ? null : x.v.symbol, under: x.s.symbol, frets: x.v.frets, seats, position: x.v.position, altered: !!x.v.altered,
      locked: steps[k].locked ?? [], ...(steps[k].shift && { shift: steps[k].shift }),
    })),
  };
}

// Lo pedido, tal como se guarda: { plans, weights }. Lo que no se entienda, de fábrica.
export function readWeights(given, weights = defaultWeights()) {
  return Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, given?.[k] >= 0 && given[k] <= 1 ? given[k] : v]));
}
export function readLead(lead) {
  const weights = readWeights(lead?.weights);
  const plans = Array.isArray(lead?.plans) && lead.plans.length >= 2 && lead.plans.length <= 6 ? lead.plans.map((p, _, all) => makePlan(
    Object.hasOwn(BEHAVIORS, p?.type) ? p.type : "minimal",
    {
      ref: Number.isInteger(p?.ref) && p.ref >= 0 && p.ref < all.length ? p.ref : "melody",
      dir: p?.dir === 1 ? 1 : -1,
      note: Number.isInteger(p?.note) ? p.note : null,
    },
  )) : null;
  return { plans, weights };
}

// ── Estrategias para comparar ───────────────────────────────────────────────

// Puntos de partida con carácter distinto. Donde hay varias voces que podrían llevar
// la línea se prueban un par y se enseña la que mejor sale.
export const STRATEGIES = [
  {
    id: "minimal", name: "Movimiento mínimo",
    why: "Cada voz va a lo que tiene más cerca sin salirse de los acordes. Los acordes se funden, y puede pasar inadvertido.",
    plans: n => [Array.from({ length: n }, () => makePlan("minimal"))],
  },
  {
    id: "chromatic", name: "Línea cromática que baja",
    why: "Una voz de dentro cae de semitono en semitono aunque se salga del acorde; las demás la sujetan.",
    plans: n => (n > 3 ? [1, 2] : [1]).map(v => Array.from({ length: n }, (_, i) => (i === v ? makePlan("chromatic", { dir: -1 }) : makePlan("common")))),
  },
  {
    id: "pedal", name: "Nota pedal",
    why: "Una nota no se mueve pase lo que pase debajo. Donde no es del acorde, tensa.",
    plans: n => [0, 1].map(v => Array.from({ length: n }, (_, i) => (i === v ? makePlan("pedal") : makePlan("minimal")))),
  },
  {
    id: "contrary", name: "Contraria a la melodía",
    why: "Cuando la melodía sube, la voz de arriba de la guitarra baja, y al revés: se abren y se cierran.",
    plans: n => [Array.from({ length: n }, (_, i) => (i === 0 ? makePlan("contrary") : makePlan("minimal")))],
  },
  {
    id: "one", name: "Una camina, las demás aguantan",
    why: "Una voz va por grados y las otras se quedan quietas mientras el acorde las deje.",
    plans: n => [1, n - 1].map(v => Array.from({ length: n }, (_, i) => (i === v ? makePlan("step") : makePlan("common")))),
  },
];

export function strategy(s, n, args) {
  return s.plans(n)
    .map(plans => { const out = conduct({ ...args, plans }); return out && { ...out, plans }; })
    .filter(Boolean)
    .sort((a, b) => a.cost - b.cost)[0] ?? null;
}

// ── Editar a mano ───────────────────────────────────────────────────────────
// Todas devuelven pasos nuevos, y ninguna exige que el resultado sea un acorde con
// nombre ni que la mano llegue: eso se cuenta (`playable`), no se impide.

// Llevar una voz a otra altura en un acorde: en su cuerda si cabe y la mano llega; si
// no, en una cuerda libre; si no, recolocando el acorde entero sin cambiar las demás
// notas; y si tampoco, en su cuerda igualmente. Null si no hay dónde ponerla. El acorde deja de llamarse como la propuesta.
export function setVoicePitch(steps, k, v, midi, tuning) {
  const { seats } = seatsOf(steps, tuning);
  const own = seats[k]?.[v];
  if (own == null) return null;
  const { frets, locked = [] } = steps[k];
  const options = tuning
    .map((open, string) => ({ string, fret: midi - open }))
    .filter(o => o.fret >= 0 && o.fret <= MAX_FRET && (o.string === own || frets[o.string] < 0))
    .map(o => ({ ...o, frets: frets.with(own, -1).with(o.string, o.fret) }));
  const again = () => {
    const midis = seats[k].map((s, u) => (u === v ? midi : s === null ? null : tuning[s] + frets[s]));
    return handings(midis, handAt(frets) ?? 1, tuning, seats[k].map((s, u) => (u !== v && locked.includes(s) ? s : null)))[0];
  };
  const pick = options.find(o => o.string === own && playable(o.frets))
    ?? options.find(o => playable(o.frets)) ?? again() ?? options.find(o => o.string === own);
  if (!pick) return null;
  const row = pick.seats ?? seats[k].with(v, pick.string);
  // Se fijan los repartos de todos: cambiar una nota no debe cambiar quién es quién.
  return steps.map((s, i) => (i !== k ? { ...s, seats: seats[i] } : {
    ...s, symbol: null, under: s.symbol ?? s.under ?? null, frets: pick.frets,
    seats: row,
    locked: locked.map(x => (x === own ? row[v] : x)),
  }));
}

// Lo mismo, pero diciendo en qué cuerda y traste: null si esa cuerda es de otra voz.
export function placeVoice(steps, k, v, { string, fret }, tuning) {
  const { seats } = seatsOf(steps, tuning), own = seats[k]?.[v];
  if (own == null || (string !== own && steps[k].frets[string] >= 0)) return null;
  const { frets, locked = [], symbol, under } = steps[k];
  // Si la altura es la misma, el acorde sigue siendo el que era.
  const same = tuning[own] + frets[own] === tuning[string] + fret;
  return steps.map((s, i) => (i !== k ? { ...s, seats: seats[i] } : {
    ...s, ...(!same && { symbol: null, under: symbol ?? under ?? null }),
    frets: frets.with(own, -1).with(string, fret), seats: seats[i].with(v, string), locked: locked.map(x => (x === own ? string : x)),
  }));
}

// Llevar una línea a otras alturas, nota a nota: `to(cell)` dice cuál. Null si alguna no
// tiene dónde ponerse, que media línea movida no es la línea que se pedía.
function mapLine(steps, v, tuning, to, from = 0) {
  const { lines } = linesOf(steps, tuning);
  return lines[v].reduce((acc, c, k) => {
    if (!acc || !c || k < from || to(c) === c.midi) return acc;
    return setVoicePitch(acc, k, v, to(c), tuning);
  }, steps);
}
// La línea entera, o desde el acorde `from`, a otra altura.
export const shiftLine = (steps, v, semitones, tuning, from = 0) => mapLine(steps, v, tuning, c => c.midi + semitones, from);
// Al revés: donde subía baja lo mismo, desde su primera nota.
export function invertLine(steps, v, tuning) {
  const first = linesOf(steps, tuning).lines[v].find(Boolean);
  return mapLine(steps, v, tuning, c => 2 * first.midi - c.midi);
}

// Conducir una sola voz y dejar las demás como están.
export function conductVoice(v, args) {
  const { seats, n } = seatsOf(args.steps, args.tuning);
  if (args.plans.length !== n || seats.some(row => row.includes(null))) return null;
  const out = conduct({ ...args, steps: args.steps.map((s, k) => ({ ...s, locked: [...new Set([...s.locked ?? [], ...seats[k].filter((_, u) => u !== v)])] })) });
  return out && { ...out, steps: out.steps.map((s, k) => ({ ...s, locked: args.steps[k].locked ?? [] })) };
}

// Desde el acorde k, la voz a sigue por donde iba la b y al revés. Es lo que hace
// falta cuando el reparto propuesto no es el que oyes: no cambia ni una nota.
export function swapVoices(steps, k, a, b, tuning) {
  const { seats } = seatsOf(steps, tuning);
  return steps.map((s, i) => i < k ? { ...s, seats: seats[i] } : {
    ...s, seats: seats[i].with(a, seats[i][b]).with(b, seats[i][a]),
    ...(s.shift && { shift: s.shift.with(a, s.shift[b]).with(b, s.shift[a]) }),
  });
}

// Que una voz llegue `beats` negras tarde a un acorde, o antes si es negativo. Con cero, a tiempo.
export function setShift(steps, k, v, beats, tuning) {
  const { n } = seatsOf(steps, tuning);
  const shift = Array.from({ length: n }, (_, u) => (u === v ? beats : steps[k].shift?.[u] ?? 0));
  return steps.with(k, { ...steps[k], shift: shift.some(Boolean) ? shift : null });
}

export function toggleLock(steps, k, v, tuning) {
  const string = seatsOf(steps, tuning).seats[k]?.[v];
  if (string == null) return steps;
  const locked = steps[k].locked ?? [];
  return steps.with(k, { ...steps[k], locked: locked.includes(string) ? locked.filter(x => x !== string) : [...locked, string] });
}

// Las maneras de tocar unas alturas, una por voz (null si calla), de la más cercana a `near`
// a la más lejana. `keep[v]` es la cuerda de la que esa voz no se puede mover.
function handings(midis, near, tuning, keep = []) {
  const voices = midis.map((midi, v) => ({ v, midi })).filter(x => x.midi !== null);
  const out = [];
  const walk = (i, frets, row) => {
    if (i === voices.length) {
      const used = frets.map((f, s) => (f >= 0 ? s : -1)).filter(s => s >= 0);
      if (used.at(-1) - used[0] === used.length - 1 && playable(frets)) out.push({ frets, seats: row });
      return;
    }
    const { v, midi } = voices[i];
    for (let s = 0; s < 6; s++) {
      const fret = midi - tuning[s];
      if (frets[s] >= 0 || fret < 0 || fret > MAX_FRET || (keep[v] != null && s !== keep[v])) continue;
      walk(i + 1, frets.with(s, fret), row.with(v, s));
    }
  };
  walk(0, [-1, -1, -1, -1, -1, -1], new Array(midis.length).fill(null));
  const away = x => Math.abs((handAt(x.frets) ?? near) - near);
  return out.sort((a, b) => away(a) - away(b));
}

// Las mismas alturas, en otras cuerdas: nada cambia al oído y todo en la mano. Cada
// voz conserva su nota; las fijadas no se mueven de sitio.
export function fingerings(steps, k, tuning) {
  const { seats } = seatsOf(steps, tuning);
  const { frets, locked = [] } = steps[k];
  return handings(seats[k].map(s => (s === null ? null : tuning[s] + frets[s])), handAt(frets) ?? 1, tuning, seats[k].map(s => (locked.includes(s) ? s : null)))
    .map(x => ({ ...steps[k], ...x }));
}

// ── Dibujarlo ───────────────────────────────────────────────────────────────

// El recorrido de las voces: el tiempo hacia la derecha y la altura hacia arriba, con
// los diagramas encima. Es el mapa de voces de las otras pestañas con la altura a
// escala, que es lo que deja ver un cruce, un salto o dos líneas que se abren.
// Seguida y gruesa, la nota que se queda en su cuerda; seguida y fina, la que se queda
// pero cambia de cuerda; a trazos, la que se mueve; punteada, la que ha callado.
//
// `heads` es { position, title, sub } por acorde; `outside`, las líneas de otros
// instrumentos ({ cls, midis }), que se dibujan sin mezclarse. Cada nota de guitarra es
// un <g class="vnode"> con data-voice y data-step, para quien lo monte.
export function contourSvg(lines, heads, { outside = [], sel = null, roles = [] } = {}) {
  const CW = 118, TOP = 96, ST = 9, X0 = 58;
  const all = [...lines.flat().filter(Boolean).map(c => c.midi), ...outside.flatMap(o => o.midis.filter(m => m !== null))];
  const hi = Math.max(...all), lo = Math.min(...all);
  const y = midi => TOP + 14 + (hi - midi) * ST;
  const W = X0 * 2 + CW * (heads.length - 1), H = y(lo) + 18;
  const el = [`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">`];
  // Dos notas a menos de dos semitonos se pisarían: la segunda se corre a un lado.
  const xs = heads.map((_, k) => {
    const col = [...lines.map((l, v) => ({ id: v, midi: l[k]?.midi })), ...outside.map((o, i) => ({ id: `o${i}`, midi: o.midis[k] }))]
      .filter(c => c.midi != null).sort((a, b) => b.midi - a.midi);
    const at = new Map();
    let side = 0;
    col.forEach((c, i) => {
      side = i && (col[i - 1].midi - c.midi) * ST < 16 ? (side + 1) % 3 : 0;
      at.set(c.id, X0 + CW * k + [0, 36, -36][side]);
    });
    return at;
  });
  heads.forEach((h, k) => {
    const x = X0 + CW * k;
    if (h.position) el.push(shapeSvg(h.position).replace("<svg ", `<svg class="shape" x="${x - 20}" y="0" width="40" height="44" `));
    el.push(`<text class="title" x="${x}" y="60" text-anchor="middle" font-size="12">${h.title}</text>`,
      `<text class="sub" x="${x}" y="74" text-anchor="middle" font-size="9.5">${h.sub}</text>`);
  });
  const edge = (cls, x1, m1, x2, m2, text) => {
    el.push(`<line class="${cls}" x1="${x1 + 17}" y1="${y(m1)}" x2="${x2 - 17}" y2="${y(m2)}"/>`);
    if (text) el.push(`<text class="delta ${cls}" x="${(x1 + x2) / 2}" y="${(y(m1) + y(m2)) / 2 - 3}" text-anchor="middle" font-size="9">${text}</text>`);
  };
  const box = (x, midi, text) => `<rect x="${x - 17}" y="${y(midi) - 8}" width="34" height="16" rx="4"/>`
    + `<text x="${x}" y="${y(midi) + 3.5}" text-anchor="middle" font-size="10">${text}</text>`;
  outside.forEach((o, i) => {
    o.midis.forEach((m, k) => {
      if (k && m !== null && o.midis[k - 1] !== null) edge(`outside ${o.cls}`, xs[k - 1].get(`o${i}`), o.midis[k - 1], xs[k].get(`o${i}`), m, "");
    });
    o.midis.forEach((m, k) => m !== null && el.push(`<g class="onode ${o.cls}">${box(xs[k].get(`o${i}`), m, pitchName(m))}</g>`));
  });
  lines.forEach((line, v) => {
    const on = sel ? (sel.voice === v ? " on" : " off") : "";
    let last = null;
    line.forEach((c, k) => {
      if (!c) return;
      if (last !== null) {
        const kind = c.gap ? "gap" : c.still ? "still" : c.delta === 0 ? "held" : Math.abs(c.delta) > 4 ? "move leap" : "move";
        edge(`v${v} ${kind}${on}`, xs[last].get(v), line[last].midi, xs[k].get(v), c.midi, c.delta ? `${c.delta > 0 ? "+" : "−"}${Math.abs(c.delta)}` : "");
      }
      last = k;
    });
  });
  lines.forEach((line, v) => line.forEach((c, k) => {
    if (!c) return;
    const x = xs[k].get(v);
    const picked = sel?.voice === v && sel.step === k;
    const what = [voiceName(v, lines.length), pitchName(c.midi), `${6 - c.string}ª cuerda, ${c.fret ? `traste ${c.fret}` : "al aire"}`,
      c.delta !== null && !c.sameString && "cambia de cuerda", roles[v]?.[k] && NOTE_ROLES[roles[v][k]], c.crossed && "cruzada con otra voz", c.locked && "fijada"].filter(Boolean).join(" · ");
    el.push(`<g class="vnode v${v}${picked ? " picked" : ""}${sel && sel.voice !== v ? " off" : ""}" data-voice="${v}" data-step="${k}" tabindex="0" role="button" aria-label="${what}"><title>${what}</title>`
      + box(x, c.midi, pitchName(c.midi))
      + `<text class="string${c.delta !== null && !c.sameString ? " moved" : ""}" x="${x + 19}" y="${y(c.midi) - 2}" font-size="7.5">${6 - c.string}ª${c.locked ? " ●" : ""}${c.crossed ? " ×" : ""}${roles[v]?.[k] ? " ◆" : ""}</text></g>`);
  }));
  el.push("</svg>");
  return el.join("");
}
