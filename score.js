import { noteName } from "./notes.js";
import { pitchName } from "./melody.js";
import { degreeName } from "./identify.js";
import { playable } from "./generate.js";
import { linesOf, underOf, voiceName } from "./voices.js";
import { describe } from "./harmonize.js";
import { timeline, filled, rhythmOf, spansOf, strength, whereText, barLength, pulseOf, same, figureName } from "./time.js";

// La partitura: melodía, bajo y guitarra puestos en el mismo tiempo. De aquí beben el
// dibujo, el sonido y el análisis, para que los tres hablen de lo mismo.
//
//   events  [{ who, group, midi, start, duration, assumed }]
//   chords  [{ start, duration, step, name, s }]
//
// `who` es "melody", "bass" o el número de una voz de guitarra; `group`, lo que se puede
// callar por separado. Una voz que se queda en su sitio al cambiar el acorde es UNA nota
// larga, no dos: es lo que hace que un pedal o un retardo lo sean.

export const GROUPS = { melody: "melodía", bass: "bajo externo", inner: "voces interiores", outer: "voces de fuera" };

// Una voz puede llegar a su acorde tarde o antes: `step.shift[v]`, en negras. Ni más allá
// de lo que duran los acordes que tiene a los lados.
const shiftAt = (steps, spans, k, v) => {
  const d = steps[k]?.shift?.[v] ?? 0;
  if (!k || !d) return 0;
  return d > 0 ? (d < spans[k].duration ? d : 0) : -d < spans[k - 1].duration ? d : 0;
};

function guitarEvents(steps, spans, tuning) {
  // Con huecos sin acorde no hay líneas que seguir: cada acorde suena por su cuenta.
  if (steps.some(s => !s)) {
    return steps.flatMap((s, k) => {
      if (!s) return [];
      const { lines, n } = linesOf([s], tuning);
      return lines.map(([c], v) => ({ who: v, group: v && v < n - 1 ? "inner" : "outer", midi: c.midi, ...spans[k] }));
    });
  }
  const { lines, n } = linesOf(steps, tuning);
  return lines.flatMap((line, v) => {
    const out = [];
    line.forEach((c, k) => {
      if (!c) return;
      const last = out.at(-1), end = spans[k].start + spans[k].duration;
      if (last && !c.gap && c.still) { last.end = end; return; }
      const start = spans[k].start + (last && !c.gap ? shiftAt(steps, spans, k, v) : 0);
      if (last && !c.gap) last.end = start;
      out.push({ who: v, group: v && v < n - 1 ? "inner" : "outer", midi: c.midi, start, end });
    });
    return out.map(({ end, ...e }) => ({ ...e, duration: end - e.start }));
  });
}

// El bajo externo con su propio ritmo. Si no lo tiene, una nota por acorde o una por nota de
// la melodía, si los números cuadran; si no, de negra en negra. Todo eso es supuesto.
function bassEvents(bass, melody, spans) {
  if (!bass?.notes.length) return [];
  const own = rhythmOf(bass) === "all";
  const at = own ? null : bass.notes.length === spans.length ? spans
    : bass.notes.length === melody.length ? melody : null;
  return (at ? bass.notes.map((n, i) => ({ ...n, start: at[i].start, duration: at[i].duration })) : timeline(filled(bass)))
    .map(n => ({ who: "bass", group: "bass", midi: n.midi, start: n.start, duration: n.duration, assumed: !own }));
}

// `steps` son los acordes elegidos, uno por fragmento, con null donde no hay.
export function scoreOf({ piece, fragments, steps = [], tuning }) {
  const line = filled(piece.melody);
  const notes = timeline(line);
  const spans = spansOf(fragments, line);
  const events = [
    ...notes.map(n => ({ who: "melody", group: "melody", midi: n.midi, name: n.name, start: n.start, duration: n.duration, assumed: !!n.assumed, index: n.index })),
    ...bassEvents(piece.bass, notes, spans),
    ...guitarEvents(fragments.map((_, k) => steps[k] ?? null), spans, tuning),
  ];
  const chords = spans.map((span, k) => {
    const step = steps[k];
    if (!step) return { ...span, step: k, name: null, s: null };
    const d = describe(step.symbol, step.frets, fragments[k], tuning);
    // Sin saber de qué acorde salió, el acorde es lo que suena.
    return { ...span, step: k, name: d.symbol, s: underOf(step, tuning) ?? { symbol: d.symbol, root: null, chromas: [...d.pcs] } };
  });
  return {
    events, chords, meter: piece.meter,
    length: Math.max(...events.map(e => e.start + e.duration)),
    assumed: events.some(e => e.assumed && e.who === "melody"),
  };
}

// ── Qué pasa en el tiempo ───────────────────────────────────────────────────

// Nombres de lo que hace una nota que no es del acorde que suena con ella. Describen; no hay
// ninguna que esté mal. Un retardo y una suspensión empiezan igual (una nota que sigue
// sonando cuando el acorde ya ha cambiado): el retardo cae por grado a una nota del acorde y
// la suspensión se queda colgando o se va de otra manera.
export const HAPPENINGS = {
  retardation: "retardo", suspension: "suspensión", anticipation: "anticipación", appoggiatura: "apoyatura",
  passing: "nota de paso", neighbor: "bordadura", tension: "tensión libre", change: "nota que atraviesa un cambio",
};

const whoName = (who, n) => (who === "melody" ? "la melodía" : who === "bass" ? "el bajo externo" : who === n - 1 ? "el bajo de guitarra" : `la ${voiceName(who, n)}`);

// Cada nota contra cada acorde con el que coincide. Con la melodía sin ritmo no hay nada que
// decir: lista vacía. `until` es hasta cuándo dura lo que se cuenta.
export function happenings({ events, chords, meter, assumed }) {
  if (assumed || chords.some(c => !c.s)) return [];
  const n = 1 + Math.max(...events.map(e => (typeof e.who === "number" ? e.who : -1)));
  const out = [];
  const foreign = (note, k) => !!chords[k] && !chords[k].s.chromas.includes(note.midi % 12);
  const chordAt = t => chords.findLastIndex(c => c.start < t + 1e-6);
  const isStep = (a, b) => a.midi !== b.midi && Math.abs(a.midi - b.midi) <= 2;
  const inChord = (note, c) => (c.s.root === null ? null : degreeName(noteName(c.s.root), noteName(note.midi)));
  const label = c => c.s.symbol;

  for (const who of new Set(events.map(e => e.who))) {
    const line = events.filter(e => e.who === who && !e.assumed).sort((a, b) => a.start - b.start);
    const name = whoName(who, n);
    line.forEach((note, i) => {
      const end = note.start + note.duration, first = chordAt(note.start);
      const touches = (a, b) => a && b && same(a.start + a.duration, b.start);
      const prev = touches(line[i - 1], note) ? line[i - 1] : null, next = touches(note, line[i + 1]) ? line[i + 1] : null;
      const lands = next && isStep(note, next) && !foreign(next, chordAt(next.start));
      const pitch = pitchName(note.midi);
      const say = (kind, k, from, until, text) => out.push({ kind, who, midi: note.midi, chord: k, at: from, until, text: `${text}`, where: whereText(from, meter) });
      for (let k = first; k < chords.length && chords[k].start < end - 1e-6; k++) {
        const c = chords[k], stop = Math.min(end, c.start + c.duration), after = chords[k + 1];
        const carried = k > first;
        if (carried) {
          const was = chords[k - 1], a = inChord(note, was), b = inChord(note, c);
          if (label(was) !== label(c) && !foreign(note, k) && !foreign(note, k - 1) && a && b) say("change", k, c.start, stop, `${pitch}, en ${name}, sigue sonando mientras cambia el acorde: era ${a} de ${label(was)} y pasa a ser ${b} de ${label(c)}.`);
        }
        if (!foreign(note, k)) continue;
        const from = Math.max(note.start, c.start), held = figureName(stop - from);
        const falls = next && `${next.midi < note.midi ? "baja" : "sube"} a ${pitchName(next.midi)}`;
        if (carried && !foreign(note, k - 1)) {
          if (lands && same(stop, end)) say("retardation", k, from, stop, `${pitch}, en ${name}, viene de ${label(chords[k - 1])} y se retrasa sobre ${label(c)} (${held}) antes de resolver: ${falls}.`);
          else say("suspension", k, from, stop, `${pitch}, en ${name}, viene de ${label(chords[k - 1])} y se queda sobre ${label(c)} sin ser del acorde (${held}).`);
        } else if (after && ((end > c.start + c.duration + 1e-6) || (next?.midi === note.midi && same(next.start, after.start))) && !foreign(note, k + 1)) {
          say("anticipation", k, from, stop, `${pitch}, en ${name}, se adelanta a ${label(after)}: suena ya sobre ${label(c)} (${held}).`);
        } else if (!carried && lands && (same(note.start, c.start) || (meter && strength(note.start, meter) > strength(next.start, meter)))) {
          say("appoggiatura", k, from, stop, `${pitch}, en ${name}, se apoya sobre ${label(c)} sin ser suya y resuelve: ${falls}.`);
        } else if (!carried && prev && next && isStep(prev, note) && isStep(note, next)) {
          const on = Math.sign(note.midi - prev.midi) === Math.sign(next.midi - note.midi);
          if (on) say("passing", k, from, stop, `${pitch}, en ${name}, es de paso entre ${pitchName(prev.midi)} y ${pitchName(next.midi)}, sobre ${label(c)}.`);
          else if (prev.midi === next.midi) say("neighbor", k, from, stop, `${pitch}, en ${name}, sale de ${pitchName(prev.midi)} y vuelve, sobre ${label(c)}.`);
          else say("tension", k, from, stop, `${pitch}, en ${name}, no es de ${label(c)} (${held}).`);
        } else say("tension", k, from, stop, `${pitch}, en ${name}, no es de ${label(c)} (${held}).`);
      }
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

// Si la mano puede con un desfase. Mientras dura conviven un acorde y una nota del otro: esa
// cuerda tiene que estar libre y los dedos, llegar. Null si puede; si no, por qué.
export function shiftTrouble(steps, k, v, tuning) {
  const d = steps[k]?.shift?.[v];
  if (!k || !d) return null;
  const { lines } = linesOf(steps, tuning);
  const now = lines[v]?.[k], before = lines[v]?.[k - 1];
  if (!now || !before || now.still) return null;
  const [chord, own, guest] = d > 0 ? [steps[k], now, before] : [steps[k - 1], before, now];
  const rest = chord.frets.with(own.string, -1);
  if (rest[guest.string] >= 0) return `la ${6 - guest.string}ª cuerda ya la usa otra voz`;
  return playable(rest.with(guest.string, guest.fret)) ? null : "la mano no llega a las dos cosas";
}

// ── Dibujo ──────────────────────────────────────────────────────────────────

// La cuadrícula: tiempo hacia la derecha, altura hacia arriba, compases, y los acordes en una
// banda encima. Las notas supuestas van a trazos. `what` son los happenings: cada tramo ajeno
// al acorde se raya encima de su nota.
export function gridSvg({ events, chords, meter, length }, { what = [], selected = null } = {}) {
  const PX = Math.max(24, Math.min(56, 900 / length)), ROW = 9, TOP = 40, X0 = 8;
  const hi = Math.max(...events.map(e => e.midi)), lo = Math.min(...events.map(e => e.midi));
  const x = t => X0 + t * PX, y = midi => TOP + 8 + (hi - midi) * ROW;
  const W = x(length) + 8, H = y(lo) + ROW + 8;
  const r = v => Math.round(v * 10) / 10;
  const el = [`<svg viewBox="0 0 ${r(W)} ${H}" width="${r(W)}" height="${H}" data-px="${PX}" data-x0="${X0}" xmlns="http://www.w3.org/2000/svg">`];
  const pulse = pulseOf(meter);
  for (let t = 0; t <= length + 1e-6; t += pulse) {
    const bar = meter && strength(t, meter) === 3;
    el.push(`<line class="${bar ? "bar" : "pulse"}" x1="${r(x(t))}" y1="${bar ? 12 : TOP}" x2="${r(x(t))}" y2="${H}"/>`);
    if (bar && t < length - 1e-6) el.push(`<text class="barno" x="${r(x(t) + 3)}" y="10" font-size="8">${Math.round(t / barLength(meter)) + 1}</text>`);
  }
  for (const c of chords) {
    el.push(`<g class="chordspan${c.name ? "" : " none"}" data-step="${c.step}"><title>${c.name ?? "sin acorde"}, ${figureName(c.duration)}</title>`
      + `<rect x="${r(x(c.start) + 1)}" y="15" width="${r(c.duration * PX - 2)}" height="18" rx="3"/>`
      + `<text x="${r(x(c.start) + 5)}" y="27.5" font-size="10">${c.name && c.duration * PX > c.name.length * 6 + 6 ? c.name : c.name ? "·" : ""}</text></g>`);
  }
  for (const e of events) {
    const cls = typeof e.who === "number" ? `v${e.who}` : e.who;
    const w = e.duration * PX - 1.5;
    el.push(`<g class="ev ${cls}${e.assumed ? " assumed" : ""}${e.who === "melody" && e.index === selected ? " picked" : ""}"${e.who === "melody" ? ` data-note="${e.index}"` : ""}>`
      + `<title>${pitchName(e.midi)} · ${e.assumed ? "duración supuesta" : figureName(e.duration)} · ${whereText(e.start, meter)}</title>`
      + `<rect x="${r(x(e.start))}" y="${y(e.midi)}" width="${r(Math.max(2, w))}" height="${ROW - 1}" rx="2"/>`
      + `${w > 20 ? `<text x="${r(x(e.start) + 3)}" y="${y(e.midi) + 7}" font-size="7.5">${pitchName(e.midi)}</text>` : ""}</g>`);
  }
  for (const h of what) {
    if (h.kind !== "change") el.push(`<rect class="odd" x="${r(x(h.at))}" y="${y(h.midi) + ROW - 1.5}" width="${r((h.until - h.at) * PX - 1.5)}" height="2.5"><title>${HAPPENINGS[h.kind]}</title></rect>`);
  }
  el.push(`<line class="playhead" x1="${X0}" y1="0" x2="${X0}" y2="${H}"/></svg>`);
  return el.join("");
}
