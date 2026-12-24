import { Chord, Note } from "tonal";
import { noteName } from "./notes.js";
import { MAX_FRET } from "./guitar.js";
import { parseFigure, figureCode, meterOf, meterText } from "./time.js";

// El modelo de la pestaña Melodía. Una pieza junta lo que viene dado de fuera:
//
//   { version, melody, bass, key, chords, meter, tempo }
//
// - `melody` y `bass` son líneas: dos voces externas (un saxo, quien canta, un
//   bajo), del mismo tipo y sin relación con lo que toque la guitarra. Nada aquí
//   supone que sus notas estén dentro de un acorde ni que quepan en el mástil.
// - `key` es el centro tonal, con su modo (los de harmonize.js), y `chords` una progresión;
//   los dos, opcionales.
// - `meter` es el compás ({ beats, unit }) o null, y `tempo` los pulsos por minuto, solo
//   para escucharla.
//
// Las voces de guitarra que se construyan entre las dos NO van aquí: serán el
// resultado de leer una pieza, y habrá muchos posibles para la misma. Guardarlas
// dentro mezclaría lo que has escrito con lo que se te propone.
//
// Una línea es `{ notes }`, y cada nota:
//
//   { midi, name, duration, rest, position, change, splits }
//
// - `midi` es la altura real y la que manda. `name` es cómo se ha escrito
//   (Db4 y C#4 son el mismo midi), y siempre nombra ese midi.
// - `duration` va en negras, o null si no se ha dicho. El orden es el del
//   array, y cuándo empieza cada nota se deduce (`timeline`, en time.js): guardar además
//   un índice o un inicio sería tener que cuadrarlos al reordenar.
// - `rest` es el silencio que lleva delante, en negras. Va en la nota y no como una nota
//   muda para que nadie tenga que saltarse notas que no lo son.
// - `position` es { string, fret } (0 = 6ª, como en todo Jangle), o null si nadie
//   ha elegido dónde tocarla.
// - `change` dice si aquí cambia el acorde: true, false, o null para que lo
//   decida la lectura de la línea (harmonize.js). Es de la nota y no de una lista
//   de cortes aparte para que sobreviva a mover e insertar.
// - `splits` son los cambios de acorde que ocurren MIENTRAS suena, en negras desde que
//   empieza: así una nota larga atraviesa varios acordes. Sin duración no significan nada.
//
// Todas las operaciones devuelven una pieza o una línea nueva: así deshacer es
// guardar la anterior.

export const KEY = "jangle.melody";
// "major" y "minor" son el jónico y el eólico: se llaman así desde antes de que hubiera más.
export const MODE_IDS = ["major", "dorian", "phrygian", "lydian", "mixolydian", "minor", "locrian"];
const VERSION = 1;

export const emptyLine = () => ({ notes: [] });
export const emptyPiece = () => ({ version: VERSION, melody: emptyLine(), bass: null, key: null, chords: null, meter: null, tempo: null });

// ── Notas ───────────────────────────────────────────────────────────────────

// La octava es la que suena: la 6ª al aire es E2 y la 1ª, E4.
export const pitchName = midi => `${noteName(midi)}${Math.floor(midi / 12) - 1}`;

export const makeNote = (midi, { name = pitchName(midi), duration = null, rest = 0, position = null, change = null, splits = [] } = {}) =>
  ({ midi, name, duration, rest, position, change, splits });

const PITCH = /^([a-g])(##|bb|#|b)?(-?\d)?$/i;

// Lee "F#4", "bb3", "E♭5"… Lanza con un mensaje para enseñar tal cual.
export function parseNote(text) {
  const m = text.trim().replaceAll("♯", "#").replaceAll("♭", "b").match(PITCH);
  if (!m) throw new Error(`No entiendo "${text}": escribe la nota y su octava, como D4 o F#4.`);
  const pc = m[1].toUpperCase() + (m[2] ?? "").toLowerCase();
  if (m[3] === undefined) throw new Error(`A "${text}" le falta la octava: ${pc}4, por ejemplo.`);
  const name = pc + m[3];
  const midi = Note.midi(name);
  if (midi === null) throw new Error(`"${text}" queda fuera de lo que se puede oír.`);
  return makeNote(midi, { name });
}

// Varias de golpe, separadas como los acordes del campo de arriba. El ritmo es opcional: la
// figura va detrás de dos puntos ("D4:n", "E4:c.", "F4:1.5") y un guion es un silencio ("-:n").
export function parseNotes(text) {
  const out = [];
  let rest = 0;
  for (const token of text.split(/[\s,|]+/).filter(Boolean)) {
    const [what, figure, ...more] = token.split(":");
    const beats = figure === undefined ? null : parseFigure(figure);
    if (more.length || (figure !== undefined && beats === null)) throw new Error(`No entiendo la duración de "${token}": usa r, b, n, c o s (redonda, blanca, negra, corchea, semicorchea), con punto si lleva puntillo, o un número de negras.`);
    if (what === "-") {
      if (beats === null) throw new Error("Di cuánto dura el silencio: -:n, por ejemplo.");
      rest += beats;
      continue;
    }
    out.push({ ...parseNote(what), duration: beats, rest });
    rest = 0;
  }
  if (rest) throw new Error("Un silencio va delante de una nota, y detrás del último no hay ninguna.");
  return out;
}

// Lo contrario: una línea como se escribiría.
export const lineText = line => line.notes
  .map(n => `${n.rest ? `-:${figureCode(n.rest)} ` : ""}${n.name}${n.duration === null ? "" : `:${figureCode(n.duration)}`}`).join(" ");

// La posición elegida, si con esta afinación sigue dando esa altura. Al cambiar
// de afinación no se borra: volver a la de antes la recupera.
export function placedAt(note, tuning) {
  const at = note.position;
  return at && tuning[at.string] + at.fret === note.midi ? at : null;
}

// ── Editar una línea ────────────────────────────────────────────────────────

export const insertNotes = (line, notes, at = line.notes.length) =>
  ({ ...line, notes: line.notes.toSpliced(at, 0, ...notes) });

export const removeNote = (line, i) => ({ ...line, notes: line.notes.toSpliced(i, 1) });

export function moveNote(line, from, to) {
  if (to < 0 || to >= line.notes.length) return line;
  return { ...line, notes: line.notes.toSpliced(from, 1).toSpliced(to, 0, line.notes[from]) };
}

export const setDuration = (line, i, duration) =>
  ({ ...line, notes: line.notes.with(i, { ...line.notes[i], duration }) });

export const setRest = (line, i, rest) =>
  ({ ...line, notes: line.notes.with(i, { ...line.notes[i], rest }) });

// Llevar una nota `beats` negras más tarde (o antes, en negativo) sin que las demás se muevan:
// el hueco sale de los silencios de los lados y, si no hay, se lo quita a la que está en
// medio. Null si no cabe, o si no se sabe cuánto duran.
export function slideNote(line, i, beats) {
  const notes = line.notes.map(n => ({ ...n })), note = notes[i], prev = notes[i - 1], next = notes[i + 1];
  if (note.duration === null || (prev && prev.duration === null)) return null;
  const take = (from, what, amount) => {
    const rest = Math.min(from.rest, amount);
    from.rest -= rest;
    what.duration -= amount - rest;
  };
  if (beats > 0) {
    if (next) take(next, note, beats);
    note.rest += beats;
  } else {
    if (note.rest < -beats && !prev) return null;
    take(note, prev ?? note, -beats);
    if (next) next.rest -= beats;
  }
  return [note, prev].some(n => n && n.duration < 0.0625) ? null : { ...line, notes };
}

// La misma figura para todas las que no tienen: es quien escribe quien lo dice, no Jangle.
export const fillDurations = (line, duration) =>
  ({ ...line, notes: line.notes.map(n => (n.duration === null ? { ...n, duration } : n)) });

// Poner o quitar un cambio de acorde dentro de una nota, `offset` negras después de empezar.
export function toggleSplit(line, i, offset) {
  const { splits } = line.notes[i];
  const next = splits.includes(offset) ? splits.filter(x => x !== offset) : [...splits, offset].sort((a, b) => a - b);
  return { ...line, notes: line.notes.with(i, { ...line.notes[i], splits: next }) };
}
// Los que caen de verdad dentro: acortar una nota no borra los que se quedan fuera.
export const splitsOf = note => (note.duration === null ? [] : note.splits.filter(x => x > 0 && x < note.duration));

export const setChange = (line, i, change) =>
  ({ ...line, notes: line.notes.with(i, { ...line.notes[i], change }) });

// Cambiar la altura conserva el sitio en la secuencia y el ritmo. La posición
// es la de la nota nueva; si solo cambia la grafía, sigue valiendo la que había.
export function setPitch(line, i, note) {
  const old = line.notes[i];
  const position = note.position ?? (note.midi === old.midi ? old.position : null);
  return { ...line, notes: line.notes.with(i, { ...note, duration: old.duration, rest: old.rest, change: old.change, splits: old.splits, position }) };
}

// Subir o bajar sin salirse de la cuerda mientras quepa, que es lo que haría la
// mano. Si no cabe, la nota se queda con su altura y sin posición.
export function shiftNote(line, i, semitones, tuning) {
  const old = line.notes[i];
  const midi = old.midi + semitones;
  if (midi < 0 || midi > 127) return line;
  const at = placedAt(old, tuning);
  const fret = at && at.fret + semitones;
  const position = at && fret >= 0 && fret <= MAX_FRET ? { string: at.string, fret } : null;
  return setPitch(line, i, makeNote(midi, { position }));
}

// ── Guardar en este navegador ───────────────────────────────────────────────

const validNote = n => {
  if (!Number.isInteger(n?.midi) || n.midi < 0 || n.midi > 127) return null;
  const at = n.position;
  const inside = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  return makeNote(n.midi, {
    name: typeof n.name === "string" && Note.midi(n.name) === n.midi ? n.name : undefined,
    duration: Number.isFinite(n.duration) && n.duration > 0 ? n.duration : null,
    rest: Number.isFinite(n.rest) && n.rest > 0 ? n.rest : 0,
    splits: (Array.isArray(n.splits) ? n.splits : []).filter(x => Number.isFinite(x) && x > 0),
    position: at && inside(at.string, 5) && inside(at.fret, MAX_FRET) ? { string: at.string, fret: at.fret } : null,
    change: typeof n.change === "boolean" ? n.change : null,
  });
};

const validLine = line => ({ notes: (Array.isArray(line?.notes) ? line.notes : []).map(validNote).filter(Boolean) });

// Deja pasar lo que se entienda, como el cancionero.
export function parsePiece(raw) {
  const data = JSON.parse(raw);
  if (data?.version !== VERSION) return emptyPiece();
  const bass = validLine(data.bass);
  const chords = (Array.isArray(data.chords) ? data.chords : [])
    .filter(c => typeof c?.symbol === "string" && Chord.get(c.symbol).tonic)
    .map(c => ({ symbol: c.symbol, duration: Number.isFinite(c.duration) && c.duration > 0 ? c.duration : null }));
  const { tonic, mode } = data.key ?? {};
  return {
    version: VERSION,
    melody: validLine(data.melody),
    bass: bass.notes.length ? bass : null,
    key: typeof tonic === "string" && Note.get(tonic).pc ? { tonic, mode: MODE_IDS.includes(mode) ? mode : null } : null,
    chords: chords.length ? chords : null,
    meter: data.meter ? meterOf(meterText(data.meter)) : null,
    tempo: data.tempo >= 20 && data.tempo <= 300 ? data.tempo : null,
  };
}

// Leer nunca falla; escribir sí puede, y entonces se dice (ver library.js).
export function readPiece(storage) {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(KEY);
    return raw ? parsePiece(raw) : emptyPiece();
  } catch {
    return emptyPiece();
  }
}

export function writePiece(piece, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(KEY, JSON.stringify(piece));
  } catch {
    throw new Error("El navegador no ha dejado guardar la melodía: se perderá al cerrar la página.");
  }
}
