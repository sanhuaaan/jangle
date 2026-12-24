import { noteName } from "./notes.js";
import { pitchName } from "./melody.js";
import { degreeName, degreeShort } from "./identify.js";
import { voiceName, linesOf, motion } from "./voices.js";
import { hear, natureText, relationOf } from "./harmonize.js";
import { compareRow } from "./counterpoint.js";
import { HAPPENINGS } from "./score.js";
import { barLength, pulseOf, strength, same, whereText, figureName } from "./time.js";

// El arreglo entero, leído: qué suena en cada momento, cómo se mueve cada línea, en qué se
// diferencian dos versiones, y el dibujo. Todo sale de una partitura (score.js) ya hecha:
// aquí no se busca ni se cambia nada, y por eso mirar otra cosa no recalcula el arreglo.

const EPS = 1e-6;
const endOf = e => e.start + e.duration;
const isGuitar = who => typeof who === "number";

// Las líneas que hay, de arriba abajo: melodía, guitarra y bajo externo.
export function tracksOf({ events }) {
  const n = 1 + Math.max(-1, ...events.filter(e => isGuitar(e.who)).map(e => e.who));
  const has = who => events.some(e => e.who === who);
  return [
    ...(has("melody") ? [{ who: "melody", name: "melodía" }] : []),
    ...Array.from({ length: n }, (_, who) => ({ who, name: voiceName(who, n) })),
    ...(has("bass") ? [{ who: "bass", name: "bajo externo" }] : []),
  ];
}

const lineOf = (score, who) => score.events.filter(e => e.who === who).sort((a, b) => a.start - b.start);
export const noteAt = (score, who, t) => score.events.find(e => e.who === who && e.start <= t + EPS && endOf(e) > t + EPS) ?? null;
export const stepAt = (score, t) => Math.max(0, score.chords.findLastIndex(c => c.start <= t + EPS));

// En qué cuerda y traste está una nota de guitarra en ese momento, y de qué acorde es: una
// nota larga puede pasar por varios.
export const cellAt = (score, event, t) => event.cells?.findLast(c => score.chords[c.step].start <= t + EPS) ?? event.cells?.[0] ?? null;

// ── Cómo se mueve ───────────────────────────────────────────────────────────

const moveKind = d => { const a = Math.abs(d); return !a ? "same" : a === 1 ? "semitone" : a === 2 ? "step" : a <= 4 ? "skip" : "leap"; };
export const MOVES = { same: "repite", semitone: "semitono", step: "tono", skip: "tercera", leap: "salto" };

// De cada nota a la siguiente de su línea. `rest` es lo que calla entre las dos.
export const linksOf = score => tracksOf(score).flatMap(({ who }) => {
  const line = lineOf(score, who);
  return line.slice(1).map((to, i) => {
    const from = line[i], delta = to.midi - from.midi;
    return { who, from, to, at: to.start, delta, kind: moveKind(delta), rest: Math.max(0, to.start - endOf(from)) };
  });
});

// Lo que hace `ref` cada vez que `who` se mueve: contrario, oblicuo… null si `ref` calla.
export function motionsOf(score, links, who, ref) {
  return links.filter(l => l.who === who && l.delta).map(l => {
    const other = links.find(x => x.who === ref && same(x.at, l.at));
    const d = other ? other.delta : noteAt(score, ref, l.at) ? 0 : null;
    return { at: l.at, delta: l.delta, midi: l.to.midi, ref: d, motion: d === null ? null : motion(l.delta, d) };
  });
}

// Dónde calla cada línea, también antes de su primera nota.
export const silencesOf = score => tracksOf(score).flatMap(({ who }) => {
  const line = lineOf(score, who);
  return line.flatMap((e, i) => {
    const start = i ? endOf(line[i - 1]) : 0;
    return e.start - start > EPS ? [{ who, midi: (line[i - 1] ?? e).midi, start, duration: e.start - start }] : [];
  });
});

// Notas que aguantan mientras el acorde cambia al menos dos veces.
export const pedalsOf = ({ events, chords }) => events.filter(e =>
  chords.filter((c, k) => k && c.start > e.start + EPS && c.start < endOf(e) - EPS && c.name !== chords[k - 1].name).length > 1);

// Cuándo una línea pasa al otro lado de otra. Solo el momento en que ocurre.
export function crossingsOf(score) {
  const tracks = tracksOf(score), out = [], under = new Set();
  // Un puntero por línea: con arreglos largos, buscar cada vez desde el principio se nota.
  const lines = tracks.map(t => lineOf(score, t.who)), at = tracks.map(() => 0);
  for (const t of [...new Set(score.events.map(e => e.start))].sort((a, b) => a - b)) {
    const now = lines.map((line, i) => {
      while (at[i] < line.length && endOf(line[at[i]]) <= t + EPS) at[i]++;
      const e = line[at[i]];
      return e && e.start <= t + EPS ? e.midi : null;
    });
    for (let i = 0; i < now.length; i++) for (let j = i + 1; j < now.length; j++) {
      if (now[i] === null || now[j] === null) continue;
      const id = `${i},${j}`;
      if (now[i] >= now[j]) under.delete(id);
      else if (!under.has(id)) { under.add(id); out.push({ at: t, a: tracks[i].who, b: tracks[j].who, midi: (now[i] + now[j]) / 2 }); }
    }
  }
  return out;
}

// ── Un instante ─────────────────────────────────────────────────────────────

const SIZES = ["unísono", "2ª menor", "2ª mayor", "3ª menor", "3ª mayor", "4ª justa", "tritono", "5ª justa", "6ª menor", "6ª mayor", "7ª menor", "7ª mayor"];
// La distancia de verdad entre dos alturas, con sus octavas: 13 semitonos son una 9ª menor.
export function intervalName(semitones) {
  const d = Math.abs(semitones), octaves = Math.floor(d / 12), name = SIZES[d % 12];
  if (!octaves) return name;
  if (d % 12 === 0) return octaves === 1 ? "octava" : `${octaves} octavas`;
  if (octaves > 1 || d % 12 === 6) return `${name} y ${octaves === 1 ? "una octava" : `${octaves} octavas`}`;
  return name.replace(/^\d/, x => Number(x) + 7);
}

const rootOf = chord => (chord?.s && chord.s.root !== null && chord.s.root >= 0 ? noteName(chord.s.root) : null);

// Lo que suena en `t`, de agudo a grave, visto desde la línea `ref`. De cada nota: qué es del
// acorde (`degree`), si es suya (`own`, null si no hay acorde), su distancia a `ref`, y si ya
// venía sonando cuando llegó la de `ref` (o el acorde, si `ref` calla).
export function momentAt(score, t, ref = "melody") {
  const step = stepAt(score, t), chord = score.chords[step], root = rootOf(chord);
  const from = noteAt(score, ref, t);
  const notes = tracksOf(score).flatMap(({ who, name }) => {
    const event = noteAt(score, who, t);
    if (!event) return [];
    return [{
      who, name, event, midi: event.midi, held: event.start < (from ?? chord).start - EPS, cell: cellAt(score, event, t),
      own: chord.s ? chord.s.chromas.includes(event.midi % 12) : null,
      degree: root && degreeName(root, noteName(event.midi)), short: root && degreeShort(root, noteName(event.midi)),
      distance: from && who !== ref ? event.midi - from.midi : null,
      kind: from && who !== ref ? hear(event.midi - from.midi) : null,
    }];
  }).sort((a, b) => b.midi - a.midi);
  return { at: t, step, chord, notes, ref: from };
}

// Las parejas que rozan en ese momento, y las tensiones con `ref`, con lo que pasa después:
// "resolves", "stays" (sigue tensa) o "ends" (una de las dos calla).
export function tensionsAt(score, t, ref = "melody") {
  const { notes } = momentAt(score, t, ref);
  const out = [];
  notes.forEach((a, i) => notes.slice(i + 1).forEach(b => {
    const kind = hear(a.midi - b.midi);
    if (kind !== "rub" && !(kind === "color" && (a.who === ref || b.who === ref))) return;
    const until = Math.min(endOf(a.event), endOf(b.event));
    const x = noteAt(score, a.who, until), y = noteAt(score, b.who, until);
    const after = x && y ? hear(x.midi - y.midi) : null;
    out.push({
      a, b, kind, name: intervalName(a.midi - b.midi), until,
      fate: after === null ? "ends" : after === "rub" || after === "color" ? "stays" : "resolves",
      next: x && y ? { a: x.midi, b: y.midi, name: intervalName(x.midi - y.midi) } : null,
    });
  }));
  return out.sort((p, q) => (q.kind === "rub") - (p.kind === "rub"));
}
export function tensionText({ a, b, name, fate, next, kind }) {
  const moved = [[a, next?.a], [b, next?.b]].filter(([n, m]) => next && m !== n.midi)
    .map(([n, m]) => `${n.name} ${m > n.midi ? "sube" : "baja"} a ${pitchName(m)}`).join(" y ");
  const then = fate === "ends" ? "hasta que una de las dos calla" : `${moved ? `${moved}, y ` : ""}${fate === "stays" ? `sigue tensa: ${next.name}` : `queda en ${next.name}`}`;
  return `${pitchName(a.midi)} (${a.name}) y ${pitchName(b.midi)} (${b.name}), ${name}${kind === "rub" ? ", rozan" : ""}. Después, ${then}.`;
}

// ── Un acorde y lo que cambia al llegar ─────────────────────────────────────

const RELATIONS = { dominant: "tira hacia el siguiente como dominante", tritone: "baja un semitono al siguiente, como sustituto de tritono", passing: "es de paso hacia el siguiente", fall: "cae por quintas al siguiente" };

// Las notas de guitarra que siguen, las que llegan y las que se van, por altura.
export function chordAt(score, k, key) {
  const chord = score.chords[k], before = score.chords[k - 1]?.midis ?? [], after = score.chords[k + 1];
  const now = chord.midis ?? [], real = c => c?.s && rootOf(c);
  return {
    ...chord,
    nature: real(chord) ? natureText(chord.s, key) : null,
    relation: real(chord) && real(after) ? RELATIONS[relationOf(chord.s, after.s)] ?? null : null,
    kept: now.filter(m => before.includes(m)), added: now.filter(m => !before.includes(m)), gone: before.filter(m => !now.includes(m)),
  };
}

// ── Dos versiones ───────────────────────────────────────────────────────────

// En qué se diferencian dos maneras de armonizar lo mismo. Cuenta, no puntúa: cada cosa va
// por su lado. Si no tienen las mismas voces, se emparejan la de arriba y el bajo.
export function diffOf(a, b, ctx) {
  const { tuning } = ctx;
  const x = linesOf(a.steps, tuning), y = linesOf(b.steps, tuning);
  const pairs = Array.from({ length: Math.min(x.n, y.n) }, (_, v) => (v === Math.min(x.n, y.n) - 1 ? [x.n - 1, y.n - 1] : [v, v]));
  const pitches = lines => lines.flat().filter(Boolean).map(c => c.midi);
  const register = ({ lines }) => { const m = pitches(lines); return { low: Math.min(...m), high: Math.max(...m), mean: m.reduce((s, z) => s + z, 0) / m.length }; };
  const midisOf = s => s.frets.map((f, i) => (f < 0 ? null : tuning[i] + f)).filter(m => m !== null).sort((p, q) => p - q).join();
  return {
    chords: a.score.chords.flatMap((c, k) => (c.name === b.score.chords[k].name ? [] : [{ step: k, at: c.start, a: c.name, b: b.score.chords[k].name }])),
    voices: pairs.map(([v, w]) => ({
      a: v, b: w, name: voiceName(v, x.n),
      changed: x.lines[v].flatMap((c, k) => (c?.midi === y.lines[w][k]?.midi ? [] : [k])),
    })),
    sizes: [x.n, y.n],
    register: [register(x), register(y)],
    // Las mismas alturas tocadas en otro sitio: cambia la mano y no lo que suena.
    refingered: a.steps.flatMap((s, k) => (s.frets.join() !== b.steps[k].frets.join() && midisOf(s) === midisOf(b.steps[k]) ? [k] : [])),
    rows: [compareRow(a.steps, ctx), compareRow(b.steps, ctx)],
  };
}

// ── Dibujo ──────────────────────────────────────────────────────────────────

export const GRID = { row: 10, top: 40, left: 8 };
// Cuánto mide una negra para que quepa todo en `width`, y los límites del zoom.
export const fitPx = (score, width) => Math.max(3, Math.min(120, (width - 2 * GRID.left) / score.length));

// La cuadrícula: tiempo hacia la derecha, altura hacia arriba, y los acordes en una banda
// encima. Cada línea va de su color y sus notas se unen: fina por grados, punteada por
// semitono, gruesa si salta. `ghost` son notas de otra versión, a trazos.
//
// Los grupos llevan `data-who`: apagar u ocultar una línea es poner una clase, no redibujar.
export function gridSvg(score, { what = [], px = null, ghost = [], links = linksOf(score) } = {}) {
  const { events, chords, meter, length } = score;
  const { row: ROW, top: TOP, left: X0 } = GRID;
  const PX = px ?? Math.max(24, Math.min(56, 900 / length));
  const all = [...events, ...ghost].map(e => e.midi);
  const hi = Math.max(...all), lo = Math.min(...all);
  const x = t => X0 + t * PX, y = midi => TOP + 10 + (hi - midi) * ROW;
  const W = x(length) + 8, H = y(lo) + ROW + 8;
  const r = v => Math.round(v * 10) / 10;
  const cls = who => (isGuitar(who) ? `v${who}` : who);
  const el = [`<svg viewBox="0 0 ${r(W)} ${H}" width="${r(W)}" height="${H}" data-px="${PX}" data-x0="${X0}" data-hi="${hi}" xmlns="http://www.w3.org/2000/svg">`,
    `<rect class="range" x="0" y="0" width="0" height="${H}"/>`];
  for (let m = Math.ceil(lo / 12) * 12; m <= hi; m += 12) el.push(`<line class="octave" x1="${X0}" y1="${y(m) + ROW / 2}" x2="${r(W - 8)}" y2="${y(m) + ROW / 2}"><title>${pitchName(m)}</title></line>`);
  // Con el dibujo muy lejos, solo compases; y de lejos del todo, uno de cada cuatro numerado.
  const pulse = pulseOf(meter), bar = meter ? barLength(meter) : null, every = bar && bar * PX < 18 ? 4 : 1;
  const tick = pulse * PX >= 7 ? pulse : bar ?? pulse * Math.ceil(7 / (pulse * PX));
  for (let i = 0; i * tick <= length + EPS; i++) {
    const t = i * tick, isBar = meter && strength(t, meter) === 3, no = isBar && Math.round(t / bar);
    el.push(`<line class="${isBar ? "bar" : "pulse"}" x1="${r(x(t))}" y1="${isBar ? 12 : TOP}" x2="${r(x(t))}" y2="${H}"/>`);
    if (isBar && no % every === 0 && t < length - EPS) el.push(`<text class="barno" x="${r(x(t) + 3)}" y="10" font-size="8">${no + 1}</text>`);
  }
  for (const c of chords) {
    const w = c.duration * PX - 2;
    el.push(`<g class="chordspan${c.name ? "" : " none"}" data-step="${c.step}"><title>${c.name ?? "sin acorde"}, ${figureName(c.duration)}</title>`
      + `<rect x="${r(x(c.start) + 1)}" y="15" width="${r(Math.max(1, w))}" height="18" rx="3"/>`
      + `<text x="${r(x(c.start) + 5)}" y="27.5" font-size="10">${!c.name || w < 8 ? "" : w > c.name.length * 6 + 4 ? c.name : "·"}</text></g>`);
  }
  for (const s of silencesOf(score)) {
    el.push(`<line class="rest ${cls(s.who)}" data-who="${s.who}" x1="${r(x(s.start) + 2)}" y1="${y(s.midi) + ROW / 2}" x2="${r(x(s.start + s.duration) - 3)}" y2="${y(s.midi) + ROW / 2}"><title>silencio, ${figureName(s.duration)}</title></line>`);
  }
  for (const l of links) {
    if (!l.delta) continue;
    const up = l.delta > 0;
    el.push(`<line class="link ${l.kind} ${cls(l.who)}" data-who="${l.who}" x1="${r(x(endOf(l.from)) - 1)}" y1="${y(l.from.midi) + (up ? 0 : ROW - 1)}" x2="${r(x(l.at) + 0.5)}" y2="${y(l.to.midi) + (up ? ROW - 1 : 0)}">`
      + `<title>${pitchName(l.from.midi)} ${up ? "sube" : "baja"} a ${pitchName(l.to.midi)}, ${intervalName(l.delta)}</title></line>`);
  }
  for (const e of ghost) {
    el.push(`<rect class="other ${cls(e.who)}" x="${r(x(e.start))}" y="${y(e.midi)}" width="${r(Math.max(2, e.duration * PX - 1.5))}" height="${ROW - 1}" rx="2"><title>${pitchName(e.midi)}, en la otra versión</title></rect>`);
  }
  const pedals = new Set(pedalsOf(score));
  events.forEach((e, i) => {
    const w = e.duration * PX - 1.5, pedal = pedals.has(e), name = pitchName(e.midi);
    el.push(`<g class="ev ${cls(e.who)}${e.assumed ? " assumed" : ""}${pedal ? " pedal" : ""}" data-who="${e.who}" data-i="${i}">`
      + `<title>${name} · ${e.assumed ? "duración supuesta" : figureName(e.duration)} · ${whereText(e.start, meter)}${pedal ? " · pedal: aguanta mientras cambian los acordes" : ""}</title>`
      + `<rect x="${r(x(e.start))}" y="${y(e.midi)}" width="${r(Math.max(2, w))}" height="${ROW - 1}" rx="2"/>`
      + `${w > name.length * 5 + 2 ? `<text x="${r(x(e.start) + 3)}" y="${y(e.midi) + 7.5}" font-size="8">${name}${pedal && w > 60 ? " pedal" : ""}</text>` : ""}</g>`);
  });
  for (const h of what) {
    if (h.kind !== "change") el.push(`<rect class="odd ${h.kind}" data-who="${h.who}" x="${r(x(h.at))}" y="${y(h.midi) + ROW - 2}" width="${r(Math.max(1, (h.until - h.at) * PX - 1.5))}" height="2.5"><title>${HAPPENINGS[h.kind]}</title></rect>`);
  }
  for (const c of crossingsOf(score)) {
    el.push(`<text class="cross" x="${r(x(c.at))}" y="${r(y(c.midi) + 8)}" text-anchor="middle" font-size="10" data-pair="${c.a},${c.b}">×<title>Aquí se cruzan dos líneas</title></text>`);
  }
  el.push(`<g class="overlay"></g><line class="playhead" x1="${X0}" y1="0" x2="${X0}" y2="${H}"/></svg>`);
  return el.join("");
}

export const MOTION_MARKS = { contrary: ["↕", "contrario"], oblique: ["–", "oblicuo"], parallel: ["=", "paralelo"], similar: ["≈", "directo"] };
// Lo que se pone encima al elegir: la distancia de cada nota que suena a la de `ref` y, si
// hay una línea elegida, cómo se mueve cada vez respecto a `against`.
export function overlaySvg(score, { hi, px }, { at, who = null, links, against = "melody", hidden = new Set() }) {
  const { row: ROW, top: TOP, left: X0 } = GRID;
  const x = t => Math.round((X0 + t * px) * 10) / 10, y = midi => TOP + 10 + (hi - midi) * ROW;
  const { notes } = momentAt(score, at, who ?? "melody"), shown = notes.filter(n => !hidden.has(n.who));
  const out = [];
  if (shown.length > 1) out.push(`<line class="now" x1="${x(at)}" y1="${y(shown[0].midi)}" x2="${x(at)}" y2="${y(shown.at(-1).midi) + ROW - 1}"/>`);
  const right = x(at) > x(score.length) - 90;
  for (const n of shown) {
    if (n.distance === null) continue;
    const text = intervalName(n.distance), w = text.length * 4.6 + 6;
    out.push(`<g class="gap ${n.kind}"><rect x="${right ? x(at) - w - 4 : x(at) + 4}" y="${y(n.midi) - 1}" width="${w}" height="${ROW + 1}" rx="2"/>`
      + `<text x="${right ? x(at) - w - 1 : x(at) + 7}" y="${y(n.midi) + 7.5}" font-size="8">${text}</text></g>`);
  }
  if (who !== null && who !== against && !hidden.has(who)) {
    for (const m of motionsOf(score, links, who, against)) {
      if (m.motion && MOTION_MARKS[m.motion]) out.push(`<text class="motion ${m.motion}" x="${x(m.at)}" y="${y(m.midi) - 2}" text-anchor="middle" font-size="12">${MOTION_MARKS[m.motion][0]}<title>${MOTION_MARKS[m.motion][1]}</title></text>`);
    }
  }
  return out.join("");
}
