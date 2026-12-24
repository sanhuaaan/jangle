import { linkCost, nodeCostFor } from "./reharm.js";

// El criterio «Línea melódica» de Cejilla: que una voz de los acordes diga algo
// por sí sola. Las digitaciones, los adornos y lo que cuesta mover la mano son
// los de siempre (las mismas capas, linkCost y nodeCostFor); lo que cambia es
// cómo se recorren. bestChain juzga cada acorde solo contra el anterior, y con
// eso basta para «que baje» o «que no se mueva», pero una frase se juzga por lo
// que lleva dicho: si un salto se recoge, si se repite una figura, si reposa.
// Por eso aquí cada camino lleva su línea a cuestas y se guardan varios.
//
// Los números son gustos, no reglas: nada está prohibido, solo sale más caro.

// Fuera de PRESETS a propósito: es otra búsqueda, no otro vector de pesos para
// bestChain o reharmonize. Los pesos de aquí son la parte de guitarra.
export const MELODIC = {
  id: "melodic",
  name: "Línea melódica",
  why: "Una de las voces dibuja una frase: pasos y saltos, idas y vueltas, y un sitio donde descansar. No busca moverse poco, sino que esa voz se pueda cantar.",
  w: { hand: 0.4, still: 0.3, open: 0.3 },
};

export const VOICES = [
  { id: "top", name: "Voz superior", why: "La frase va en la nota más aguda de cada acorde." },
  { id: "inner", name: "Voz interior", why: "La frase va por dentro, siempre en la misma voz contando desde arriba, y se prefiere que la de arriba se quede quieta o vaya al revés." },
];

const KEEP = 4;      // caminos que se guardan por digitación y voz
const REPEATED = 2.5; // lo que cuesta volver a una nota de una línea ya enseñada
const MOST = 1.8;    // lo más que pueden descontar juntas phraseCost y againstCost
const SPARE = 1.5;   // cuánto más por acorde puede costar una alternativa

// ── Lo que se valora de la línea ────────────────────────────────────────────

// Por semitonos. Hasta la tercera va gratis; la cuarta y la quinta se cantan
// bien; el tritono y las séptimas cuestan más, pero salen si compensan.
const LEAP = [0.4, 0, 0, 0, 0, 0.8, 2.5, 1, 2, 2, 4.5, 5, 2.5];
const sizeCost = d => LEAP[Math.abs(d)] ?? 7;

// Qué es la nota en su acorde: la tercera, la séptima y los colores dicen más
// que la fundamental, que ya la dice el bajo.
const ROLE = [0.4, 0, -0.4, -0.5, -0.5, -0.2, 0, 0.1, 0, -0.4, -0.5, -0.5];

// Lo que añade la nota nueva a la frase que la precede (`line`, sin ella).
function phraseCost(line, note) {
  const d = note - line.at(-1);
  let cost = sizeCost(d);
  if (line.length < 2) return cost;
  const p = line.at(-1) - line.at(-2);
  if (d === 0 && p === 0) cost += 2;                                    // ya son tres iguales
  if (Math.abs(p) >= 5 && Math.sign(d) === -Math.sign(p)) cost -= 0.8;  // el salto se recoge
  if (Math.abs(p) >= 5 && Math.abs(d) >= 3 && Math.sign(d) === Math.sign(p)) cost += 1.5; // salta sobre salto
  if (d && d === p) cost += 0.8;                                        // el mismo paso calcado
  if (line.length < 3) return cost;
  const q = line.at(-2) - line.at(-3);
  if (d && Math.sign(d) === Math.sign(p) && Math.sign(p) === Math.sign(q)) cost += 1.5; // escala
  if (d && note === line.at(-2) && line.at(-1) === line.at(-3)) cost += 2;              // vaivén: A B A B
  return cost;
}

// Cómo se mueve respecto a la voz que más la tapa: la de debajo si la línea va
// arriba, la de arriba si va por dentro. Por dentro pesa más, porque es lo que
// hace que se oiga aparte.
function againstCost(d, other, inner) {
  const k = inner ? 1 : 0.5;
  if (!d) return other ? -0.3 * k : 0;
  if (!other) return -k;
  if (Math.sign(other) !== Math.sign(d)) return -k;
  return other === d ? 0.8 * k : 0;
}

// La frase entera, cuando ya se sabe cómo acaba.
function shapeCost(line, role) {
  const moves = line.slice(1).map((n, i) => n - line[i]);
  if (!moves.length) return 0;
  let cost = 0;
  const high = Math.max(...line), range = high - Math.min(...line);
  if (range < 3) cost += 3;
  if (range > 14) cost += 2;
  const ways = moves.filter(Boolean).map(Math.sign);
  if (moves.length > 2 && new Set(ways).size < 2) cost += 3;        // solo sube o solo baja
  if (new Set(moves.map(Math.abs)).size > 1) cost -= 0.8;           // hay más de un intervalo
  if (line.filter(n => n === high).length === 1) cost -= 0.8;       // una sola cima
  // El reposo: llegar cerca y a una nota del acorde de siempre.
  const last = Math.abs(moves.at(-1));
  if ([0, 3, 4, 7].includes(role)) cost -= last && last <= 2 ? 2 : 1;
  if (last > 4) cost += 1;
  return cost;
}

// ── La búsqueda ─────────────────────────────────────────────────────────────

// Las notas de una digitación que pueden llevar la línea: la de arriba, o las
// de dentro. Una nota doblada al unísono con otra no se distingue: no vale.
function seatsOf(node, inner) {
  const notes = node.sounds;
  if (!inner) return [0];
  const seats = [];
  for (let k = 1; k < notes.length - 1; k++) {
    if (notes[k].midi < notes[k - 1].midi && notes[k].midi > notes[k + 1].midi) seats.push(k);
  }
  return seats;
}

const soundsOf = (frets, strings) => frets
  .map((f, string) => ({ string, midi: f < 0 ? -1 : strings[string] + f }))
  .filter(s => s.midi >= 0)
  .sort((a, b) => b.midi - a.midi);

// La mejor línea sobre esas capas de digitaciones (las de bestChain, cada nodo
// además con `root`, el croma de su fundamental). `strings` son las cuerdas al
// aire. Las líneas de `avoid` ya se han enseñado: se puede pasar por sus notas,
// pero se cobra. Devuelve { chain, seat, line, strings, cost } o null.
export function melodicChain(layers, strings, voice, avoid = []) {
  const inner = voice === "inner";
  const nodeCost = nodeCostFor(MELODIC);
  let paths = []; // por voz: una línea no cambia de voz a mitad
  layers.forEach((layer, slot) => {
    const next = [];
    for (const node of layer) {
      const links = new Map(); // el coste de mano no depende de la voz: una vez por pareja
      node.sounds ??= soundsOf(node.frets, strings);
      const own = nodeCost(node);
      for (const seat of seatsOf(node, inner)) {
        const { midi } = node.sounds[seat];
        const other = node.sounds[inner ? 0 : 1].midi;
        const role = (midi - node.root + 120) % 12;
        const again = avoid.filter(l => (l[slot] - midi) % 12 === 0).length * REPEATED;
        // Pegada a la de arriba, una voz interior no se oye.
        const here = own + ROLE[role] + again + (inner && other - midi < 3 ? 0.6 : 0);
        if (!slot) {
          (next[seat] ??= []).push({ node, seat, line: [midi], other, role, cost: here, extra: again, from: null });
          continue;
        }
        const best = [];
        for (const p of paths[seat] ?? []) {
          let link = links.get(p.node);
          if (link === undefined) {
            link = linkCost(p.node, node, MELODIC);
            links.set(p.node, link);
          }
          const before = p.cost + here + link;
          if (best.length === KEEP && before - MOST >= best.at(-1).cost) continue; // ni con la mejor frase
          const cost = before + phraseCost(p.line, midi)
            + againstCost(midi - p.line.at(-1), other - p.other, inner);
          if (best.length === KEEP && cost >= best.at(-1).cost) continue;
          // De dos caminos que llegan con las mismas últimas notas basta el mejor.
          const same = best.findIndex(b => b.p.line.at(-1) === p.line.at(-1) && b.p.line.at(-2) === p.line.at(-2));
          if (same >= 0) {
            if (best[same].cost <= cost) continue;
            best.splice(same, 1);
          }
          best.push({ p, cost });
          best.sort((a, b) => a.cost - b.cost);
          if (best.length > KEEP) best.pop();
        }
        for (const { p, cost } of best) {
          (next[seat] ??= []).push({ node, seat, line: [...p.line, midi], other, role, cost, extra: p.extra + again, from: p });
        }
      }
    }
    paths = next;
  });

  let best = null;
  for (const p of paths.flat()) {
    const cost = p.cost + shapeCost(p.line, p.role);
    if (!best || cost < best.total) best = { p, total: cost };
  }
  if (!best) return null;
  const chain = [];
  for (let p = best.p; p; p = p.from) chain.unshift(p.node);
  const { seat, line, extra } = best.p;
  // El coste se da sin el recargo por parecerse a otras, para poder compararlo.
  return { chain, seat, line, strings: chain.map(n => n.sounds[seat].string), cost: best.total - extra };
}

// Dos líneas son la misma idea si comparten casi todas las notas, aunque sea en
// otra octava.
export const alike = (a, b) => a.filter((n, i) => (n - b[i]) % 12 === 0).length > a.length * 0.6;

// Hasta `max` líneas distintas de verdad, de más a menos lograda. Una
// alternativa puede costar algo más, pero no cualquier cosa.
export function melodicChains(layers, strings, voice, max = 3) {
  const out = [];
  while (out.length < max) {
    const found = melodicChain(layers, strings, voice, out.map(o => o.line));
    if (!found || out.some(o => alike(o.line, found.line))) break;
    if (out.length && found.cost > out[0].cost + SPARE * layers.length) break;
    out.push(found);
  }
  return out.sort((a, b) => a.cost - b.cost);
}

// Lo que se puede contar de una línea sin juzgarla. `others` son las notas de la
// voz con la que se compara (la de arriba, si la línea va por dentro).
export function describeLine(line, others) {
  const moves = line.slice(1).map((n, i) => n - line[i]);
  const ways = moves.filter(Boolean).map(Math.sign);
  return {
    held: moves.filter(d => !d).length,
    paces: moves.filter(d => d && Math.abs(d) <= 2).length,
    leaps: moves.filter(d => Math.abs(d) > 2).length,
    widest: Math.max(0, ...moves.map(Math.abs)),
    turns: ways.slice(1).filter((w, i) => w !== ways[i]).length,
    // Cambios en los que la línea se mueve y la otra voz se queda o va al revés.
    apart: moves.filter((d, i) => d && Math.sign(others[i + 1] - others[i]) !== Math.sign(d)).length,
  };
}
