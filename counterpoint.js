import { noteName } from "./notes.js";
import { pitchName } from "./melody.js";
import { degreeName } from "./identify.js";
import { voicingOf } from "./generate.js";
import { SOURCES, optionsAt, describe, measure, hear, originOf, relationOf, lendersOf, keyName } from "./harmonize.js";
import { WEIGHTS, defaultWeights, readWeights, makePlan, conduct, linesOf, cellRoles, underOf, against, motion, report, voiceName } from "./voices.js";

// Contrapunto: buscar a la vez los acordes y las líneas, y contar lo que ha salido.
//
// Aquí no hay motor nuevo. Armonizar elige acordes sin mirar las voces, y conducir mueve
// las voces de unos acordes ya puestos; `conduct` sabe hacer las dos cosas a la vez si en
// cada paso se le dan varias estructuras. Lo de este archivo es qué pedirle (perfiles),
// cómo no repetirse (`explore`) y qué decir del resultado (`storyOf`).
//
// Las frases salen de las notas, no de lo que se pidió: si la voz que debía bajar por
// semitonos no bajó, no lo dice nadie.

// ── Perfiles ────────────────────────────────────────────────────────────────

// Un perfil son tres mandos de Armonizar (`opt`), los pesos que se apartan de lo normal,
// de dónde pueden venir los acordes y unas cuantas ideas. Una idea dice qué hace cada voz:
// `plans(n, ctx)` da un plan por voz, de arriba abajo.
const line = (n, base, some) => Array.from({ length: n }, (_, v) => some[v] ?? makePlan(base));
const plan = makePlan;
// Las voces de dentro. Con tres voces solo hay una: las ideas que piden dos llevan `min`.
const inner = n => [1, n > 3 ? 2 : 1];

// Un pedal que resuene: la cuerda al aire más grave que sea el centro o su quinta. Si la
// afinación no tiene, la nota con la que se empiece.
const openPedal = ({ tuning, key }) =>
  [key.tonic, (key.tonic + 7) % 12].flatMap(c => tuning.slice(0, 3).filter(m => m % 12 === c))[0] ?? null;

export const PROFILES = [
  {
    id: "soft", name: "Contrapunto suave",
    why: "Las voces van por grados, guardan lo que comparten y las tensiones acaban cayendo.",
    opt: { freedom: 0.1, tension: 0.3, ring: 0.45 },
    weights: { move: 0.6, common: 0.7, leap: 1, cross: 0.8, chord: 0.8, line: 0.6, apart: 0.3, resolve: 0.9, harmony: 0.7 },
    sources: ["secondary"],
    ideas: [
      { name: "Una voz de dentro camina por grados", plans: n => line(n, "common", { 1: plan("step") }) },
      { name: "Una voz de dentro llega tarde", plans: n => line(n, "minimal", { [inner(n)[0]]: plan("suspend") }) },
      { name: "Las dos de dentro, juntas", min: 4, plans: n => line(n, "common", { [inner(n)[0]]: plan("step"), [inner(n)[1]]: plan("parallel", { ref: inner(n)[0] }) }) },
      { name: "Camina el bajo", plans: n => line(n, "common", { [n - 1]: plan("step") }) },
    ],
  },
  {
    id: "chromatic", name: "Cromático",
    why: "Líneas de dentro por semitonos, con acordes que hacen de puente y tensiones que duran un cambio.",
    opt: { freedom: 0.6, tension: 0.5, ring: 0.45 },
    weights: { move: 0.3, common: 0.3, chord: 0.2, line: 0.8, apart: 0.4, resolve: 0.7, harmony: 0.8 },
    sources: ["borrowed", "secondary", "tritone", "passing", "chromatic"],
    ideas: [
      { name: "Una voz de dentro baja por semitonos", plans: n => line(n, "common", { 1: plan("chromatic", { dir: -1 }) }) },
      { name: "El bajo baja por semitonos", plans: n => line(n, "common", { [n - 1]: plan("chromatic", { dir: -1 }) }) },
      { name: "Una sube y otra baja, por semitonos", min: 4, plans: n => line(n, "minimal", { [inner(n)[0]]: plan("chromatic", { dir: 1 }), [inner(n)[1]]: plan("chromatic", { dir: -1 }) }) },
      { name: "Una voz de dentro sube por semitonos", plans: n => line(n, "common", { [inner(n)[1]]: plan("chromatic", { dir: 1 }) }) },
    ],
  },
  {
    id: "contrary", name: "Movimiento contrario",
    why: "Las voces se responden: cuando la melodía va hacia un lado, dentro se va hacia el otro.",
    opt: { freedom: 0.3, tension: 0.4, ring: 0.45 },
    weights: { move: 0.2, common: 0.2, line: 0.6, apart: 1, resolve: 0.5, harmony: 0.5 },
    sources: ["borrowed", "secondary"],
    ideas: [
      { name: "Por dentro, contra la melodía", plans: n => line(n, "minimal", { [inner(n)[0]]: plan("contrary"), [inner(n)[1]]: plan("contrary") }) },
      { name: "La de arriba contra el bajo", plans: n => line(n, "common", { 0: plan("contrary", { ref: n - 1 }), [n - 1]: plan("step") }) },
      { name: "Se acercan y se separan", plans: n => line(n, "common", { 0: plan("wedge", { ref: n - 1 }), [n - 1]: plan("wedge", { ref: 0 }) }) },
      { name: "Una contra la melodía y otra contra ella", min: 4, plans: n => line(n, "minimal", { [inner(n)[0]]: plan("contrary"), [inner(n)[1]]: plan("contrary", { ref: inner(n)[0] }) }) },
    ],
  },
  {
    id: "pedal", name: "Pedales y resonancia",
    why: "Algo se queda sonando y la armonía cambia a su alrededor. Cuerdas al aire y acordes a medias.",
    opt: { freedom: 0.3, tension: 0.4, ring: 1 },
    weights: { move: 0.4, common: 0.8, chord: 0.2, line: 0.4, apart: 0.5, resolve: 0.2, harmony: 0.3 },
    sources: ["borrowed", "ambiguous"],
    ideas: [
      { name: "Pedal en el bajo", plans: (n, ctx) => line(n, "minimal", { [n - 1]: plan("pedal", { note: openPedal(ctx) }), 1: plan("step") }) },
      { name: "Pedal arriba", plans: n => line(n, "minimal", { 0: plan("pedal"), [n - 1]: plan("step") }) },
      { name: "Pedal en medio, y otra que dibuja", plans: n => line(n, "common", { [inner(n)[1]]: plan("pedal"), 0: plan("step") }) },
      { name: "Una voz adelanta lo que viene", plans: n => line(n, "common", { [inner(n)[0]]: plan("anticipate") }) },
    ],
  },
  {
    id: "free", name: "Armonía libre",
    why: "El tono deja de mandar: prestados, cuartas, acordes sin tercera y líneas que no piden permiso.",
    opt: { freedom: 1, tension: 0.6, ring: 0.7 },
    weights: { move: 0.2, common: 0.2, chord: 0.1, hand: 0.3, line: 0.7, apart: 0.6, resolve: 0.1, harmony: 0.2 },
    sources: Object.keys(SOURCES),
    ideas: [
      { name: "Las de fuera se separan", plans: n => line(n, "step", { 0: plan("diverge", { ref: n - 1 }), [n - 1]: plan("diverge", { ref: 0 }) }) },
      { name: "En bloque: todas en paralelo", weights: { apart: 0 }, plans: n => line(n, "parallel", Object.fromEntries(Array.from({ length: n }, (_, v) => [v, v ? plan("parallel", { ref: 0 }) : plan("step")]))) },
      { name: "Cada una por su lado, por grados", plans: n => line(n, "step", {}) },
      { name: "Una cae por semitonos y las demás, a su aire", plans: n => line(n, "free", { [inner(n)[1]]: plan("chromatic", { dir: -1 }) }) },
    ],
  },
];

// Con qué comparar: lo que saldría sin pedir nada raro.
const PLAIN = {
  id: "plain", name: "Convencional, para comparar",
  why: "Del tono, y cada voz a lo que tiene más cerca.",
  opt: { freedom: 0, tension: 0.15, ring: 0.2 },
  weights: { harmony: 0.8, chord: 1 },
  sources: [],
  ideas: [{ name: "Cada voz a lo más cercano", plans: n => line(n, "minimal", {}) }],
};

export const weightsOf = profile => ({ ...defaultWeights(), ...profile.weights });

// Lo elegido en Explorar, tal como se guarda: { profile, weights, sources }. `profile` es
// null para ver uno de cada; los pesos y procedencias, los del perfil salvo lo retocado.
export function readExplore(saved) {
  const profile = PROFILES.find(x => x.id === saved?.profile) ?? null;
  if (!profile) return { profile: null, weights: null, sources: null };
  return {
    profile: profile.id,
    weights: readWeights(saved.weights, weightsOf(profile)),
    sources: Array.isArray(saved.sources) ? Object.keys(SOURCES).filter(s => saved.sources.includes(s)) : [...profile.sources],
  };
}

// ── Explorar ────────────────────────────────────────────────────────────────

// Cuánto se distinguen dos soluciones, de 0 (la misma) a 1: mitad las notas de cada
// acorde, sin mirar la octava, y mitad las alturas de cada voz.
export function distance(a, b, tuning) {
  const x = linesOf(a, tuning).lines, y = linesOf(b, tuning).lines;
  let sum = 0;
  a.forEach((step, k) => {
    const p = voicingOf(null, step.frets, tuning).pcs, q = voicingOf(null, b[k].frets, tuning).pcs;
    const common = [...p].filter(c => q.has(c)).length;
    const moved = x.filter((l, v) => l[k]?.midi !== y[v]?.[k]?.midi).length;
    sum += (1 - common / (p.size + q.size - common) + moved / x.length) / 2;
  });
  return sum / a.length;
}
const DIFFERENT = 0.3; // por debajo son la misma idea con otra digitación

// Soluciones completas, de una en una (es un generador, para que la pantalla respire).
// Con un perfil, varias ideas suyas; sin él, la convencional y una de cada. A cada
// búsqueda se le dan las anteriores para que no las repita, y la que aun así se parezca
// demasiado a otra se tira: por eso pueden salir menos de las que hay.
export function* explore({ fragments, key, opt, tuning, bass = null, steps = null, profile = null, weights = null, sources = null }) {
  const own = PROFILES.find(x => x.id === profile);
  const ideas = x => x.ideas.filter(i => !(i.min > opt.density));
  const tasks = own ? ideas(own).map(idea => ({ profile: own, idea })) : [PLAIN, ...PROFILES].map(x => ({ profile: x, idea: ideas(x)[0], spare: ideas(x).slice(1) }));
  const found = [];
  const attempt = ({ profile: p, idea }) => {
    const mine = { ...opt, ...p.opt }, from = (own && sources) || p.sources;
    const w = { ...(own && weights ? weights : weightsOf(p)), ...idea.weights };
    const plans = idea.plans(opt.density, { tuning, key });
    const out = conduct({
      // Lo fijado a mano manda también aquí.
      steps: fragments.map((f, k) => ({ options: optionsAt(f, key, mine, from), frets: steps?.[k]?.frets, seats: steps?.[k]?.seats, locked: steps?.[k]?.locked })),
      fragments, plans, weights: w, opt: mine, tuning, bass, key, sources: from, avoid: found.map(x => x.steps),
    });
    if (!out || found.some(x => distance(x.steps, out.steps, tuning) < DIFFERENT)) return null;
    return { profile: p, idea, plans, weights: w, steps: out.steps };
  };
  for (const task of tasks) {
    let out = attempt(task);
    for (const idea of task.spare ?? []) { if (out) break; out = attempt({ ...task, idea }); }
    if (out) found.push(out);
    yield out;
  }
}

// ── Contarlo ────────────────────────────────────────────────────────────────

const interval = semitones => (semitones % 12 ? degreeName("C", noteName(semitones)) : semitones ? "octava" : "unísono");
const list = items => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`);

// Tramos seguidos de cambios que cumplen algo: [{ from, to }] en acordes, los dos incluidos.
function runs(length, test) {
  const out = [];
  for (let k = 1; k < length; k++) {
    if (!test(k)) continue;
    if (out.at(-1)?.to === k - 1 && !test.breaks?.(k)) out.at(-1).to = k;
    else out.push({ from: k - 1, to: k });
  }
  return out;
}
const longest = list => list.reduce((a, b) => (!a || b.to - b.from > a.to - a.from ? b : a), null);

// Qué pasa en una secuencia, en frases sacadas de sus notas. Cada una lleva `kind`, y
// `from`/`to` (acordes) y `voices` para poder comprobarla. Salen todas, de más a menos
// llamativa; `highlights` se queda con unas pocas.
export function storyOf(steps, { fragments, key, tuning }) {
  const { lines, n } = linesOf(steps, tuning);
  const roles = cellRoles(lines, steps, tuning);
  const melody = fragments.map(f => f.main.midi);
  const names = steps.map((s, k) => describe(s.symbol, s.frets, fragments[k], tuning).symbol);
  const the = v => `la ${voiceName(v, n)}`.replace("la bajo", "el bajo");
  const The = v => the(v).replace(/^./, c => c.toUpperCase());
  const last = steps.length - 1;
  const out = [];
  // En una melodía larga, durar mucho no debe tapar todo lo demás.
  const say = (kind, weight, from, to, voices, text) => out.push({ kind, weight: Math.min(weight, 12), from, to, voices, text });
  const most = count => (count === steps.length ? `los ${count}` : `${count} de los ${steps.length}`);
  const few = count => Math.min(5, count);
  const span = r => (r.from === 0 && r.to === last ? "de principio a fin" : `del ${r.from + 1}º acorde al ${r.to + 1}º`);
  const notes = (v, r) => lines[v].slice(r.from, r.to + 1).map(c => pitchName(c.midi)).join(" ");
  const delta = (v, k) => (lines[v][k] && !lines[v][k].gap && lines[v][k - 1] ? lines[v][k].delta : null);

  // Cada voz por separado.
  const whole = lines.map((_, v) => v).filter(v => last > 0 && lines[v].every((c, k) => !k || delta(v, k) === 0));
  if (whole.length) say("pedal", 9, 0, last, whole, `${list(whole.map((v, i) => `${i ? the(v) : The(v)} (${pitchName(lines[v][0].midi)})`))} no ${whole.length > 1 ? "se mueven" : "se mueve"} en toda la secuencia.`);
  lines.forEach((_, v) => {
    if (!whole.includes(v)) {
      const r = longest(runs(steps.length, k => delta(v, k) === 0));
      if (r && r.to - r.from > 1) say("pedal", 3 + r.to - r.from, r.from, r.to, [v], `${The(v)} aguanta ${pitchName(lines[v][r.from].midi)} ${span(r)}.`);
    }
    for (const dir of [1, -1]) {
      const verb = dir > 0 ? "sube" : "baja";
      const semis = longest(runs(steps.length, k => delta(v, k) === dir));
      if (semis && semis.to - semis.from > 1) say("chromatic", 7 + semis.to - semis.from, semis.from, semis.to, [v], `${The(v)} ${verb} por semitonos: ${notes(v, semis)}.`);
      const scale = longest(runs(steps.length, k => { const d = delta(v, k) * dir; return d === 1 || d === 2; }));
      if (scale && scale.to - scale.from > 2 && !(semis && semis.to - semis.from >= scale.to - scale.from)) {
        say("scale", 5 + scale.to - scale.from, scale.from, scale.to, [v], `${The(v)} ${verb} por grados: ${notes(v, scale)}.`);
      }
    }
    const moves = steps.map((_, k) => k).filter(k => k && delta(v, k));
    const contrary = moves.filter(k => motion(delta(v, k), melody[k] - melody[k - 1]) === "contrary");
    if (contrary.length > 1 && 2 * contrary.length > moves.length) {
      say("contrary", 4 + few(contrary.length), contrary[0] - 1, contrary.at(-1), [v],
        contrary.length === moves.length ? `${The(v)} se mueve ${moves.length} veces, y todas al contrario que la melodía.`
          : `${The(v)} va al contrario que la melodía en ${contrary.length} de sus ${moves.length} movimientos.`);
    }
    // Las notas que no son de su acorde.
    roles[v].forEach((role, k) => {
      const c = lines[v][k], next = lines[v][k + 1], chord = role && underOf(steps[k], tuning).symbol;
      if (role === "suspension") {
        say("suspension", 8, k - 1, k + 1, [v], `${The(v)} retarda: ${pitchName(c.midi)} viene del acorde anterior, no es de ${chord} y ${next.delta < 0 ? "baja" : "sube"} a ${pitchName(next.midi)} en el siguiente cambio.`);
      } else if (role === "anticipation") {
        say("anticipation", 8, k, k + 1, [v], `${The(v)} se adelanta: ${pitchName(c.midi)} no es de ${chord}, es de ${underOf(steps[k + 1], tuning).symbol}, que llega después.`);
      }
    });
    against(lines[v], melody).forEach((r, k) => {
      if (r?.kind === "rub" && r.resolves) say("resolution", 5, k, k + 1, [v], `${pitchName(lines[v][k].midi)}, en ${the(v)}, roza con la melodía (${pitchName(melody[k])}) y se resuelve en el cambio siguiente.`);
    });
  });

  // Las voces de dos en dos.
  lines.forEach((a, u) => lines.slice(u + 1).forEach((b, i) => {
    const v = u + 1 + i, gap = k => (a[k] && b[k] ? Math.abs(a[k].midi - b[k].midi) : null);
    const both = k => delta(u, k) !== null && delta(v, k) !== null;
    const par = longest(runs(steps.length, k => both(k) && delta(u, k) !== 0 && delta(u, k) === delta(v, k)));
    if (par && par.to - par.from > 1) say("parallel", 5 + par.to - par.from, par.from, par.to, [u, v], `${The(u)} y ${the(v)} van en paralelo, a distancia de ${interval(gap(par.from))}, ${span(par)}.`);
    // Juntas sin ser calcadas: las terceras de una escala, unas mayores y otras menores.
    const near = longest(runs(steps.length, k => both(k) && delta(u, k) && Math.sign(delta(u, k)) === Math.sign(delta(v, k)) && Math.abs(delta(u, k) - delta(v, k)) <= 1));
    if (near && near.to - near.from > 1 && !(par && par.to - par.from >= near.to - near.from)) {
      const gaps = steps.slice(near.from, near.to + 1).map((_, i) => gap(near.from + i));
      say("together", 4 + near.to - near.from, near.from, near.to, [u, v], `${The(u)} y ${the(v)} van juntas, a entre ${Math.min(...gaps)} y ${Math.max(...gaps)} semitonos, ${span(near)}.`);
    }
    const facing = longest(runs(steps.length, k => both(k) && motion(delta(u, k), delta(v, k)) === "contrary"));
    if (facing && facing.to - facing.from > 1) say("facing", 6 + facing.to - facing.from, facing.from, facing.to, [u, v], `${The(u)} y ${the(v)} se mueven en direcciones opuestas ${span(facing)}.`);
    for (const dir of [-1, 1]) {
      const r = longest(runs(steps.length, k => both(k) && Math.sign(gap(k) - gap(k - 1)) === dir));
      if (r && r.to - r.from > 1 && Math.abs(gap(r.to) - gap(r.from)) > 3) {
        say(dir < 0 ? "converge" : "diverge", 4 + r.to - r.from, r.from, r.to, [u, v], `${The(u)} y ${the(v)} se ${dir < 0 ? "acercan" : "separan"}: de ${gap(r.from)} a ${gap(r.to)} semitonos, ${span(r)}.`);
      }
    }
  }));

  // Los acordes. Solo se dice de uno que es tal cosa si suena lo que lo hace serlo.
  const heard = steps.map((s, k) => new Set([...voicingOf(null, s.frets, tuning).pcs, melody[k] % 12]));
  const chords = steps.map(s => underOf(s, tuning));
  const sounds = (k, ...degrees) => degrees.every(d => heard[k].has((chords[k].root + d) % 12));
  chords.forEach((s, k) => {
    if (!s || s.root < 0) return;
    const next = chords[k + 1];
    const relation = next && next.root >= 0 && sounds(k + 1, 0) ? relationOf(s, next) : null;
    const origin = originOf(s, key);
    if (relation === "dominant" && origin !== "diatonic" && sounds(k, 0, 4, 10)) say("secondary", 7, k, k + 1, [], `${s.symbol} es el dominante de ${next.symbol}, que viene detrás.`);
    else if (relation === "tritone" && sounds(k, 0, 4, 10)) say("tritone", 8, k, k + 1, [], `${s.symbol} hace de ${noteName(s.root + 6)}7: tienen el mismo tritono, y cae medio tono hasta ${next.symbol}.`);
    else if (relation === "passing" && sounds(k, 0, 3, 6)) say("passing", 8, k, k + 1, [], `${s.symbol} es de paso: su fundamental queda a un semitono de la de ${next.symbol}.`);
    else if (origin !== "diatonic") {
      const out = [...voicingOf(null, steps[k].frets, tuning).pcs].filter(c => s.chromas.includes(c) && originOf({ root: c, chromas: [c] }, key) !== "diatonic");
      if (!out.length) return;
      // Prestado si todo lo que suena de él cabe en otro modo del mismo centro. Los dos más cercanos.
      const from = lendersOf([...voicingOf(null, steps[k].frets, tuning).pcs].filter(c => s.chromas.includes(c)), key).slice(0, 2);
      say(from.length ? "borrowed" : "chromaticChord", 6, k, k, [], `${s.symbol} trae ${list(out.map(noteName))}, ${from.length ? `como en ${from.map(mode => keyName({ ...key, mode })).join(" o ")}` : `fuera de ${keyName(key)} y de sus modos paralelos`}.`);
    }
  });
  const real = steps.map(s => measure(voicingOf(null, s.frets, tuning)));
  const quartal = real.filter(v => v.fourths > 1).length;
  if (quartal > 1) say("quartal", 3 + few(quartal), 0, last, [], `${most(quartal).replace(/^l/, "L")} acordes están apilados por cuartas.`);
  const bare = chords.filter((s, k) => s && s.root >= 0 && !sounds(k, 3) && !sounds(k, 4)).length;
  if (bare > 1) say("bare", 2 + few(bare), 0, last, [], `En ${most(bare)} acordes no suena la tercera, ni en la guitarra ni en la melodía.`);
  // Un pedal que de verdad tiene armonía cambiando encima.
  for (const v of whole) {
    const away = roles[v].filter(Boolean).length;
    if (away) say("against", 7, 0, last, [v], `${pitchName(lines[v][0].midi)} se mantiene aunque en ${away === 1 ? "un acorde" : `${away} acordes`} no es del acorde.`);
  }
  return out.map(x => ({ ...x, names: names.slice(x.from, x.to + 1) })).sort((a, b) => b.weight - a.weight);
}

// Lo más llamativo, una frase de cada clase antes de repetir ninguna.
export function highlights(story, count = 5) {
  const seen = new Map();
  return story
    .map(x => { const nth = seen.get(x.kind) ?? 0; seen.set(x.kind, nth + 1); return { x, nth }; })
    .sort((a, b) => a.nth - b.nth || b.x.weight - a.x.weight)
    .slice(0, count).map(({ x }) => x);
}

// Para comparar de un vistazo: unas columnas de lo que se oye y otras de lo que hace la
// mano, sin sumarlas. `out` son los acordes que se salen del tono.
export function compareRow(steps, { fragments, key, tuning }) {
  const { music, hand } = report(steps, tuning, fragments.map(f => f.main.midi));
  const out = steps.filter(s => { const c = underOf(s, tuning); return c && c.root >= 0 && originOf(c, key) !== "diatonic"; }).length;
  return { moved: music.moved, chromatic: music.chromatic, contrary: music.contrary, held: music.held, rubs: music.rubs, foreign: music.foreign, out, shift: hand.shift, still: hand.still, open: hand.open };
}
export const COLUMNS = {
  music: { moved: "semitonos movidos", chromatic: "pasos de semitono", contrary: "contrarios a la melodía", held: "notas que se quedan", rubs: "roces", foreign: "notas ajenas al acorde", out: "acordes fuera del tono" },
  hand: { shift: "trastes de recorrido", still: "cuerdas sin tocar", open: "cuerdas al aire" },
};
