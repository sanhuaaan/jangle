// El tiempo musical: figuras, compás y dónde cae cada cosa.
//
// Todo se cuenta en negras, sea cual sea el compás: una corchea es 0.5 en 4/4 y en 6/8.
// Lo que cambia con el compás es el pulso (en 6/8 vale negra con puntillo), los compases y
// qué tiempos pesan. Sin compás hay duraciones pero no partes fuertes, y sin duraciones no
// hay tiempo: quien lo necesite para sonar puede suponerlo (`filled`), diciéndolo.

export const FIGURES = [
  { beats: 0.25, code: "s", name: "semicorchea" },
  { beats: 0.375, code: "s.", name: "semicorchea con puntillo" },
  { beats: 0.5, code: "c", name: "corchea" },
  { beats: 0.75, code: "c.", name: "corchea con puntillo" },
  { beats: 1, code: "n", name: "negra" },
  { beats: 1.5, code: "n.", name: "negra con puntillo" },
  { beats: 2, code: "b", name: "blanca" },
  { beats: 3, code: "b.", name: "blanca con puntillo" },
  { beats: 4, code: "r", name: "redonda" },
  { beats: 6, code: "r.", name: "redonda con puntillo" },
];
export const figureOf = beats => FIGURES.find(f => f.beats === beats) ?? null;
export const figureName = beats => figureOf(beats)?.name ?? `${beats.toLocaleString("es")} negras`;
export const figureCode = beats => figureOf(beats)?.code ?? String(beats);

// "n", "c.", "1.5", "1/2"… o null si no se entiende.
export function parseFigure(text) {
  const t = text.trim().toLowerCase();
  const known = FIGURES.find(f => f.code === t);
  if (known) return known.beats;
  const m = t.match(/^(\d+(?:\.\d+)?)(?:\/(\d+))?$/);
  const beats = m ? Number(m[1]) / Number(m[2] ?? 1) : NaN;
  return Number.isFinite(beats) && beats > 0 && beats <= 64 ? beats : null;
}

// ── Compás ──────────────────────────────────────────────────────────────────

export const METERS = ["4/4", "3/4", "2/4", "6/8", "12/8", "5/4", "7/8"];
export const meterOf = text => {
  const [beats, unit] = String(text).split("/").map(Number);
  return METERS.includes(text) ? { beats, unit } : null;
};
export const meterText = meter => (meter ? `${meter.beats}/${meter.unit}` : "");

export const barLength = meter => (meter.beats * 4) / meter.unit;
// En 6/8 y 12/8 se marca de tres en tres corcheas. Sin compás, la negra.
export const pulseOf = meter => (!meter ? 1 : meter.unit === 8 && meter.beats % 3 === 0 ? 1.5 : 4 / meter.unit);

const EPS = 1e-6;
export const same = (a, b) => Math.abs(a - b) < EPS;
const multiple = (x, of) => same(x / of, Math.round(x / of));

// Cuánto pesa un momento: 3 el primer tiempo, 2 la mitad del compás, 1 los demás pulsos y
// 0 entre pulsos. Null sin compás: ahí no hay partes fuertes que valgan.
export function strength(at, meter) {
  if (!meter) return null;
  const bar = barLength(meter), pulse = pulseOf(meter);
  const pos = at - bar * Math.floor((at + EPS) / bar);
  if (same(pos, 0)) return 3;
  if (!multiple(pos, pulse)) return 0;
  const pulses = bar / pulse;
  return pulses % 2 === 0 && same(pos / pulse, pulses / 2) ? 2 : 1;
}

// "compás 2, tiempo 3", o "negra 7" si no hay compás.
export function whereText(at, meter) {
  const n = x => (Math.round(x * 100) / 100).toLocaleString("es");
  if (!meter) return `negra ${n(at + 1)}`;
  const bar = Math.floor((at + EPS) / barLength(meter));
  return `compás ${bar + 1}, tiempo ${n((at - bar * barLength(meter)) / pulseOf(meter) + 1)}`;
}

// ── Líneas en el tiempo ─────────────────────────────────────────────────────

// Cuándo empieza cada nota, en negras desde el principio. `rest` es el silencio que lleva
// delante. A partir de la primera sin duración ya no se sabe: null, en vez de inventarla.
export function timeline(line) {
  let end = 0;
  return line.notes.map((note, index) => {
    const start = end === null ? null : end + (note.rest ?? 0);
    end = start === null || note.duration === null ? null : start + note.duration;
    return { ...note, index, start };
  });
}

// "none" (nada de ritmo), "some" o "all".
export function rhythmOf(line) {
  const known = line.notes.filter(n => n.duration !== null).length;
  return !known ? "none" : known < line.notes.length ? "some" : "all";
}

// La misma línea con una duración supuesta donde no la hay, para poder oírla o dibujarla.
// Esas notas quedan marcadas: es una suposición, y ni se guarda ni se analiza.
export const filled = (line, beats = 1) => ({
  ...line, notes: line.notes.map(n => (n.duration === null ? { ...n, duration: beats, assumed: true } : n)),
});

// Dónde cae cada fragmento y cuánto dura su acorde: hasta que llega el siguiente, así que un
// silencio de la melodía lo llena el acorde que ya sonaba. `line` tiene que tener ritmo.
export function spansOf(fragments, line) {
  const notes = timeline(line), last = notes.at(-1);
  const at = fragments.map(f => notes[f.start].start + f.offset);
  return at.map((start, k) => ({ start, duration: (at[k + 1] ?? last.start + last.duration) - start }));
}
