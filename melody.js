import { Chord, Note } from "tonal";
import { noteName } from "./notes.js";
import { MAX_FRET } from "./guitar.js";

// El modelo de la pestaña Melodía. Una pieza junta lo que viene dado de fuera:
//
//   { version, melody, bass, key, chords }
//
// - `melody` y `bass` son líneas: dos voces externas (un saxo, quien canta, un
//   bajo), del mismo tipo y sin relación con lo que toque la guitarra. Nada aquí
//   supone que sus notas estén dentro de un acorde ni que quepan en el mástil.
// - `key` es el centro tonal y `chords` una progresión; los dos, opcionales.
//
// Las voces de guitarra que se construyan entre las dos NO van aquí: serán el
// resultado de leer una pieza, y habrá muchos posibles para la misma. Guardarlas
// dentro mezclaría lo que has escrito con lo que se te propone.
//
// Una línea es `{ notes }`, y cada nota:
//
//   { midi, name, duration, position, change }
//
// - `midi` es la altura real y la que manda. `name` es cómo se ha escrito
//   (Db4 y C#4 son el mismo midi), y siempre nombra ese midi.
// - `duration` va en tiempos, o null si no se ha dicho. El orden es el del
//   array, y cuándo empieza cada nota se deduce (`timeline`): guardar además un
//   índice o un inicio sería tener que cuadrarlos al reordenar.
// - `position` es { string, fret } (0 = 6ª, como en todo Jangle), o null si nadie
//   ha elegido dónde tocarla.
// - `change` dice si aquí cambia el acorde: true, false, o null para que lo
//   decida la lectura de la línea (harmonize.js). Es de la nota y no de una lista
//   de cortes aparte para que sobreviva a mover e insertar.
//
// Todas las operaciones devuelven una pieza o una línea nueva: así deshacer es
// guardar la anterior.

export const KEY = "jangle.melody";
const VERSION = 1;

export const emptyLine = () => ({ notes: [] });
export const emptyPiece = () => ({ version: VERSION, melody: emptyLine(), bass: null, key: null, chords: null });

// ── Notas ───────────────────────────────────────────────────────────────────

// La octava es la que suena: la 6ª al aire es E2 y la 1ª, E4.
export const pitchName = midi => `${noteName(midi)}${Math.floor(midi / 12) - 1}`;

export const makeNote = (midi, { name = pitchName(midi), duration = null, position = null, change = null } = {}) =>
  ({ midi, name, duration, position, change });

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

// Varias de golpe, separadas como los acordes del campo de arriba.
export const parseNotes = text => text.split(/[\s,|]+/).filter(Boolean).map(parseNote);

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

export const setChange = (line, i, change) =>
  ({ ...line, notes: line.notes.with(i, { ...line.notes[i], change }) });

// Cambiar la altura conserva el sitio en la secuencia y la duración. La posición
// es la de la nota nueva; si solo cambia la grafía, sigue valiendo la que había.
export function setPitch(line, i, note) {
  const old = line.notes[i];
  const position = note.position ?? (note.midi === old.midi ? old.position : null);
  return { ...line, notes: line.notes.with(i, { ...note, duration: old.duration, change: old.change, position }) };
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

// Cuándo empieza cada nota, en tiempos desde el principio. A partir de la
// primera sin duración ya no se sabe: null, en vez de inventarse una negra.
export function timeline(line) {
  let start = 0;
  return line.notes.map((note, index) => {
    const at = start;
    start = start === null || note.duration === null ? null : start + note.duration;
    return { ...note, index, start: at };
  });
}

// ── Guardar en este navegador ───────────────────────────────────────────────

const validNote = n => {
  if (!Number.isInteger(n?.midi) || n.midi < 0 || n.midi > 127) return null;
  const at = n.position;
  const inside = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  return makeNote(n.midi, {
    name: typeof n.name === "string" && Note.midi(n.name) === n.midi ? n.name : undefined,
    duration: Number.isFinite(n.duration) && n.duration > 0 ? n.duration : null,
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
    key: typeof tonic === "string" && Note.get(tonic).pc ? { tonic, mode: ["major", "minor"].includes(mode) ? mode : null } : null,
    chords: chords.length ? chords : null,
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
