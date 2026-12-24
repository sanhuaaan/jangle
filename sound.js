// Hacer sonar una partitura (score.js) con Web Audio, que ya viene en el navegador: ni
// dependencias ni muestras que descargar. No imita una guitarra; distingue las voces, que
// es lo que hace falta para oír qué hace cada una.
//
// Los eventos van en negras y el reloj es el del audio. Un temporizador programa cada poco
// las notas que están a punto de sonar: así pausar o cambiar el tempo es dejar de programar
// y volver a empezar desde donde se iba, y una nota larga se retoma con lo que le quede.

const freq = midi => 440 * 2 ** ((midi - 69) / 12);

// Un timbre por grupo: parciales [múltiplo, volumen], y a qué volumen se queda la nota.
const TIMBRES = {
  melody: { wave: "triangle", partials: [[1, 0.5], [2, 0.12]], hold: 0.7, gain: 0.5 },
  bass: { wave: "sine", partials: [[1, 0.8], [2, 0.25], [3, 0.08]], hold: 0.6, gain: 0.6 },
  inner: { wave: "triangle", partials: [[1, 0.6], [2, 0.2], [3, 0.1]], hold: 0.35, gain: 0.38 },
  outer: { wave: "triangle", partials: [[1, 0.6], [2, 0.2], [3, 0.1]], hold: 0.35, gain: 0.34 },
};
const ATTACK = 0.008, DECAY = 0.5, RELEASE = 0.07;

// Una nota, de `when` a `when + seconds`. Devuelve con qué cortarla antes.
export function strike(ctx, out, { group, midi }, when, seconds) {
  const { wave, partials, hold, gain } = TIMBRES[group];
  const env = ctx.createGain(), end = when + Math.max(0.05, seconds);
  env.gain.setValueAtTime(0.0001, when);
  env.gain.linearRampToValueAtTime(gain, when + ATTACK);
  env.gain.setTargetAtTime(gain * hold, when + ATTACK, DECAY);
  env.gain.setTargetAtTime(0.0001, end - RELEASE / 2, RELEASE / 4);
  env.connect(out);
  const oscs = partials.map(([times, level]) => {
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = times === 1 ? wave : "sine";
    osc.frequency.value = freq(midi) * times;
    amp.gain.value = level;
    osc.connect(amp).connect(env);
    osc.start(when);
    osc.stop(end + RELEASE);
    return osc;
  });
  return { end, stop: () => { env.gain.cancelScheduledValues(ctx.currentTime); env.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.015); oscs.forEach(o => o.stop(ctx.currentTime + 0.1)); } };
}

// Lo que hay que poner a sonar entre dos momentos. Al arrancar (`fresh`) también lo que ya
// venía sonando, recortado.
export const due = (events, from, to, fresh = false) => events
  .filter(e => (e.start >= from - 1e-9 && e.start < to - 1e-9) || (fresh && e.start < from && e.start + e.duration > from + 1e-6))
  .map(e => (e.start < from ? { ...e, start: from, duration: e.start + e.duration - from } : e));

// El reproductor. `tempo` va en negras por minuto. `onChange(state)` avisa de "playing",
// "paused" y "stopped"; la posición se pregunta (`position()`), que para pintar basta.
export function createPlayer({ newContext = () => new AudioContext(), onChange = () => {}, every = 30 } = {}) {
  let ctx = null, buses = null, timer = null;
  let score = { events: [], length: 0 }, tempo = 90, state = "stopped";
  let at = 0; // dónde está parado, en negras
  let zero = 0; // en qué segundo del audio cae la negra 0
  let done = 0; // hasta dónde se ha programado
  let live = [];
  const muted = new Set();
  let solo = null;
  let jump = null; // a dónde saltar, al seguir
  let loaded = ""; // para no volver a atacar lo que suena si la partitura es la misma
  let waiting = false; // el navegador está despertando el audio

  const setup = () => {
    if (ctx) return;
    ctx = newContext();
    const master = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
    master.gain.value = 0.55;
    master.connect(limiter).connect(ctx.destination);
    buses = Object.fromEntries(Object.keys(TIMBRES).map(g => {
      const bus = ctx.createGain();
      bus.gain.value = muted.has(g) ? 0 : 1;
      bus.connect(master);
      return [g, bus];
    }));
  };
  const seconds = beats => (beats * 60) / tempo;
  const now = () => (ctx.currentTime - zero) / seconds(1);
  const position = () => (state === "playing" ? Math.min(score.length, Math.max(at, now())) : at);
  const set = next => { state = next; onChange(state); };

  const fill = fresh => {
    // En una pestaña tapada los temporizadores van a uno por segundo.
    const ahead = globalThis.document?.hidden ? 1.6 : 0.15;
    const to = now() + ahead / seconds(1);
    live = live.filter(x => x.end > ctx.currentTime);
    if (to > done) {
      const events = solo === null ? score.events : score.events.filter(e => e.who === solo);
      for (const e of due(events, done, to, fresh)) live.push(strike(ctx, buses[e.group], e, Math.max(ctx.currentTime, zero + seconds(e.start)), seconds(e.duration)));
      done = to;
    }
    if (now() >= score.length) halt("stopped", 0);
  };
  const halt = (next, where) => {
    clearInterval(timer);
    timer = null;
    live.forEach(x => x.stop());
    live = [];
    at = where;
    if (next === "stopped") solo = null;
    if (state !== next) set(next);
  };
  const start = () => {
    zero = ctx.currentTime + 0.06 - seconds(at);
    done = at;
    fill(true);
    timer = setInterval(fill, every, false);
  };
  // Seguir por donde se iba después de cambiar algo que ya estaba programado.
  const again = change => {
    if (state !== "playing") { change(); return; }
    const where = position();
    clearInterval(timer);
    live.forEach(x => x.stop());
    live = [];
    change();
    at = Math.min(jump ?? where, score.length);
    start();
  };

  return {
    get state() { return state; },
    get tempo() { return tempo; },
    position,
    // Los navegadores no dejan sonar nada hasta que alguien pulsa: el contexto nace aquí.
    async play() {
      if (state === "playing" || waiting || !score.events.length) return;
      setup();
      if (ctx.state === "suspended") {
        waiting = true;
        await ctx.resume();
        if (!waiting) return; // entretanto han pulsado parar
        waiting = false;
      }
      if (at >= score.length) at = 0;
      set("playing");
      start();
    },
    pause() { if (state === "playing") halt("paused", position()); },
    stop() { waiting = false; halt("stopped", 0); },
    seek(beats) { jump = Math.min(Math.max(0, beats), score.length); again(() => {}); at = state === "playing" ? at : jump; jump = null; },
    // Otra partitura. Si suena, sigue por el mismo sitio con las notas nuevas.
    load(next) {
      const id = JSON.stringify([next.length, next.events]);
      if (id === loaded) return;
      loaded = id;
      again(() => { score = next; at = Math.min(at, next.length); });
    },
    setTempo(next) { if (next !== tempo) again(() => { tempo = next; }); },
    mute(group, off) {
      if (off) muted.add(group); else muted.delete(group);
      buses?.[group].gain.setTargetAtTime(off ? 0 : 1, ctx.currentTime, 0.01);
    },
    // Una sola voz (`who`), o null para todas.
    only(who) { again(() => { solo = who; }); },
    get solo() { return solo; },
  };
}
