import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { Chord, Note } from "tonal";
import { parseProgression, suggest, detectKey, transposeSymbol, intervalTo, rootOf, RULES, KINDS } from "./rules.js";
import { reharmonizations, pairVoices, PRESETS } from "./reharm.js";
import { capoSuggestions, capoArrangements, melodicArrangements, shapeSymbol, colorCapo } from "./capo.js";
import { parseSearch, parseTab, suggestionSlug, decodeEntities } from "./song.js";
import { findShape, shapeSvg, fretboardSvg, openString, absoluteFrets, playablePositions, positionsOf, STRINGS, TUNINGS, MAX_FRET } from "./guitar.js";
import { NOTES, KEYS, noteName } from "./notes.js";
import { identify, soundingNotes, degreeName, spell } from "./identify.js";
import { generateShapes, tuningArrangements, playable } from "./generate.js";
import {
  KEY, emptyLibrary, readLibrary, writeLibrary, libraryJson, parseLibrary,
  mergeLibrary, saveSection, removeSection, removeSong, songKey,
} from "./library.js";
import {
  KEY as MELODY_KEY, emptyPiece, emptyLine, makeNote, parseNote, parseNotes, placedAt, pitchName, insertNotes, removeNote,
  moveNote, setPitch, setDuration, setChange, shiftNote, setRest, fillDurations, toggleSplit, slideNote, lineText, parsePiece, readPiece, writePiece,
} from "./melody.js";
import {
  APPROACHES, DEFAULTS, ALL, rolesOf, fragmentsOf, keyOf, sonority, candidates, proposeFor, pathFor, describe,
  parseHarmony, readHarmony, writeHarmony,
} from "./harmonize.js";
import {
  BEHAVIORS, STRATEGIES, seatsOf, linesOf, motion, against, report, makePlan, defaultWeights, readLead, bassFor, conduct, strategy,
  setShift, placeVoice, setVoicePitch, swapVoices, toggleLock, fingerings, contourSvg, cellRoles, shiftLine, invertLine, conductVoice,
} from "./voices.js";
import { figureName, parseFigure, meterOf, barLength, pulseOf, strength, whereText, timeline, filled, rhythmOf, spansOf } from "./time.js";
import { scoreOf, happenings, shiftTrouble } from "./score.js";
import {
  gridSvg, overlaySvg, tracksOf, linksOf, silencesOf, pedalsOf, crossingsOf, motionsOf, noteAt, cellAt, momentAt, tensionsAt, tensionText, chordAt, diffOf, intervalName,
} from "./arrange.js";
import { createPlayer, due } from "./sound.js";
import { carryChoices, chordFor, progressionOf, drawableFor, MODES, modeChords, lendersOf, natureOf, natureText, voiceChord } from "./harmonize.js";
import { PROFILES, explore, distance, storyOf, highlights, compareRow, readExplore, weightsOf } from "./counterpoint.js";
import { originOf, relationOf, structureOf, optionsAt, SOURCES } from "./harmonize.js";
import {
  signature, fingerprint, windows, shardFor, search, song, whereSounds, withoutEdition, score,
} from "./archived/catalog.js";

const guitarDb = createRequire(import.meta.url)("@tombatossals/chords-db/lib/guitar.json");

const sameChroma = (a, b) =>
  assert.equal(Note.chroma(Chord.get(a).tonic), Note.chroma(Chord.get(b).tonic), `${a} vs ${b}`);

const find = (text, ruleName, index = 0) => {
  const progression = parseProgression(text);
  const s = suggest(progression).find(x => x.rule === ruleName && x.index === index);
  return { progression, s };
};

test("parsea y rechaza acordes inválidos", () => {
  assert.equal(parseProgression("C | Am, F G7").length, 4);
  assert.throws(() => parseProgression("C Zx9"));
});

test("tritono: G7 → Db7", () => {
  const { s } = find("G7", "Sustitución de tritono");
  sameChroma(s.replacement[0], "Db7");
  assert.match(s.replacement[0], /7$/);
});

test("relativo: C → Am y Am → C", () => {
  assert.equal(find("C", "Relativo").s.replacement[0], "Am");
  assert.equal(find("Am", "Relativo").s.replacement[0], "C");
});

test("ii-V: G7 → Dm7 G7", () => {
  assert.deepEqual(find("G7", "Inserción ii-V").s.replacement, ["Dm7", "G7"]);
});

test("dominante secundario: → Dm inserta A7", () => {
  assert.deepEqual(find("C Dm", "Dominante secundario", 1).s.replacement, ["A7", "Dm"]);
});

test("disminuido de paso: C → Dm inserta C#dim7", () => {
  const { s } = find("C Dm", "Disminuido de paso");
  sameChroma(s.replacement[1], "C#dim7");
  assert.match(s.replacement[1], /dim7$/);
});

test("intercambio modal: F → Fm, pero no sobre menores ni dominantes", () => {
  assert.equal(find("F", "Intercambio modal").s.replacement[0], "Fm");
  assert.equal(find("Am", "Intercambio modal").s, undefined);
  assert.equal(find("G7", "Intercambio modal").s, undefined);
});

test("mediante: C → Em, solo sobre tríadas mayores", () => {
  assert.equal(find("C", "Mediante").s.replacement[0], "Em");
  assert.equal(find("Am", "Mediante").s, undefined);
  assert.equal(find("Cmaj7", "Mediante").s, undefined, "ya lleva séptima: no es tríada");
});

test("dominante sin fundamental: G7 → Bm7b5 y → Bdim7", () => {
  assert.equal(find("G7", "Dominante sin fundamental").s.replacement[0], "Bm7b5");
  assert.equal(find("G7", "Disminuido dominante").s.replacement[0], "Bdim7");
  assert.equal(find("C", "Dominante sin fundamental").s, undefined);
});

test("adornos: séptima según el grado, sexta y novena según lo que ya suene", () => {
  // En C mayor el V pide séptima menor y el I mayor; el ii, m7.
  assert.equal(find("C G", "Séptima diatónica", 1).s.replacement[0], "G7");
  assert.equal(find("C G", "Séptima diatónica", 0).s.replacement[0], "Cmaj7");
  assert.equal(find("Am", "Séptima diatónica").s.replacement[0], "Am7");
  assert.equal(find("C", "Sexta").s.replacement[0], "C6");
  assert.equal(find("C", "Novena").s.replacement[0], "Cadd9");
  assert.equal(find("Am7", "Novena").s.replacement[0], "Am9", "sobre un m7 la novena es m9, no madd9");
  assert.equal(find("Cmaj7", "Séptima diatónica").s, undefined, "la séptima ya está puesta");
});

test("aproximaciones prestadas: puerta trasera, IV menor y cromática", () => {
  assert.deepEqual(find("C", "Dominante de puerta trasera").s.replacement, ["Bb7", "C"]);
  assert.deepEqual(find("C", "Subdominante menor").s.replacement, ["Fm", "C"]);
  assert.deepEqual(find("C", "Aproximación cromática").s.replacement, ["C#7", "C"]);
  assert.deepEqual(find("C", "ii-V secundario").s.replacement, ["Dm7", "G7", "C"]);
  assert.deepEqual(find("Am", "ii-V secundario").s.replacement, ["Bm7b5", "E7", "Am"],
    "el ii de un menor es semidisminuido");
});

test("líneas: la voz interna baja mientras el acorde se queda", () => {
  assert.deepEqual(find("Am", "Línea cromática interna").s.replacement, ["Am", "AmMaj7", "Am7", "Am6"]);
  assert.deepEqual(find("C F", "Línea hacia el IV").s.replacement, ["C", "Cmaj7", "C7"]);
  assert.equal(find("C G", "Línea hacia el IV").s, undefined, "G no es el IV de C");
});

test("el disminuido de paso también rellena el tono descendente", () => {
  const { s } = find("Am G", "Disminuido de paso");
  sameChroma(s.replacement[1], "Abdim7");
  assert.match(s.replacement[1], /dim7$/);
  assert.equal(find("C G", "Disminuido de paso").s, undefined, "cuarta justa: no es paso de tono");
});

test("cada acorde recibe un buen puñado de opciones, agrupadas y sin repetir", () => {
  const kinds = new Set(KINDS.map(k => k.id));
  for (const rule of RULES) assert.ok(kinds.has(rule.kind), `regla sin grupo válido: ${rule.name}`);

  const progression = parseProgression("C Am F G7");
  const suggestions = suggest(progression);
  progression.forEach((c, i) => {
    const mine = suggestions.filter(s => s.index === i);
    assert.ok(mine.length >= 9, `${c.symbol} solo saca ${mine.length} opciones`);
    assert.equal(new Set(mine.map(s => s.replacement.join(" "))).size, mine.length,
      `${c.symbol} repite alguna propuesta`);
    assert.ok(mine.every(s => kinds.has(s.kind)), `${c.symbol} tiene opciones sin grupo`);
    assert.ok(new Set(mine.map(s => s.kind)).size === 3, `${c.symbol} no llega a los tres grupos`);
  });
});

test("toda sugerencia lleva explicación con sus acordes", () => {
  const suggestions = suggest(parseProgression("C Am F G7"));
  assert.ok(suggestions.length > 0);
  for (const s of suggestions) {
    assert.ok(s.why && s.why.length > 20, `sin why: ${s.rule}`);
    assert.ok(s.why.includes(s.replacement[0]) || s.why.includes(s.replacement[1]), `why no menciona la sustitución: ${s.why}`);
  }
});

test("detectKey estima la tonalidad mayor de la progresión", () => {
  assert.equal(NOTES[detectKey(parseProgression("C Am F G7"))], "C");
  assert.equal(NOTES[detectKey(parseProgression("D Bm G A7"))], "D");
  assert.equal(NOTES[detectKey(parseProgression("Bb Gm Eb F7"))], "Bb");
});

test("paso diatónico: inserta el grado intermedio subiendo y bajando", () => {
  assert.deepEqual(find("C Em", "Paso diatónico").s.replacement, ["C", "Dm"]);
  assert.deepEqual(find("Am F", "Paso diatónico").s.replacement, ["Am", "G"]);
  assert.equal(find("C Dm", "Paso diatónico").s, undefined); // grados adyacentes: nada que rellenar
});

test("findShape encuentra varias posiciones y usa la enarmonía de la BD", () => {
  const dm7 = findShape(guitarDb, "Dm7");
  assert.equal(dm7.name, "Dm7");
  assert.ok(dm7.positions.length >= 2);
  assert.equal(dm7.positions[0].frets.length, 6);
  assert.ok(dm7.positions[0].midi.length >= 3);
  assert.equal(findShape(guitarDb, "Gb7").name, "F#7");
  assert.equal(findShape(guitarDb, "Zx9"), null);
});

test("las reglas generan grafías que existen en la BD de guitarra", () => {
  // Las doce fundamentales por cada calidad que se puede escribir en el buscador:
  // ninguna regla debe proponer un cifrado que luego no se pueda dibujar.
  const roots = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  for (const rootNote of roots) {
    for (const quality of ["", "m", "7", "m7", "maj7", "6", "sus4"]) {
      for (const s of suggest(parseProgression(`${rootNote}${quality} ${rootNote}`))) {
        for (const sym of s.replacement) {
          assert.ok(findShape(guitarDb, sym), `sin posición de guitarra: ${sym} (de ${rootNote}${quality})`);
        }
      }
    }
  }
});

test("cejilla: C sin cejilla gana 6, add9 y maj7 en cuerdas al aire", () => {
  const [best] = capoSuggestions(parseProgression("C"));
  assert.equal(best.capo, 0);
  assert.deepEqual(best.perChord[0].extensions.map(e => e.as), ["C6", "Cadd9", "Cmaj7"]);
});

test("cejilla: Am sin cejilla gana m11, m7 y madd9", () => {
  const zero = capoSuggestions(parseProgression("Am")).find(cp => cp.capo === 0);
  assert.deepEqual(zero.perChord[0].extensions.map(e => e.as), ["Am11", "Am7", "Amadd9"]);
});

test("las extensiones de cejilla se llaman como acordes que existen", () => {
  // Barrido de las doce fundamentales por calidad, no una progresión suelta: el
  // nombre de la extensión depende de la calidad del acorde y de si ya lleva
  // séptima, así que una sola progresión deja casi todas las tablas sin probar.
  // m13 es el único cifrado correcto que chords-db no indexa: se propone igual
  // (el tooltip dibuja la forma base con la cuerda al aire, no ese acorde), pero
  // no se puede abrir en el mástil. Si aparece otro, que se entere alguien.
  const withoutDiagram = new Set();
  for (const rootNote of NOTES) {
    for (const quality of ["", "m", "7", "m7", "maj7", "6", "m6", "sus4"]) {
      for (const cp of capoSuggestions(parseProgression(rootNote + quality))) {
        for (const pc of cp.perChord) {
          for (const e of pc.extensions) {
            assert.ok(Chord.get(e.as).tonic, `cifrado que no se puede leer: ${e.as}`);
            if (!findShape(guitarDb, e.as)) withoutDiagram.add(e.as.replace(/^[A-G][b#]?/, ""));
          }
        }
      }
    }
  }
  assert.deepEqual([...withoutDiagram], ["m13"]);
});

test("cejilla: con séptima el nombre la conserva, sin ella no la inventa", () => {
  const ext = sym => capoSuggestions(parseProgression(sym))
    .flatMap(cp => cp.perChord.flatMap(pc => pc.extensions.map(e => e.as)));
  // La novena al aire sobre una tríada es un add9, pero sobre el maj7 es un maj9:
  // la séptima sigue sonando y el nombre tiene que contarlo.
  assert.ok(ext("C").includes("Cadd9"));
  assert.ok(ext("Cmaj7").includes("Cmaj9"), "el maj7 con la 9ª al aire no es un add9");
  assert.ok(!ext("Cmaj7").includes("Cadd9"));
  assert.ok(ext("Am").includes("Amadd9"));
  assert.ok(ext("Am7").includes("Am9"), "el m7 con la 9ª al aire no es un madd9");
  assert.ok(ext("Cmaj7").includes("Cmaj13"), "la 6ª sobre un maj7 es la 13ª");
});

test("cejilla: respeta la lista blanca por calidad y no repite acordes", () => {
  for (const cp of capoSuggestions(parseProgression("C Am G7 G7"))) {
    assert.ok(cp.perChord.length <= 3, "acorde repetido no deduplicado");
    for (const pc of cp.perChord) {
      for (const e of pc.extensions) {
        if (pc.chord === "G7") assert.ok(!e.as.includes("maj7"), `maj7 sobre dominante: ${e.as}`);
        assert.ok(e.string && e.note, "extensión sin cuerda o nota");
      }
    }
  }
});

test("shapeSymbol da la forma transpuesta que se toca con cejilla", () => {
  assert.equal(shapeSymbol("D", 2), "C");
  assert.equal(shapeSymbol("G7", 5), "D7");
  assert.equal(shapeSymbol("Em", 7), "Am");
  assert.equal(shapeSymbol("C", 0), "C");
});

test("con cejilla 2, Dadd9 (E en 4ª) se dibuja sobre la forma de C", () => {
  const shape = findShape(guitarDb, shapeSymbol("D", 2));
  assert.equal(shape.name, "C");
  const opened = openString(shape.positions[0], 2);
  assert.ok(opened, "la 4ª de la forma de C se puede abrir");
  assert.equal(opened.frets[2], 0);
});

test("openString abre la cuerda pedida sobre la forma en primera posición", () => {
  const am = findShape(guitarDb, "Am").positions[0]; // x02210
  const opened = openString(am, 2);
  assert.equal(opened.frets[2], 0);
  assert.deepEqual(opened.frets.toSpliced(2, 1), am.frets.toSpliced(2, 1), "solo cambia esa cuerda");
  assert.deepEqual(openString(am, 5).frets, am.frets, "ya estaba al aire: la forma vale tal cual");
  const high = findShape(guitarDb, "Am").positions.find(p => p.baseFret > 1);
  assert.equal(openString(high, 2).frets[2], 0, "en formas altas la cuerda al aire es la cejilla");
});

test("shapeSvg dibuja cuerdas, trastes y puntos", () => {
  const svg = shapeSvg(findShape(guitarDb, "F#7").positions[0]);
  assert.ok(svg.startsWith("<svg"));
  assert.ok(svg.includes("<circle"));
  assert.ok(svg.includes("<line"));
});

test("el generador encuentra las formas abiertas de toda la vida", () => {
  // El arnés que lo mantiene honesto: si en estándar no salen las formas
  // curadas de chords-db, el generador está mal.
  const cases = {
    "C": [-1, 3, 2, 0, 1, 0],
    "Am": [-1, 0, 2, 2, 1, 0],
    "E": [0, 2, 2, 1, 0, 0],
    "G7": [3, 2, 0, 0, 0, 1],
    "Dm7": [-1, -1, 0, 2, 1, 1],
    "F": [1, 3, 3, 2, 1, 1],
  };
  for (const [symbol, frets] of Object.entries(cases)) {
    const gen = generateShapes(symbol);
    assert.ok(gen.some(s => s.frets.join() === frets.join()), `${symbol} = ${frets}`);
  }
});

test("todo lo generado cumple el contrato, en cualquier afinación", () => {
  const byId = id => TUNINGS.find(t => t.id === id).midis;
  for (const [symbol, tuning] of [["C", byId("standard")], ["G", byId("openg")], ["Dm7", byId("dadgad")], ["Amaj7", byId("dropd")]]) {
    const chromas = new Set(Chord.get(symbol).notes.map(Note.chroma));
    const root = Note.chroma(Chord.get(symbol).tonic);
    const shapes = generateShapes(symbol, tuning);
    assert.ok(shapes.length, `${symbol} genera algo`);
    for (const s of shapes) {
      const sounding = s.frets.filter(f => f >= 0);
      assert.ok(sounding.length >= 4, "suenan al menos cuatro cuerdas");
      assert.ok([...s.pcs].every(c => chromas.has(c)), "solo notas del acorde");
      assert.ok(s.pcs.has(root), "la fundamental siempre suena");
      const fretted = s.frets.filter(f => f > 0);
      if (fretted.length) {
        assert.ok(Math.max(...fretted) - Math.min(...fretted) < 4, "cabe en una mano");
      }
      const i0 = s.frets.findIndex(f => f >= 0);
      const i1 = s.frets.findLastIndex(f => f >= 0);
      assert.ok(!s.frets.slice(i0, i1).includes(-1), "sin mudas interiores");
      assert.ok([root, (root + 7) % 12].includes(s.bass % 12), "el bajo es fundamental o quinta");
    }
  }
});

test("en las afinaciones abiertas el generador encuentra lo que les da nombre", () => {
  const byId = id => TUNINGS.find(t => t.id === id).midis;
  const openStrings = [0, 0, 0, 0, 0, 0];
  assert.ok(generateShapes("G", byId("openg")).some(s => s.frets.join() === openStrings.join()), "Open G: las seis al aire son G");
  assert.ok(generateShapes("D", byId("opend")).some(s => s.frets.join() === openStrings.join()), "Open D: las seis al aire son D");
  // Y el orden pone la fundamental en el bajo por delante de la quinta.
  const [primera] = generateShapes("G", byId("openg"));
  assert.equal(primera.bass % 12, Note.chroma("G"), "la primera lleva G en el bajo");
});

test("las afinaciones compiten por la misma progresión con costes comparables", () => {
  const progression = parseProgression("D G A D");
  const out = tuningArrangements(progression, TUNINGS);
  assert.equal(out.length, TUNINGS.length, "todas las afinaciones dan arreglo");
  assert.ok(out.every((a, i) => !i || out[i - 1].cost <= a.cost), "ordenadas por coste");
  for (const a of out) {
    assert.equal(a.steps.length, 4, "un paso por acorde");
    a.steps.forEach((s, i) => {
      if (!s.changed) assert.equal(s.sounding, progression[i].symbol, "sin adorno suena lo escrito");
      assert.equal(rootOf(s.sounding), rootOf(progression[i].symbol), "el adorno no cambia la raíz");
    });
  }
  // Los adornos entran en la búsqueda como en la cejilla: con tanto aire a
  // mano, alguna afinación colorea algún acorde.
  assert.ok(out.some(a => a.steps.some(s => s.changed)), "algún adorno sale elegido");
  // La gracia de la pestaña: para una progresión en re, la estándar no gana.
  const standard = out.find(a => a.tuning.id === "standard");
  assert.ok(out[0].open >= standard.open, "la ganadora resuena al menos como la estándar");
  assert.notEqual(out[0].tuning.id, "standard", "una afinación abierta le gana a la estándar en re");
});

test("la cejilla entra como dimensión del setup", () => {
  const progression = parseProgression("F Bb C");
  const standard = TUNINGS[0];
  const out = tuningArrangements(progression, [standard, { ...standard, capo: 1 }]);
  // Para F Bb C, la cejilla al 1 desbloquea las formas abiertas de E A B.
  assert.equal(out[0].capo, 1, "la cejilla al 1 gana a la estándar pelada");
  assert.ok(out[0].open > out[1].open, "y gana por resonancia");
  // Los trastes de los pasos son relativos a la cejilla y caben en el mástil.
  for (const s of out[0].steps) {
    assert.ok(s.frets.every(f => f + out[0].capo <= MAX_FRET), "todo dentro del mástil");
  }
});

test("identifica acordes abiertos corrientes por sus pulsaciones", () => {
  const cases = {
    "C": [-1, 3, 2, 0, 1, 0],
    "Am": [-1, 0, 2, 2, 1, 0],
    "E": [0, 2, 2, 1, 0, 0],
    "G7": [3, 2, 0, 0, 0, 1],
    "F": [1, 3, 3, 2, 1, 1],
    "Dm7": [-1, -1, 0, 2, 1, 1],
    "Dsus4": [-1, -1, 0, 2, 3, 3],
  };
  for (const [nombre, frets] of Object.entries(cases)) {
    assert.equal(identify(frets).candidates[0].symbol, nombre, `${nombre} = ${frets}`);
  }
});

test("la afinación cambia lo que suena, no lo que está marcado", () => {
  const openShape = [0, 0, 0, 0, 0, 0];
  const byId = id => TUNINGS.find(t => t.id === id).midis;
  // Las seis al aire: en estándar no forman nada corriente; en las abiertas, sí.
  assert.equal(identify(openShape, byId("dadgad")).candidates[0].symbol, "Dsus4");
  assert.equal(identify(openShape, byId("openg")).candidates[0].symbol, "G/D");
  assert.equal(identify(openShape, byId("opend")).candidates[0].symbol, "D");
  // La forma de E estándar, con la 6ª en Drop D, gana una séptima en el bajo:
  // mismo dibujo, otro acorde.
  assert.equal(identify([0, 2, 2, 1, 0, 0], byId("dropd")).candidates[0].symbol, "E7/D");
  // Sin afinación, la estándar: exactamente lo mismo que antes de que existieran.
  assert.deepEqual(identify([-1, 3, 2, 0, 1, 0]), identify([-1, 3, 2, 0, 1, 0], byId("standard")));
  // Y cada afinación sabe decir sus notas, que es lo que enseña el selector.
  assert.equal(TUNINGS.find(t => t.id === "dadgad").notes, "D A D G A D");
});

test("el bajo distingue la inversión: C/E no es C", () => {
  const { candidates } = identify([0, 3, 2, 0, 1, 0]); // C con la 6ª al aire
  assert.equal(candidates[0].symbol, "C/E");
  assert.ok(candidates[0].inversion);
  assert.ok(!identify([-1, 3, 2, 0, 1, 0]).candidates[0].inversion, "C en fundamental no es inversión");
});

test("las notas salen ordenadas de grave a aguda, no por cuerda", () => {
  const notes = soundingNotes([-1, 0, 2, 2, 1, 0]); // Am
  assert.deepEqual(notes.map(n => n.note), ["A", "E", "A", "C", "E"]);
  assert.deepEqual(notes.map(n => n.string), ["5ª", "4ª", "3ª", "2ª", "1ª"]);
  assert.ok(notes.every((n, i) => i === 0 || n.midi >= notes[i - 1].midi), "orden por altura real");
  // La 3ª cuerda muy pisada suena por encima de la 2ª: el bajo es el de la 2ª.
  const high = soundingNotes([-1, -1, -1, 8, 1, 3]);
  assert.deepEqual(high.map(n => n.string), ["2ª", "3ª", "1ª"]);
  assert.equal(identify([-1, -1, -1, 8, 1, 3]).candidates[0].symbol, "Cm", "sin inversión: el bajo es C");
});

test("cada nota recibe su grado dentro del acorde elegido", () => {
  const [c] = identify([-1, 3, 2, 0, 1, 0]).candidates; // C
  assert.equal(c.root, "C");
  assert.deepEqual(c.degrees, [
    { note: "C", degree: "fundamental" },
    { note: "E", degree: "3ª mayor" },
    { note: "G", degree: "5ª justa" },
  ]);
  assert.equal(degreeName("C", "Bb"), "7ª menor");
  assert.equal(degreeName("Eb", "Eb"), "fundamental");
});

test("con una sola nota no hay acorde que nombrar; con dos ya sí", () => {
  assert.deepEqual(identify([-1, -1, -1, -1, -1, -1]), { notes: [], pcs: [], candidates: [] });
  assert.equal(identify([0, -1, -1, -1, -1, 0]).candidates.length, 0, "la misma nota en dos cuerdas no es acorde");
  assert.equal(identify([-1, -1, -1, -1, 1, 0]).candidates.length, 2, "dos notas: una lectura por nota");
});

test("dos notas ya son acorde: quintas, terceras y sextas", () => {
  const names = frets => identify(frets).candidates.filter(c => !c.rootless).map(c => c.symbol);
  // La quinta justa es el acorde de quinta de toda la vida, y se lleva la lectura
  // buena: la otra tendría que inventarse una fundamental que no está en el bajo.
  assert.deepEqual(names([-1, 3, 5, -1, -1, -1]), ["C5", "Gsus4(no5)/C"]);
  // La tercera decide el carácter; el cifrado avisa de que no hay quinta.
  assert.deepEqual(names([-1, 3, 2, -1, -1, -1]), ["C(no5)", "E(#5,no3)/C"]);
  assert.equal(names([-1, 3, 1, -1, -1, -1])[0], "Cm(no5)");
  // Una sexta es esa misma tercera vista desde la otra nota, así que las dos
  // lecturas son las mismas dos y lo que cambia el orden es cuál queda en el bajo.
  assert.deepEqual(names([-1, 3, 7, -1, -1, -1]), ["C6(no3,no5)", "Am(no5)/C"]);
  assert.deepEqual(names([-1, -1, -1, 2, 1, -1]), ["Am(no5)", "C6(no3,no5)/A"]);
  // Ningún cifrado de díada promete notas que no suenan.
  for (const frets of [[-1, 3, 5, -1, -1, -1], [-1, 3, 2, -1, -1, -1], [-1, 3, 7, -1, -1, -1]]) {
    const { pcs, candidates } = identify(frets);
    assert.equal(pcs.length, 2);
    assert.ok(candidates.every(c => c.degrees.length === 2), "cada lectura explica las dos notas");
  }
});

test("nombra el acorde aunque no suene su fundamental", () => {
  const rootless = frets => identify(frets).candidates.filter(c => c.rootless).map(c => c.symbol);
  // El caso de manual: B-D-F no es un Bdim cualquiera, es el G7 sin el G.
  assert.ok(rootless([-1, -1, -1, 4, 3, 1]).includes("G7/B"), "B-D-F es G7 sin fundamental");
  assert.ok(rootless([-1, -1, -1, 9, 8, 7]).includes("Cmaj7/E"), "E-G-B es Cmaj7 sin fundamental");
  assert.ok(rootless([-1, -1, 3, 2, 1, 0]).includes("Dm9/F"), "F-A-C-E es Dm9 sin fundamental");
  assert.ok(rootless([-1, -1, -1, 9, 11, 10]).includes("C9/E"), "E-Bb-D es C9 sin fundamental");

  const { candidates } = identify([-1, -1, -1, 4, 3, 1]); // B-D-F
  assert.equal(candidates[0].symbol, "Bdim", "manda lo que suena: la fundamental pisada va primero");
  assert.equal(candidates.findIndex(c => c.rootless), candidates.filter(c => !c.rootless).length,
    "las lecturas sin fundamental van todas detrás");
  assert.ok(candidates.filter(c => c.rootless).every(c => !c.degrees.some(d => d.degree === "fundamental")),
    "si la lectura es sin fundamental, ninguna nota marcada lo es");

  // Sin notas guía no se inventa nada: hacen falta 3ª y 7ª para echar de menos
  // una fundamental, y con dos notas la suposición sería mayor que el dato.
  assert.deepEqual(rootless([-1, 3, 3, 0, -1, -1]), [], "un sus4 no arrastra lecturas sin fundamental");
  assert.deepEqual(rootless([-1, 3, 1, 11, 10, -1]), [], "ni un dim7, que no tiene 7ª de las que valen");
  assert.deepEqual(rootless([-1, 3, 5, -1, -1, -1]), [], "una quinta pelada tampoco");
  // Salvo el tritono, que solo puede ser la 3ª y la 7ª de un dominante.
  assert.deepEqual(rootless([-1, -1, -1, 4, 6, -1]).sort(), ["C#7/B", "G7/B"]);
});

test("da una lectura por cada nota que se tome como fundamental", () => {
  const { pcs, candidates } = identify([3, 3, 2, 4, 0, 0]); // G C E B: el acorde de referencia
  const soundingNow = candidates.filter(c => !c.rootless);
  assert.deepEqual(pcs, ["G", "C", "E", "B"]);
  assert.equal(soundingNow.length, 4, "una lectura por nota distinta");
  assert.deepEqual(soundingNow.map(c => c.root).sort(), ["B", "C", "E", "G"]);
  assert.deepEqual(soundingNow.map(c => c.symbol), ["Cmaj7/G", "G6/11", "Emb6/G", "Bsus4b6b9/G"]);
  assert.ok(candidates.every(c => c.degrees.length === 4), "todas explican las mismas cuatro notas");
  // El bajo lo pone la cuerda más grave, no la fundamental de cada lectura.
  assert.ok(soundingNow.every(c => (c.root === "G") !== c.inversion));
});

test("cualquier puñado de notas recibe nombre, por raro que sea", () => {
  for (const frets of [[1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5], [-1, -1, 5, 6, 7, 8]]) {
    const { pcs, candidates } = identify(frets);
    const soundingNow = candidates.filter(c => !c.rootless);
    assert.equal(soundingNow.length, pcs.length, `una lectura por nota distinta en ${frets}`);
    assert.ok(candidates.every(c => c.symbol.length > 1), "ninguna se queda sin cifrar");
    assert.equal(new Set(candidates.map(c => c.symbol)).size, candidates.length, "sin lecturas repetidas");
  }
});

test("las lecturas evidentes van antes que las rebuscadas", () => {
  const { candidates } = identify([-1, 3, 2, 0, 1, 0]); // C
  assert.equal(candidates[0].symbol, "C");
  assert.equal(candidates.filter(c => !c.rootless).length, 3, "también se lee desde E y desde G");
  assert.ok(candidates[0].score > candidates[1].score, "la lectura llana puntúa más");
});

test("spell cifra los acordes corrientes como en un cancionero", () => {
  const semitones = sym => new Set(Chord.get(sym).notes.map(Note.chroma));
  const expected = {
    C: "", Cm: "m", C7: "7", Cm7: "m7", Cmaj7: "maj7", C6: "6", Cm6: "m6",
    Csus4: "sus4", Csus2: "sus2", Cdim: "dim", Cdim7: "dim7", Cm7b5: "m7b5",
    Caug: "aug", C9: "9", Cm9: "m9", Cmaj9: "maj9", C13: "13", Cadd9: "add9",
    Cmadd9: "madd9", C5: "5", C7sus4: "7sus4", C69: "6/9", Cm11: "m11", C11: "11",
  };
  for (const [sym, sufijo] of Object.entries(expected)) {
    assert.equal(spell(semitones(sym)), sufijo, `${sym} debería cifrarse "${sufijo}"`);
  }
});

test("spell lee las alteraciones según haya séptima o no", () => {
  const s = (...semitones) => spell(new Set([0, ...semitones]));
  assert.equal(s(3, 7, 8), "mb6", "sin séptima, el Ab sobre C es b6");
  assert.equal(s(4, 7, 10, 8), "7b13", "con séptima, ese mismo Ab es b13");
  assert.equal(s(4, 7, 9), "6", "sin séptima, el A sobre C es la 6ª");
  assert.equal(s(4, 7, 10, 9), "13", "con séptima, esa 6ª es la 13ª");
  assert.equal(s(4, 7, 10, 6), "7#11", "el Gb sobre un dominante es #11, no b5");
  assert.equal(s(4, 5, 9), "6/11", "cifras pegadas se separan con barra");
});

test("spell cifra los intervalos sueltos diciendo lo que falta", () => {
  const s = (...semitones) => spell(new Set([0, ...semitones]));
  assert.equal(s(7), "5", "la quinta justa ya se llama así: no hace falta añadir nada");
  assert.equal(s(4), "(no5)");
  assert.equal(s(3), "m(no5)");
  assert.equal(s(9), "6(no3,no5)");
  assert.equal(s(5), "sus4(no5)", "la suspensión ya dice que no hay tercera");
  assert.equal(s(2), "sus2(no5)");
  assert.equal(s(6), "(b5,no3)", "escrito entre paréntesis: Cb5 se leería como Cb");
  // Dos notas SIN la fundamental no son un intervalo pelado, son notas guía: la
  // 3ª y la 7ª de un dominante al que le falta el resto.
  assert.equal(spell(new Set([4, 10])), "7");
  assert.equal(spell(new Set([3, 10])), "m7");
});

test("los nombres identificados existen en la BD de guitarra", () => {
  const voicings = [[-1, 3, 2, 0, 1, 0], [-1, 0, 2, 2, 1, 0], [3, 2, 0, 0, 0, 1], [-1, 3, 2, 0, 3, 0], [-1, -1, 0, 2, 1, 1]];
  for (const frets of voicings) {
    const [c] = identify(frets).candidates;
    assert.ok(findShape(guitarDb, c.symbol), `sin diagrama: ${c.symbol}`);
  }
});

test("fretboardSvg dibuja el mástil con una zona clicable por traste y cuerda", () => {
  const svg = fretboardSvg([-1, 3, 2, 0, 1, 0], { maxFret: 12 });
  assert.ok(svg.startsWith("<svg"));
  assert.match(svg, /width="\d+" height="\d+"/, "medidas explícitas: sin viewBox suelto no colapsa");
  assert.equal((svg.match(/class="cell"/g) ?? []).length, 6 * 13, "6 cuerdas × (12 trastes + al aire)");
  for (let s = 0; s < 6; s++) {
    assert.ok(svg.includes(`data-string="${s}" data-fret="0"`), `columna de al aire/muda de la cuerda ${s}`);
  }
  assert.ok(svg.includes("×"), "la 6ª muda lleva su aspa");
  assert.equal((svg.match(/class="note/g) ?? []).length, 5, "una note byId cuerda que sounds");
  assert.equal((svg.match(/>C</g) ?? []).length, 2, "las dos C del acorde llevan su nombre escrito");
});

test("el mástil escribe el nombre de cada nota y resalta la fundamental", () => {
  const svg = fretboardSvg([-1, 3, 2, 0, 1, 0], { root: "C", labels: ["", "1", "3", "5", "1", "3"] });
  for (const note of ["C", "E", "G"]) assert.ok(svg.includes(`>${note}<`), `falta la nota ${note}`);
  assert.equal((svg.match(/class="note root"/g) ?? []).length, 2, "las dos C pulsadas son fundamental");
  assert.equal((svg.match(/class="note open"/g) ?? []).length, 2, "3ª y 1ª al aire");
  assert.equal((svg.match(/class="degree"/g) ?? []).length, 5, "un grado por cuerda que suena");
  assert.ok(svg.includes(">5<"), "la 3ª al aire está etiquetada como quinta");
  assert.ok(!fretboardSvg([-1, -1, -1, -1, -1, -1]).includes("class=\"note"), "sin pulsaciones no hay notas");
});

test("el mástil llega al traste 15 y numera todos los trastes", () => {
  const svg = fretboardSvg([-1, -1, -1, -1, -1, -1]);
  assert.equal((svg.match(/class="cell"/g) ?? []).length, 6 * 16, "6 cuerdas × (15 trastes + al aire)");
  assert.equal((svg.match(/class="fret-no"/g) ?? []).length, 16, "del 0 al 15");
  assert.ok(svg.includes('data-fret="15"'), "se puede pulsar el traste 15");
});

test("absoluteFrets pasa los trastes de chords-db al mástil", () => {
  const openOne = findShape(guitarDb, "C").positions[0]; // x32010, baseFret 1
  assert.deepEqual(absoluteFrets(openOne), [-1, 3, 2, 0, 1, 0], "en primera posición no cambia nada");

  const high = findShape(guitarDb, "C").positions.find(p => p.baseFret === 3);
  assert.deepEqual(absoluteFrets(high), [3, 3, 5, 5, 5, 3], "el 1 de la forma es el baseFret");

  // El resultado tiene que sonar lo que dice la BD, que es la prueba de fuego.
  for (const sym of ["C", "Am", "G7", "F", "Dm7", "Bb", "F#7"]) {
    for (const p of findShape(guitarDb, sym).positions) {
      const midi = absoluteFrets(p)
        .map((f, i) => (f < 0 ? null : STRINGS[i][1] + f))
        .filter(m => m !== null);
      assert.deepEqual(midi.toSorted((a, b) => a - b), p.midi.toSorted((a, b) => a - b), `${sym} baseFret ${p.baseFret}`);
    }
  }
});

test("las posiciones de la BD se identifican como el acorde que dicen ser", () => {
  // Alguna posición de la BD lleva otra nota en el bajo (el primer Cmaj7 empieza
  // por G), así que vale la inversión: es el mismo acorde con otro bajo.
  for (const sym of ["C", "Am", "G7", "Dm7", "F", "Cmaj7", "Bb", "Esus4"]) {
    const p = findShape(guitarDb, sym).positions.find(q => absoluteFrets(q).every(f => f <= MAX_FRET));
    const readOnes = identify(absoluteFrets(p)).candidates.map(c => c.symbol);
    assert.ok(readOnes.some(s => s === sym || s.startsWith(`${sym}/`)), `${sym} no se reconoce en su propia posición: ${readOnes}`);
  }
});

test("rearmoniza la progresión entera respetando el original donde toca", () => {
  const prog = parseProgression("C Am F G7");
  const versions = reharmonizations(guitarDb, prog);
  assert.ok(versions.length >= 2, "varias versiones");
  for (const v of versions) {
    assert.ok(v.steps.length >= prog.length, "no se pierde ningún hueco");
    assert.equal(v.steps[0].from, "C");
    assert.ok(!v.steps[0].changed, "el primer acorde planta la tonalidad: no se toca");
    assert.equal(v.line.length, v.steps.length, "una nota de línea por acorde");
    // Ningún acorde repetido seguido que no viniera ya en el original.
    for (let i = 1; i < v.steps.length; i++) {
      if (v.steps[i].symbol !== v.steps[i - 1].symbol) continue;
      assert.equal(prog[v.steps[i].slot]?.symbol, prog[v.steps[i - 1].slot]?.symbol,
        `repetición inventada: ${v.steps.map(s => s.symbol).join(" ")}`);
    }
    // Cada digitación tiene que sonar el acorde que dice.
    for (const s of v.steps) {
      const readOnes = identify(s.frets).candidates.map(c => c.symbol.toLowerCase());
      const said = s.symbol.toLowerCase();
      assert.ok(readOnes.some(x => x === said || x.startsWith(`${said}/`)),
        `${s.symbol} no suena a lo que dice: ${readOnes}`);
      assert.equal(s.top, Math.max(...s.frets.map((f, i) => (f < 0 ? -1 : STRINGS[i][1] + f))), "la voz de arriba es la nota más aguda");
    }
  }
});

test("la línea se mueve hacia donde pide cada intención", () => {
  const prog = parseProgression("D A Bm G");
  const versions = reharmonizations(guitarDb, prog);
  const leaps = v => v.steps.slice(1).map((s, i) => s.top - v.steps[i].top);

  const low = versions.find(v => v.intention.id === "descending");
  if (low) assert.ok(leaps(low).every(d => d <= 0), `la descendente sube: ${low.line.join(" ")}`);

  const pedal = versions.find(v => v.intention.id === "pedal");
  if (pedal) assert.ok(pedal.held >= 1, "la pedal debería repetir alguna nota");

  // Los presets que persiguen la línea no deben dar saltos grandes en la voz de
  // arriba: ese es su punto. Los demás optimizan otra cosa y pueden saltar.
  for (const v of versions.filter(x => x.intention.w.topMove)) {
    assert.equal(v.leaps, 0, `${v.intention.name} da saltos: ${v.line.join(" → ")}`);
  }
});

test("el emparejamiento de voces cuenta movimiento, quietas y voces sueltas", () => {
  // El ejemplo de MEJORAS.md: C (G-C-E) → Am (A-C-E) es G→A y dos voces quietas.
  assert.deepEqual(pairVoices([55, 60, 64], [57, 60, 64]), { moved: 2, held: 2, leaps: 0, structural: 0, pairs: [[0, 0], [1, 1], [2, 2]] });
  // Una voz nueva no se empareja a lo loco: cuenta como cambio estructural.
  const p = pairVoices([55, 60, 64], [55, 60, 64, 67]);
  assert.equal(p.structural, 1);
  assert.equal(p.moved, 0);
  // Un salto de quinta es un salto, no dos voces sueltas.
  assert.deepEqual(pairVoices([60], [67]), { moved: 7, held: 0, leaps: 1, structural: 0, pairs: [[0, 0]] });
});

test("cada preset gana en lo suyo", () => {
  for (const text of ["C Am F G7", "D A Bm G"]) {
    const versions = reharmonizations(guitarDb, parseProgression(text));
    const ids = versions.map(v => v.intention.id);
    assert.ok(ids.length >= 3, `pocas versiones para "${text}": ${ids}`);
    const byId = id => versions.find(v => v.intention.id === id);
    const rest = id => versions.filter(v => v.intention.id !== id);
    // El dedupe puede fundir presets, así que cada aserto solo aplica si su
    // versión sobrevivió con etiqueta propia.
    const res = byId("resonance");
    if (res) for (const v of rest("resonance")) {
      assert.ok(res.open >= v.open, `resonancia (${res.open} al aire) pierde con ${v.intention.id} (${v.open})`);
    }
    // Su función objetivo pesa 1 el semitono movido y 2 la voz sin pareja: la
    // comparación usa esa misma vara, no los semitonos a secas.
    const min = byId("minimal");
    const still = v => v.movement + 2 * v.unpaired;
    if (min) for (const v of rest("minimal")) {
      assert.ok(still(min) <= still(v), `mínimo (${still(min)}) pierde con ${v.intention.id} (${still(v)})`);
    }
    const cont = byId("continuity");
    if (cont) for (const v of rest("continuity")) {
      assert.ok(cont.common + cont.still >= v.common + v.still,
        `continuidad (${cont.common}+${cont.still}) pierde con ${v.intention.id} (${v.common}+${v.still})`);
    }
  }
});

test("las sustituciones del arreglo salen de las reglas y van explicadas", () => {
  const names = new Set(RULES.map(r => r.name));
  for (const text of ["C Am F G7", "Am F C G", "D A Bm G", "C Am F G7 C Am Dm G7"]) {
    for (const v of reharmonizations(guitarDb, parseProgression(text))) {
      // El presupuesto cuenta huecos tocados (un cliché mete varios acordes en
      // un solo hueco y gasta uno), así que aquí se cuenta lo mismo.
      const slots = new Set(v.steps.filter(s => s.changed).map(s => s.slot));
      assert.ok(slots.size <= Math.max(1, Math.round(parseProgression(text).length / 3)) * 2,
        `demasiados cambios en "${text}": ${v.steps.map(s => s.symbol).join(" ")}`);
      for (const s of v.steps.filter(x => x.rule)) {
        assert.ok(names.has(s.rule), `regla desconocida: ${s.rule}`);
        assert.ok(s.why.length > 20, `sin explicación: ${s.rule}`);
      }
    }
  }
});

// Página de UG simulada: los datos van HTML-escapados en el atributo data-content.
const ugPage = data => {
  const json = JSON.stringify({ store: { page: { data } } })
    .replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  return `<html><div class="js-store" data-content="${json}"></div></html>`;
};

test("parseSearch filtra a acordes y se queda la versión más votada de cada canción", () => {
  const html = ugPage({ results: [
    { song_name: "Let It Be", artist_name: "The Beatles", type: null, tab_url: "pro" },
    { song_name: "Let It Be", artist_name: "The Beatles", type: "Chords", rating: 4.7, votes: 100, tab_url: "peor" },
    { song_name: "Let It Be", artist_name: "The Beatles", type: "Chords", rating: 4.8, votes: 14046, tab_url: "mejor" },
    { song_name: "Let It Be", artist_name: "The Beatles", type: "Tabs", rating: 5, votes: 99999, tab_url: "tab" },
    { song_name: "Otra", artist_name: "Alguien", type: "Chords", rating: 4, votes: 3, tab_url: "otra" },
  ] });
  const results = parseSearch(html);
  assert.deepEqual(results.map(r => r.url), ["mejor", "otra"]);
  assert.equal(results[0].votes, 14046);
});

test("parseTab separa secciones, limpia bajos y N.C. y funde secciones repetidas", () => {
  const content = [
    "[Intro]",
    "[ch]C[/ch] [ch]G[/ch]",
    "[Verse 1]",
    "[tab][ch]C[/ch] [ch]C[/ch] [ch]Am/G[/ch] [ch]N.C.[/ch] [ch]F[/ch]",
    "letra que no importa[/tab]",
    "[Verse 2]",
    "[tab][ch]C[/ch] [ch]Am[/ch] [ch]F[/ch][/tab]",
    "[Solo]",
  ].join("\n");
  const s = parseTab(ugPage({
    tab: { song_name: "Prueba", artist_name: "Nadie", tonality_name: "C" },
    tab_view: { wiki_tab: { content } },
  }));
  assert.equal(s.song, "Prueba");
  assert.equal(s.key, "C");
  // C C → C (repetido seguido), Am/G → Am (sin bajo), N.C. fuera; Verse 1 y 2
  // quedan con la misma progresión, así que se funden; Solo sin acordes, fuera.
  assert.equal(s.sections.length, 2);
  assert.deepEqual(s.sections[0], { name: "Intro", chords: ["C", "G"] });
  assert.deepEqual(s.sections[1], { name: "Verse 1, Verse 2", chords: ["C", "Am", "F"] });
});

test("las progresiones de una canción pasan por parseProgression sin ajustes", () => {
  const content = "[Verse]\n[ch]Cadd9[/ch] [ch]Dsus4/A[/ch] [ch]Em7[/ch] [ch]G/B[/ch]";
  const s = parseTab(ugPage({ tab: {}, tab_view: { wiki_tab: { content } } }));
  assert.equal(parseProgression(s.sections[0].chords.join(" ")).length, 4);
});

test("deshace las entidades HTML que UG guarda dentro de su propio JSON", () => {
  // El caso real: el intérprete de "Hentai" viene como "Rosal&iacute;a".
  assert.equal(decodeEntities("Rosal&iacute;a (Rosal&iacute;a Vila)"), "Rosalía (Rosalía Vila)");
  assert.equal(decodeEntities("Sinéad O&#039;Connor"), "Sinéad O'Connor");
  assert.equal(decodeEntities("Bj&ouml;rk &amp; Beck"), "Björk & Beck");
  assert.equal(decodeEntities("Mot&#246;rhead"), "Motörhead");
  assert.equal(decodeEntities("Sigur R&#xF3;s"), "Sigur Rós");
  assert.equal(decodeEntities("Nick Cave"), "Nick Cave"); // sin entidades, intacto
  assert.equal(decodeEntities("caf&eacute;s &hellip; y m&aacute;s"), "cafés &hellip; y más",
    "lo que no está en la tabla se queda literal, no roto");

  const html = ugPage({ results: [
    { song_name: "Hentai", artist_name: "Rosal&iacute;a", type: "Chords", votes: 1, tab_url: "u" },
  ] });
  assert.equal(parseSearch(html)[0].artist, "Rosalía");

  const tab = parseTab(ugPage({
    tab: { song_name: "Hentai", artist_name: "Rosal&iacute;a" },
    tab_view: { wiki_tab: { content: "[Estribillo con &ntilde;]\n[ch]F[/ch] [ch]A7[/ch]" } },
  }));
  assert.equal(tab.artist, "Rosalía");
  assert.equal(tab.sections[0].name, "Estribillo con ñ"); // también los nombres de parte
});

test("suggestionSlug normaliza como espera el endpoint de sugerencias de UG", () => {
  assert.equal(suggestionSlug("Let It Be"), "let_i"); // 5 caracteres máximo
  assert.equal(suggestionSlug("  Rosalía "), "rosal"); // sin tildes ni espacios sobrantes
  assert.equal(suggestionSlug("AC/DC"), "ac_dc"); // símbolos como _
  assert.equal(suggestionSlug(""), "");
});

// ── Cancionero ──────────────────────────────────────────────────────────────

// localStorage no existe en node, y tampoco hace falta: al módulo se le pasa el
// almacenamiento, así que aquí basta un Map con la misma cara.
const fakeStore = () => {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
};

test("el cancionero guarda partes por canción, sin duplicar progresiones", () => {
  const beatles = { song: "Let It Be", artist: "The Beatles", key: "C" };
  let lib = emptyLibrary();
  ({ lib } = saveSection(lib, beatles, { name: "Estrofa", chords: ["C", "G", "Am", "F"] }));
  ({ lib } = saveSection(lib, beatles, { name: "Estribillo", chords: ["Am", "G", "F", "C"] }));
  assert.equal(lib.songs.length, 1);
  assert.deepEqual(lib.songs[0].sections.map(s => s.name), ["Estrofa", "Estribillo"]);
  assert.equal(lib.songs[0].key, "C");

  // La misma progresión con otro nombre no entra otra vez: lo que se guarda es
  // la progresión, y "added" es lo que distingue guardarla de ya tenerla.
  const again = saveSection(lib, beatles, { name: "Estrofa 2", chords: ["C", "G", "Am", "F"] });
  assert.equal(again.added, false);
  assert.equal(again.lib.songs[0].sections.length, 2);

  // Mismo título y otro intérprete es otra canción: la identidad son los dos.
  ({ lib } = saveSection(lib, { song: "Let It Be", artist: "Nick Cave" }, { name: "Estrofa", chords: ["C", "G"] }));
  assert.equal(lib.songs.length, 2);

  // Sin nombre no se puede encontrar luego, y sin acordes no hay nada que guardar.
  assert.throws(() => saveSection(lib, { song: "" }, { name: "A", chords: ["C"] }));
  assert.throws(() => saveSection(lib, { song: "Vacía" }, { name: "A", chords: [] }));
  assert.throws(() => saveSection(lib, { song: "Inventada" }, { name: "A", chords: ["Zx9"] }));
});

test("quitar la última parte se lleva la canción por delante", () => {
  let lib = emptyLibrary();
  ({ lib } = saveSection(lib, { song: "Dos partes" }, { name: "A", chords: ["C"] }));
  ({ lib } = saveSection(lib, { song: "Dos partes" }, { name: "B", chords: ["G"] }));
  ({ lib } = saveSection(lib, { song: "Otra" }, { name: "A", chords: ["D"] }));

  const key = songKey({ song: "Dos partes" });
  lib = removeSection(lib, key, 0);
  assert.deepEqual(lib.songs.find(s => songKey(s) === key).sections.map(s => s.name), ["B"]);
  lib = removeSection(lib, key, 0);
  assert.deepEqual(lib.songs.map(s => s.song), ["Otra"]);
  assert.equal(removeSong(lib, songKey({ song: "Otra" })).songs.length, 0);
});

test("leer el cancionero nunca rompe, y lo escrito se vuelve a leer igual", () => {
  const store = fakeStore();
  assert.deepEqual(readLibrary(store), emptyLibrary()); // sin la clave
  store.setItem(KEY, "{esto no es json");
  assert.deepEqual(readLibrary(store), emptyLibrary()); // contenido corrompido
  assert.deepEqual(readLibrary({ getItem: () => { throw new Error("bloqueado"); } }), emptyLibrary());

  const { lib } = saveSection(emptyLibrary(), { song: "Ida y vuelta", artist: "Yo" }, { name: "A", chords: ["C", "F"] });
  writeLibrary(lib, store);
  assert.deepEqual(readLibrary(store), lib);

  // Escribir sí avisa cuando falla: la cuota y el modo privado son reales.
  assert.throws(() => writeLibrary(lib, { setItem: () => { throw new Error("QuotaExceeded"); } }), /no ha dejado guardar/);
});

test("cargar un cancionero funde con el que ya hay y cuenta lo que entra", () => {
  let mine = emptyLibrary();
  ({ lib: mine } = saveSection(mine, { song: "Común", artist: "A" }, { name: "Estrofa", chords: ["C", "G"] }));

  const { lib: incoming, dropped } = parseLibrary(JSON.stringify({
    version: 1,
    songs: [
      { song: "Común", artist: "A", sections: [
        { name: "Estrofa", chords: ["C", "G"] },  // esta ya la tengo
        { name: "Puente", chords: ["Dm", "E7"] }, // esta es nueva
      ] },
      { song: "Común", artist: "A", sections: [{ name: "Coda", chords: ["F", "C"] }] }, // repetida en el propio fichero
      { song: "Nueva", artist: "B", key: "G", sections: [{ name: "A", chords: ["G", "D"] }] },
      { song: "Rota", sections: [{ name: "A", chords: ["Zx9"] }] },
    ],
  }));
  assert.equal(dropped, 1); // "Rota"
  assert.equal(incoming.songs.length, 2); // las dos entradas de "Común" se funden al leer

  const merged = mergeLibrary(mine, incoming);
  assert.equal(merged.songs, 1); // "Nueva"
  assert.equal(merged.sections, 3); // "Puente", "Coda" y la parte de "Nueva"
  assert.deepEqual(
    merged.lib.songs.find(s => s.song === "Común").sections.map(s => s.name),
    ["Estrofa", "Puente", "Coda"],
  );

  // Cargar dos veces el mismo fichero no cambia nada: fundir es idempotente.
  assert.deepEqual(mergeLibrary(merged.lib, incoming), { lib: merged.lib, songs: 0, sections: 0 });
});

test("solo se cargan ficheros que sean cancioneros, con envoltorio o sin él", () => {
  assert.throws(() => parseLibrary("no soy json"), /JSON/);
  assert.throws(() => parseLibrary('{"canciones":[]}'), /lista de canciones/);
  assert.throws(() => parseLibrary('{"version":9,"songs":[]}'), /versión 9/);

  // Una lista pelada vale: es lo que queda al recortar el fichero a mano.
  const { lib } = parseLibrary('[{"song":"Suelta","sections":[{"chords":["C","Am"]}]}]');
  assert.equal(lib.version, 1);
  assert.equal(lib.songs[0].artist, "");
  assert.equal(lib.songs[0].sections[0].name, "Progresión"); // sin nombre, uno por defecto
});

test("exportar el mismo cancionero da siempre el mismo fichero", () => {
  let lib = emptyLibrary();
  ({ lib } = saveSection(lib, { song: "Estable", artist: "A", url: "https://x/y" }, { name: "A", chords: ["C", "G7"] }));
  const json = libraryJson(lib);
  assert.equal(json, libraryJson(parseLibrary(json).lib)); // ida y vuelta sin deriva
  assert.deepEqual(JSON.parse(json), {
    version: 1,
    songs: [{ song: "Estable", artist: "A", url: "https://x/y", sections: [{ name: "A", chords: ["C", "G7"] }] }],
  });
});

test("transponer mueve la fundamental y también el bajo", () => {
  assert.equal(transposeSymbol("C", "2M"), "D");
  assert.equal(transposeSymbol("C/E", "2M"), "D/F#", "el bajo se queda atrás si no se transpone");
  assert.equal(transposeSymbol("Am7/G", "3m"), "Cm7/Bb");
  assert.equal(transposeSymbol("Cadd9", "2M"), "Dadd9", "el sufijo se conserva tal cual");
});

test("transponer por intervalo escribe cada tono con su grafía", () => {
  const sounds = (prog, target) => {
    const iv = intervalTo("C", target);
    return parseProgression(prog).map(c => transposeSymbol(c.symbol, iv)).join(" ");
  };
  // A tonos con bemoles salen bemoles, y a tonos con sostenidos, sostenidos:
  // eso es lo que da transponer por intervalo en vez de por semitonos.
  assert.equal(sounds("C Am F G", "Ab"), "Ab Fm Db Eb");
  assert.equal(sounds("C Am F G", "B"), "B G#m E F#");
  assert.equal(sounds("C Am F G", "E"), "E C#m A B");
  assert.equal(sounds("C Am F G", "C"), "C Am F G", "al mismo tono no cambia nada");
});

test("transponer ida y vuelta deja la progresión como estaba", () => {
  const original = "C Am F G7";
  for (const target of KEYS) {
    const there = parseProgression(original).map(c => transposeSymbol(c.symbol, intervalTo("C", target)));
    const roundTrip = there.map(sym => transposeSymbol(sym, intervalTo(target, "C")));
    assert.deepEqual(roundTrip, ["C", "Am", "F", "G7"], `no vuelve pasando por ${target}`);
  }
});

test("todo acorde transpuesto a cualquier tono sigue teniendo diagrama", () => {
  for (const sym of ["C", "Am7", "F#m", "Bb", "G7", "Ebmaj7", "Bdim"]) {
    for (const target of KEYS) {
      const t = transposeSymbol(sym, intervalTo("C", target));
      assert.ok(findShape(guitarDb, t), `sin posición de guitarra: ${sym} → ${t} (a ${target})`);
    }
  }
});

test("los doce tonos del selector son los que escribe un guitarrista", () => {
  assert.equal(KEYS.length, 12);
  assert.equal(KEYS[1], "Db", "Db mayor (5 bemoles) antes que C# mayor (7 sostenidos)");
  KEYS.forEach((k, i) => assert.equal(Note.chroma(k), i, `${k} no está en su sitio`));
});

test("los nombres que se leen y las claves de la BD son tablas distintas", () => {
  // La grafía de la base de datos de diagramas vive dentro de guitar.js y no se
  // exporta: si vuelve a salir de ahí, cualquier sitio que solo quiera nombrar
  // una nota puede volver a coger la tabla equivocada, que es lo que hacía que
  // una progresión en Db se anunciara como "C# mayor".
  const sourceText = readFileSync(new URL("./guitar.js", import.meta.url), "utf8");
  assert.ok(!/export\s+const\s+DB_SPELLING/.test(sourceText), "la grafía de la BD no debe exportarse");

  // Las dos tablas de notes.js responden a preguntas distintas y solo coinciden
  // en once de doce: el sonido 1 se lee C# suelto pero Db como tonalidad.
  assert.equal(NOTES.length, 12);
  assert.equal(KEYS.length, 12);
  NOTES.forEach((n, i) => assert.equal(Note.chroma(n), i, `${n} fuera de sitio`));
  KEYS.forEach((k, i) => assert.equal(Note.chroma(k), i, `${k} fuera de sitio`));
  const different = NOTES.filter((n, i) => n !== KEYS[i]);
  assert.deepEqual(different, ["C#"]);
});

test("el arreglo de cejilla ordena por lo que resuena y sale tocable", () => {
  const prog = parseProgression("C Am F G");
  const arrangements = capoArrangements(guitarDb, prog);
  assert.ok(arrangements.length >= 5, "debería encontrar arreglo para casi toda cejilla");

  // Ordenado por cuerdas al aire: es el criterio que da nombre a la pestaña.
  const open = arrangements.map(a => a.open);
  assert.deepEqual(open, [...open].sort((x, y) => y - x));

  for (const a of arrangements) {
    assert.equal(a.steps.length, prog.length, "un acorde del arreglo por acorde de la progresión");
    a.steps.forEach((s, i) => {
      // Solo adornos: cambia el color, nunca la fundamental ni el acorde.
      assert.equal(Chord.get(s.sounding).tonic, prog[i].tonic, `${s.sounding} no adorna a ${prog[i].symbol}`);
      // La forma se toca detrás de la cejilla, así que hay que llegar con la mano.
      assert.ok(s.frets.every(f => a.capo + f <= MAX_FRET), `${s.shape} se sale del mástil con cejilla ${a.capo}`);
      assert.ok(findShape(guitarDb, s.shape), `forma sin diagrama: ${s.shape}`);
      assert.equal(s.open, s.frets.filter(f => f === 0).length);
    });
    // Las cuentas que se enseñan salen de las digitaciones elegidas, no de otro sitio.
    assert.equal(a.open, a.steps.reduce((n, s) => n + s.open, 0));
  }
});

test("los colores de una afinación son los de la estándar con alguna cejilla", () => {
  const byName = name => TUNINGS.find(t => t.name === name).midis;
  assert.equal(colorCapo(TUNINGS[0].midis), 0);
  assert.equal(colorCapo(byName("Open G")), 0); // D G B ya están al aire en estándar
  assert.equal(colorCapo(byName("CGCGCD")), 3); // C G D: E A D G B subidas tres trastes dan G C F Bb D
  assert.equal(colorCapo(byName("Open C")), 5);
  assert.equal(colorCapo(byName("Open E")), 9); // más allá de lo que prueba Cejilla
  // Todas las afinaciones con nombre caben en una sola cejilla: es lo que se midió.
  for (const t of TUNINGS) assert.notEqual(colorCapo(t.midis), null, `${t.name} no cabe en ninguna cejilla`);
  // Una que mete notas que la estándar no junta nunca: E F F# G Ab A.
  assert.equal(colorCapo([40, 41, 42, 43, 44, 45]), null);
  // Y la paleta de verdad cabe: lo que C, G y D al aire ponen sobre C Am F G
  // (D sobre C, G y D sobre Am, G y D sobre F, C sobre G) sale con la cejilla en 3.
  const atThree = new Set(capoSuggestions(parseProgression("C Am F G"), 7)
    .find(cp => cp.capo === 3).perChord.flatMap(pc => pc.extensions.map(e => e.as)));
  for (const c of ["Cadd9", "Am7", "Am11", "Fadd9", "F6", "Gsus4"]) assert.ok(atThree.has(c), `${c} no está en la cejilla 3`);
});

test("el arreglo de cejilla prefiere las digitaciones que dejan cuerdas al aire", () => {
  const best = capoArrangements(guitarDb, parseProgression("C Am F G"))[0];
  // La referencia: tocar la progresión tal cual, con la primera digitación de cada acorde.
  const asWritten = parseProgression("C Am F G")
    .reduce((n, c) => n + playablePositions(guitarDb, c.symbol)[0].frets.filter(f => f === 0).length, 0);
  assert.ok(best.open > asWritten, `el arreglo (${best.open}) no mejora lo obvio (${asWritten})`);
  assert.ok(best.still > 0, "algo tendrá que quedarse quieto entre acordes");
});

test("la cejilla busca también la intención de Rearmonizar: una línea que baja", () => {
  const prog = parseProgression("C Am F G");
  const descending = PRESETS.find(p => p.id === "descending");
  const arrangements = capoArrangements(guitarDb, prog, 7, descending);
  assert.ok(arrangements.length >= 5);
  // Ordenadas por coste: mismo preset y misma progresión, así que comparable.
  const costs = arrangements.map(a => a.cost);
  assert.deepEqual(costs, [...costs].sort((x, y) => x - y));
  const best = arrangements[0];
  assert.equal(best.preset, descending);
  // La voz de arriba baja por grados conjuntos, y se cuenta en lo que suena, no en la forma.
  assert.deepEqual(best.line, ["C", "B", "A", "G"]);
  assert.equal(best.conjunct, 3);
  assert.equal(best.leaps, 0);
  best.steps.forEach((s, i) => {
    assert.equal(s.topNote, best.line[i]);
    assert.equal(Chord.get(s.sounding).tonic, prog[i].tonic, "solo adornos, también con otra intención");
  });
});

test("cada intención saca su línea en casi todas las progresiones comunes", () => {
  // Lo que se midió al llevar Rearmonizar a la cejilla (2026-11-22), como suelo:
  // si el motor empeora, esto lo dice.
  const progs = ["C Am F G", "G D Em C", "Am F C G", "D A Bm G", "E B C#m A", "F G Am F G C F G",
    "C G Am Em F C F G", "Dm7 G7 Cmaj7", "Em C G D", "A E F#m D", "G Em C D", "C F G C", "Bb F Gm Eb", "E A B E"];
  const want = { descending: d => d < 0 && d >= -2, ascending: d => d > 0 && d <= 2, pedal: d => d === 0 };
  for (const [id, ok] of Object.entries(want)) {
    const preset = PRESETS.find(p => p.id === id);
    let perfect = 0;
    for (const text of progs) {
      const best = capoArrangements(guitarDb, parseProgression(text), 7, preset)[0];
      const tops = best.steps.map(s => s.top);
      if (tops.slice(1).every((t, i) => ok(t - tops[i]))) perfect++;
    }
    assert.ok(perfect >= 13, `${id}: línea perfecta en ${perfect} de ${progs.length}`);
  }
});

test("el mástil dibuja la cejilla y lo que solo pisa ella suena al aire", () => {
  // C6 detrás de una cejilla en el 5: la forma 3 2 0 0 0 0 cae en 8 7 5 5 5 5.
  const withCapo = fretboardSvg([8, 7, 5, 5, 5, 5], { capo: 5 });
  const withoutCapo = fretboardSvg([8, 7, 5, 5, 5, 5]);

  assert.match(withCapo, /class="capo"/, "falta la barra de la cejilla");
  assert.doesNotMatch(withoutCapo, /class="capo"/);

  // Las cuatro cuerdas que solo pisa la cejilla se dibujan como cuerdas al aire,
  // que es lo que hace que la forma se reconozca al venir de la pestaña de cejilla.
  assert.equal([...withCapo.matchAll(/class="note[^"]*\bopen\b/g)].length, 4);
  assert.equal([...withoutCapo.matchAll(/class="note[^"]*\bopen\b/g)].length, 0);

  // Detrás de la cejilla no se puede pisar nada, así que esas casillas no existen.
  const fretsOf = s => [...s.matchAll(/class="cell" data-string="0" data-fret="(\d+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(fretsOf(withCapo), [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(Math.min(...fretsOf(withoutCapo)), 0);
});

test("rootOf saca la fundamental tal como está escrita", () => {
  // Es lo que decide por qué lectura se abre un acorde en el mástil, así que
  // tiene que respetar la grafía: un Db no se abre como C#.
  assert.equal(rootOf("C6"), "C");
  assert.equal(rootOf("Bbmaj7"), "Bb");
  assert.equal(rootOf("F#m7/A"), "F#");
  assert.equal(rootOf("Db"), "Db");
  assert.equal(rootOf("xyz"), null);
});

// ── Catálogo ────────────────────────────────────────────────────────────────

// El catálogo son ficheros estáticos, así que aquí se le pone un servidor de
// mentira: lo que se prueba es qué pide y qué hace con lo que le llega.
const withCatalog = (files, fn) => async () => {
  const before = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    const path = new URL(url).pathname.split("/").filter(Boolean).slice(1).join("/");
    requested.push(path);
    return path in files
      ? { ok: true, status: 200, json: async () => files[path] }
      : { ok: false, status: 404 };
  };
  try {
    await fn(requested);
  } finally {
    globalThis.fetch = before;
  }
};

test("la firma de una progresión no depende del tono ni del color", () => {
  // Es lo que hace que preguntar por Am F C G encuentre también a quien la toca
  // en si menor, y a quien le pone séptimas.
  assert.equal(signature(["Am", "F", "C", "G7"]), signature(["Bm", "G", "D", "A"]));
  assert.equal(signature(["Am", "F", "C", "G7"]), signature(["Am7", "F6", "Cmaj7", "G"]));
  // Pero sí depende de lo que suena: un mayor donde había un menor es otra cosa.
  assert.notEqual(signature(["Am", "F", "C", "G"]), signature(["A", "F", "C", "G"]));
  // Y el bajo no cuenta: C/E es C tocado de otra manera.
  assert.equal(signature(["C", "F", "G"]), signature(["C/E", "F", "G/B"]));
  assert.equal(signature(["C", "Zzz", "G"]), null);
});

test("una progresión larga se pregunta por trozos, los de cuatro primero", () => {
  const vs = windows(["C", "Am", "F", "G", "Em"]);
  assert.deepEqual(vs.filter(v => v.length === 4).map(v => v.chords.join(" ")),
    ["C Am F G", "Am F G Em"]);
  assert.deepEqual(vs.filter(v => v.length === 3).map(v => v.from), [0, 1, 2]);
  // Con tres acordes justos no hay ventana de cuatro, y la de tres es la entera.
  assert.deepEqual(windows(["C", "Am", "F"]).map(v => v.length), [3]);
  assert.deepEqual(windows(["C", "Am"]), []);

  // Una progresión que da la vuelta pasa dos veces por las mismas ventanas, y
  // preguntar dos veces lo mismo daría dos veces la misma respuesta.
  const roundTrip = windows(["C", "G", "Am", "F", "C", "G", "Am", "F"]);
  assert.equal(new Set(roundTrip.map(v => v.signature)).size, roundTrip.length);
  assert.deepEqual(roundTrip.filter(v => v.length === 4).map(v => v.chords.join(" ")),
    ["C G Am F", "G Am F C", "Am F C G", "F C G Am"]);
});

test("de qué palabra tirar: el prefijo más largo que esté publicado", () => {
  const man = { the: 6000, wal: 40, wall: 12, wallf: 3 };
  assert.equal(shardFor("wallflower", man), "wallf");
  assert.equal(shardFor("wall", man), "wall");
  assert.equal(shardFor("walk", man), "wal");
  assert.equal(shardFor("the", man), "the");
  // Palabra más corta que los prefijos: valen los que empiecen por ella.
  assert.deepEqual(shardFor("wa", man), ["wal", "wall", "wallf"]);
  assert.equal(shardFor("zz", man), null);
});

test("buscar pide un solo trozo del índice y filtra con la consulta entera", withCatalog({
  "titulos.json": { hot: 3, cal: 2 },
  "titulos/cal.json": {
    a: ["Eagles", "Gipsy Kings"],
    f: [[1, "Hotel California", 0], [2, "Hotel California (Spanish Mix)", 1]],
  },
  "titulos/hot.json": { a: ["Otro"], f: [[3, "Hot Stuff", 0]] },
}, async requested => {
  const r = await search("hotel california");
  // Tira de "cal", que es el trozo más pequeño de los dos que valen.
  assert.ok(requested.includes("titulos/cal.json"));
  assert.ok(!requested.includes("titulos/hot.json"));
  // El título exacto va primero, y lo que no lleva las dos palabras no sale.
  assert.deepEqual(r.map(x => x.id), [1, 2]);
  assert.equal(r[0].artist, "Eagles");
  assert.deepEqual(await search("   "), []);
}));

test("las partes de una canción del catálogo se leen en castellano", withCatalog({
  "canciones/4.json": { 1000: [["verse_1, verse_2", "C Am F G"], ["chorus_1", "F G C"]] },
}, async () => {
  const parts = await song(1000);
  assert.deepEqual(parts.map(p => p.name), ["Estrofa, Estrofa 2", "Estribillo"]);
  assert.deepEqual(parts[0].chords, ["C", "Am", "F", "G"]);
  // Una canción que no está no es un error: es que no está.
  assert.equal(await song(1001), null);
}));

test("dónde suena devuelve cuántas la llevan y una muestra con nombre", withCatalog({
  [`progresiones/4/${fingerprint(signature(["C", "Am", "F", "G"]))}.json`]: {
    [signature(["C", "Am", "F", "G"])]: [24190, [[7, "Let It Be", "The Beatles"], [8, "Sin nadie", ""]]],
  },
}, async () => {
  const [v] = windows(["C", "Am", "F", "G"]);
  const r = await whereSounds(v);
  assert.equal(r.total, 24190);
  assert.deepEqual(r.songs.map(c => c.song), ["Let It Be", "Sin nadie"]);
  assert.equal(r.songs[1].artist, "");
  // La misma progresión en otro tono cae en el mismo sitio del índice.
  const [otra] = windows(["D", "Bm", "G", "A"]);
  assert.equal((await whereSounds(otra)).total, 24190);
}));

test("al puntuar un título se le quita la coletilla de la edición", () => {
  // Los títulos vienen de Spotify y arrastran cómo se publicó la pista. Sin
  // quitarla, cualquier versión que se llame exactamente igual le gana al original.
  assert.equal(withoutEdition("Let It Be - Remastered 2009"), "Let It Be");
  assert.equal(withoutEdition("Hotel California - Live; 1999 Remaster"), "Hotel California");
  assert.equal(withoutEdition("Wonderwall (Remastered)"), "Wonderwall");
  // Pero un título que lleva esas palabras de suyo se queda como está.
  assert.equal(withoutEdition("Live and Let Die"), "Live and Let Die");
  assert.equal(withoutEdition("Cover Me"), "Cover Me");
  assert.equal(withoutEdition("- Live"), "- Live"); // no se puede quedar en nada

  const ws = ["hotel", "california"];
  const original = [1, "Hotel California - 2013 Remaster", "Eagles"];
  const version = [2, "Hotel California", "Grupo Cualquiera"];
  // Con el original arriba del fichero —su intérprete está más transcrito— gana él.
  assert.ok(score(original, ws, 0) > score(version, ws, 0.9));
});

// ── progressions.json: la fuente del generador (hilo 10) ─────────────────

const corpus = createRequire(import.meta.url)("./progressions.json");

test("progressions.json trae firmas legibles, comunes y ordenadas", () => {
  assert.equal(corpus.version, 1);
  for (const n of [4, 3]) {
    const rows = corpus.lengths[n];
    assert.ok(rows.length > 1000, `pocas firmas de ${n}`);
    for (const [sig, total] of rows) {
      const parts = sig.split(".");
      assert.equal(parts.length, n, sig);
      assert.match(parts[0], /^0[Mmdas5]$/, `la primera va sobre sí misma: ${sig}`);
      for (const p of parts) assert.match(p, /^(1[01]|[0-9])[Mmdas5]$/, sig);
      assert.ok(total >= corpus.minSongs, `${sig} con ${total}`);
    }
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1][1] >= rows[i][1], `desorden en ${n} en ${i}`);
  }
  // La firma del tomo y la de aquí son la misma: si cambia una, cambian las dos.
  assert.equal(signature(["C", "G", "Am", "F"]), "0M.7M.9m.5M");
  assert.ok(corpus.lengths[4].some(([s]) => s === "0M.7M.9m.5M"), "I V vi IV tendría que ser común");
});

// ── suggest.js: una progresión común para empezar ────────────────────────

import { canonical, realize, roman, weight, moves, related, propose, MINORS } from "./progressions.js";

test("las rotaciones de un bucle tienen la misma forma canónica", () => {
  const rots = ["0M.9m.5M.7M", "0m.8M.10M.3M", "0M.2M.7M.4m", "0M.5M.2m.10M"]; // C Am F G, Am F G C, F G C Am, G C Am F
  assert.equal(new Set(rots.map(canonical)).size, 1);
  assert.notEqual(canonical("0M.9m.5M.7M"), canonical("0M.7M.9m.5M")); // I vi IV V no es I V vi IV
});

test("realizar una firma en un tono escribe con la grafía del tono", () => {
  const G = KEYS.indexOf("G"), E = KEYS.indexOf("E");
  assert.deepEqual(realize("0M.7M.9m.5M", G), ["G", "D", "Em", "C"]);
  assert.deepEqual(realize("0M.4m.9m.5M", E), ["E", "G#m", "C#m", "A"]); // no Abm ni Dbm
  // I ♭VII IV I no existe para la app: lo lee como V IV I V, y la realización va con ella.
  assert.deepEqual(realize("0M.10M.5M.0M", G), ["D", "C", "G", "D"]);
  // I ♭VI ♭VII I tampoco: en Sol se lee VI IV V VI (la mediante cromática), y así lo dirá la columna.
  assert.deepEqual(realize("0M.8M.10M.0M", G), ["E", "C", "D", "E"]);
  assert.equal(detectKey(parseProgression("E C D E")), G);
  // I V I V: detectKey desempata hacia el primer acorde, así que en Sol es G D G D y se lee en Sol.
  assert.deepEqual(realize("0M.7M.0M.7M", G), ["G", "D", "G", "D"]);
  assert.equal(detectKey(parseProgression("G D G D")), G);
  assert.equal(detectKey(parseProgression("G C G C")), G);
  // Un bucle eólico se realiza en el relativo mayor pedido, no se descarta.
  assert.deepEqual(realize("0m.8M.10M.0m", G), ["Em", "C", "D", "Em"]);
});

test("en menor, el i arranca y la lectura sigue siendo la del relativo mayor", () => {
  const G = KEYS.indexOf("G"), C = KEYS.indexOf("C");
  assert.equal(MINORS[G], "Em");
  assert.deepEqual(realize("0m.8M.10M.0m", G, true), ["Em", "C", "D", "Em"]);
  // Em Bm Em Bm empata Sol con Re: el desempate va al relativo mayor del primer acorde.
  assert.deepEqual(realize("0m.7m.0m.7m", G, true), ["Em", "Bm", "Em", "Bm"]);
  assert.equal(detectKey(parseProgression("Em Bm Em Bm")), G);
  assert.equal(detectKey(parseProgression("Dm Am Dm Am")), KEYS.indexOf("F"));
  // Em A Em A es dórico y la app lo lee en Re: en menor no se inventa una lectura.
  assert.equal(realize("0m.5M.0m.5M", G, true), null);
  // Una firma que no arranca en el i no vale en menor, salvo para otra parte, donde basta con que esté.
  assert.equal(realize("0M.7M.9m.5M", C, true), null);
  assert.deepEqual(realize("0M.7M.9m.5M", C, true, false), ["C", "G", "Am", "F"]);
});

test("los grados romanos dicen qué es la progresión", () => {
  const G = KEYS.indexOf("G");
  assert.equal(roman(["G", "D", "Em", "C"], G), "I V vi IV");
  assert.equal(roman(["G", "F", "C", "Dsus2"], G), "I ♭VII IV Vsus2");
  assert.equal(roman(["Em", "F#dim", "G", "Baug"], G), "vi vii° I III+");
  assert.equal(roman(["Em", "C", "D", "Em"], G, true), "i VI VII i");
  assert.equal(roman(["Am", "F", "C", "G"], KEYS.indexOf("C"), true), "i VI III VII");
});

test("una firma con una sola fundamental no es una progresión", () => {
  assert.equal(moves("0M.0M.0M.0s"), false); // G G7 G Gsus4
  assert.equal(moves("0M.0s.0M.0s"), false); // G Gsus2 G Gsus2
  assert.equal(moves("0M.7M.0M.7M"), true);
  assert.ok(corpus.lengths[4].some(([s]) => !moves(s)), "el tomo las trae, y por eso hay filtro");
});

test("el mando de rareza va de pesar lo que lleva a pesar igual", () => {
  assert.equal(weight(1000, 0), 1000);
  assert.equal(weight(1000, 1), 1);
  assert.ok(weight(1000, 0.5) > weight(10, 0.5));
});

test("otra parte comparte acordes, arranca en otro y no es el mismo bucle girado", () => {
  const verse = ["G", "D", "Em", "C"];
  assert.ok(related(["C", "D", "G", "Em"], verse));          // arranca en el IV con los mismos acordes
  assert.ok(related(["C", "G", "D", "Em"], verse) === false); // parece otra y es la misma girada
  assert.ok(related(["Em", "C", "G", "D"], verse) === false); // el mismo bucle girado
  assert.ok(related(["G", "Bm", "C", "D"], verse) === false); // arranca donde la estrofa
  assert.ok(related(["Am", "Bm", "F#m", "Bm"], verse) === false); // no comparte nada
  assert.ok(related(["C", "D", "Em", "Em"], ["Gmaj7", "Dsus4", "Em7", "Cadd9"])); // el color no cuenta
});

test("propose devuelve bucles distintos en el tono, cribados por resonancia", () => {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const G = KEYS.indexOf("G");
  const out = propose(guitarDb, corpus, { key: G, length: 4, rare: 0.25, random });
  assert.ok(out.length >= 4 && out.length <= 6, `${out.length} sugerencias`);
  for (const s of out) {
    assert.equal(s.chords.length, 4);
    assert.ok(new Set(s.chords.map(c => c.replace(/[^A-G#b].*$/, ""))).size > 1, `un solo acorde: ${s.chords}`);
    assert.ok(s.total >= corpus.minSongs);
    assert.ok(s.open !== null && s.open >= 0);
  }
  for (let i = 1; i < out.length; i++) assert.ok(out[i - 1].open >= out[i].open, "sin ordenar");
  // En menor: todas arrancan en el i y se leen en el relativo mayor.
  const minor = propose(guitarDb, corpus, { key: G, minor: true, random });
  assert.ok(minor.length >= 3, `${minor.length} en menor`);
  for (const s of minor) {
    assert.equal(s.chords[0], "Em", s.chords.join(" "));
    assert.match(s.roman, /^i /);
    assert.equal(detectKey(parseProgression(s.chords.join(" "))), G);
  }
  // Otra parte: todas emparentadas con la que hay.
  const verse = ["G", "D", "Em", "C"];
  const parts = propose(guitarDb, corpus, { key: G, from: verse, random });
  assert.ok(parts.length >= 3, `${parts.length} otras partes`);
  for (const s of parts) assert.ok(related(s.chords, verse), `no emparentada: ${s.chords}`);
  // Sin BD no hay criba y manda la frecuencia.
  const plain = propose(null, corpus, { key: G, random });
  for (let i = 1; i < plain.length; i++) assert.ok(plain[i - 1].total >= plain[i].total);
  assert.ok(plain.every(s => s.open === null));
});


// ── continuity.js: el mapa de voces ───────────────────────────────────────

import { voicesOf, voiceLines, drones } from "./continuity.js";

test("un drone es una cuerda al aire en todos los acordes, y suena con su afinación y su cejilla", () => {
  const std = TUNINGS[0].midis;
  const steps = [[-1, 0, 2, 2, 1, 0], [0, 2, 2, 1, 0, 0]].map(frets => ({ frets })); // Am → E
  // La 5ª está al aire en Am pero no en E; la 1ª, en los dos. Una cuerda muda no es un drone.
  assert.deepEqual(drones(steps, std), [{ string: "1ª", note: "E" }]);
  assert.deepEqual(drones(steps, std, 2), [{ string: "1ª", note: "F#" }]);
  const openG = TUNINGS.find(t => t.name === "Open G").midis;
  assert.deepEqual(drones([{ frets: [0, 0, 0, 0, 0, 0] }], openG).map(d => d.note), ["D", "G", "D", "G", "B", "D"]);
});

test("pairVoices dice también qué voz va con cuál", () => {
  const p = pairVoices([48, 52, 55, 60, 64], [45, 52, 57, 60, 64]); // C abierto → Am abierto
  assert.deepEqual(p.pairs, [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]]);
  assert.equal(p.held, 3);
  assert.equal(p.moved, 5);
  const q = pairVoices([60, 64, 67], [60, 67]); // una voz desaparece
  assert.equal(q.structural, 1);
  assert.deepEqual(q.pairs, [[0, 0], [2, 1]]);
});

test("las voces salen de los trastes, con su cuerda, y la cejilla y la afinación cuentan", () => {
  const std = TUNINGS[0].midis;
  assert.deepEqual(voicesOf([-1, 3, 2, 0, 1, 0], std).map(v => v.midi), [48, 52, 55, 60, 64]);
  assert.deepEqual(voicesOf([0, 0, 0, 0, 0, 0], std, 2).map(v => v.midi), std.map(m => m + 2));
  assert.equal(voicesOf([-1, 3, 2, 0, 1, 0], std)[4].string, 5); // la E aguda es la 1ª
  assert.ok(voicesOf([-1, 3, 2, 0, 1, 0], std)[4].open);
});

test("el mapa de voces sigue cada nota de acorde en acorde", () => {
  const std = TUNINGS[0].midis;
  const C = [-1, 3, 2, 0, 1, 0], Am = [-1, 0, 2, 2, 1, 0], F = [1, 3, 3, 2, 1, 1], G = [3, 2, 0, 0, 0, 3];
  const map = voiceLines([C, Am, F, G].map(frets => ({ frets })), std);
  const top = map.lines[0]; // la más aguda: la 1ª al aire, que en F y G se pisa
  assert.deepEqual(top.cells.map(c => c && c.note), ["E", "E", "F", "G"]);
  assert.deepEqual(top.cells.map(c => c && c.delta), [null, 0, 1, 2]);
  assert.ok(top.cells[1].still && top.cells[1].open, "la E se queda al aire sin tocarla");
  // La C de la 2ª cuerda dura tres acordes (C, Am, F) y en G baja a B.
  const cLine = map.lines.find(l => l.cells[0]?.note === "C" && l.cells[0].string === 4);
  assert.deepEqual(cLine.cells.map(c => c && c.note), ["C", "C", "C", "B"]);
  assert.ok(cLine.cells[2].still);
  assert.equal(cLine.cells[3].delta, -1);
  assert.equal(map.transitions.length, 3);
  assert.equal(map.transitions[0].held, 3);
  assert.equal(map.transitions[0].common, 2); // C y E
  assert.ok(map.runs.some(r => r.note === "C" && r.length === 3));
  assert.equal(map.runs[0].length, 3, "la racha más larga va primero");
  // F abre una voz nueva (el bajo de la cejilla): una línea que empieza en la tercera columna.
  assert.ok(map.lines.some(l => !l.cells[0] && !l.cells[1] && l.cells[2]));
});

test("una voz que entra ocupa la fila que quedó libre en vez de abrir otra", () => {
  // Psycho Killer con cejilla 5: el bajo entra y sale en cada acorde (F · E F · E F…).
  // Antes eran trece filas en escalera, la mayoría de una sola nota.
  const Fadd9 = [-1, 3, 0, 0, 3, 0], Gsus2 = [-1, -1, 0, 2, 3, 0], Am7 = [0, 2, 0, 0, 0, 0], C6 = [3, 2, 0, 0, 0, 0];
  const frets = [Fadd9, Gsus2, Am7, Fadd9, Gsus2, C6, Fadd9, Gsus2, Am7, Fadd9, Gsus2, C6, Fadd9, Gsus2];
  const map = voiceLines(frets.map(f => ({ frets: f })), TUNINGS[0].midis, 5);
  assert.equal(map.lines.length, 6);
  const bass = map.lines[4].cells.map(c => c && c.note);
  assert.deepEqual(bass, ["F", null, "E", "F", null, "E", "F", null, "E", "F", null, "E", "F", null]);
  assert.equal(map.lines[4].cells[2].delta, null, "tras el hueco es otra voz que entra, no un movimiento");
});

test("las filas del mapa no cruzan voces en ninguna columna", () => {
  for (const text of ["F G Am F G C F G Am F G C F G", "C G Am Em F C F G", "D Bm G A", "C E7 Am C7 F Fm C G7", "Em C G D Em C G D"]) {
    const p = parseProgression(text);
    const arrangements = [
      ...capoArrangements(guitarDb, p).map(a => [a.steps, a.capo]),
      ...reharmonizations(guitarDb, p).filter(v => v.steps).map(v => [v.steps, 0]),
    ];
    for (const [steps, capo] of arrangements) {
      const map = voiceLines(steps, TUNINGS[0].midis, capo);
      steps.forEach((_, k) => {
        const col = map.lines.map(l => l.cells[k]).filter(Boolean).map(c => c.midi);
        assert.ok(col.every((m, i) => !i || m <= col[i - 1]), `${text}, acorde ${k + 1}: ${col.join(" ")}`);
      });
    }
  }
});

test("una nota que dura toda la progresión es un pedal, y las rachas se cortan donde la voz se va", () => {
  const std = TUNINGS[0].midis;
  const steps = [[-1, -1, 2, 2, 0, 0], [-1, -1, 0, 2, 0, 0], [-1, -1, 2, 0, 0, 0]].map(frets => ({ frets })); // 1ª y 2ª al aire siempre
  const map = voiceLines(steps, std);
  const whole = map.runs.filter(r => r.length === 3).map(r => r.note);
  assert.deepEqual(whole, ["E", "B"]);
  assert.ok(map.lines.slice(0, 2).every(l => l.cells.slice(1).every(c => c && c.still)), "ni se tocan");
});

// ── Melodía ─────────────────────────────────────────────────────────────────

const STANDARD = TUNINGS[0].midis;
const lineOf = text => ({ notes: parseNotes(text) });
const namesOf = line => line.notes.map(n => n.name).join(" ");

test("melodía: una nota escrita conserva su altura real y su grafía", () => {
  assert.deepEqual(parseNotes("D4, F#4 A4 | C5").map(n => n.midi), [62, 66, 69, 72]);
  assert.equal(parseNote("db4").name, "Db4");
  assert.equal(parseNote("db4").midi, parseNote("C#4").midi);
  assert.equal(parseNote("bb3").midi, 58, "la primera b es la nota");
  assert.equal(parseNote("E♭5").name, "Eb5");
  assert.equal(parseNote("Cb4").midi, 59, "la octava es la de la letra");
  assert.deepEqual(STANDARD.map(pitchName), ["E2", "A2", "D3", "G3", "B3", "E4"]);
  assert.throws(() => parseNote("D"), /octava/);
  assert.throws(() => parseNote("H4"), /No entiendo/);
  assert.throws(() => parseNotes("D4 Am"), /No entiendo/);
});

test("melodía: positionsOf da todos los sitios de la misma altura, y ninguno si no llega", () => {
  const all = positionsOf(64);
  assert.deepEqual(all[0], { string: 5, fret: 0 });
  assert.equal(all.length, 4, "E4 en 1ª, 2ª, 3ª y 4ª; en la 5ª sería el 19");
  for (const p of all) assert.equal(STANDARD[p.string] + p.fret, 64);
  assert.deepEqual(positionsOf(100), []);
});

test("melodía: añadir, insertar, quitar y mover no tocan la línea de partida", () => {
  const line = lineOf("D4 F#4 A4");
  assert.equal(namesOf(insertNotes(line, parseNotes("C5"))), "D4 F#4 A4 C5");
  assert.equal(namesOf(insertNotes(line, parseNotes("E4"), 1)), "D4 E4 F#4 A4");
  assert.equal(namesOf(removeNote(line, 1)), "D4 A4");
  assert.equal(namesOf(moveNote(line, 0, 2)), "F#4 A4 D4");
  assert.equal(namesOf(moveNote(line, 2, 0)), "A4 D4 F#4");
  assert.equal(moveNote(line, 0, -1), line);
  assert.equal(namesOf(line), "D4 F#4 A4");
});

test("melodía: cambiar la altura conserva la duración y suelta la posición vieja", () => {
  const position = { string: 4, fret: 2 };
  const line = setDuration({ notes: [makeNote(61, { position })] }, 0, 2);
  const moved = setPitch(line, 0, parseNote("E4")).notes[0];
  assert.deepEqual([moved.midi, moved.duration, moved.position], [64, 2, null]);
  const respelled = setPitch(line, 0, parseNote("Db4")).notes[0];
  assert.deepEqual([respelled.name, respelled.position], ["Db4", position]);
});

test("melodía: subir un semitono sigue en la misma cuerda mientras quepa", () => {
  const line = { notes: [makeNote(64, { position: { string: 5, fret: 0 } })] };
  assert.deepEqual(shiftNote(line, 0, 1, STANDARD).notes[0].position, { string: 5, fret: 1 });
  const below = shiftNote(line, 0, -1, STANDARD).notes[0];
  assert.deepEqual([below.name, below.position], ["Eb4", null]);
  assert.equal(shiftNote({ notes: [makeNote(127)] }, 0, 1, STANDARD).notes[0].midi, 127);
});

test("melodía: la posición solo vale en la afinación donde da esa altura", () => {
  const note = makeNote(64, { position: { string: 5, fret: 0 } });
  assert.ok(placedAt(note, STANDARD));
  assert.equal(placedAt(note, TUNINGS.find(t => t.id === "openg").midis), null);
});

test("melodía: el inicio de cada nota se deduce, y se deja de saber sin duración", () => {
  let line = lineOf("D4 E4 F4 G4");
  assert.deepEqual(timeline(line).map(n => n.start), [0, null, null, null]);
  line = setDuration(setDuration(line, 0, 1.5), 1, 0.5);
  assert.deepEqual(timeline(line).map(n => n.start), [0, 1.5, 2, null]);
});

test("melodía: la pieza sobrevive a guardarla, con sus voces separadas", () => {
  const box = new Map();
  const storage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  assert.deepEqual(readPiece(storage), emptyPiece());
  const piece = {
    ...emptyPiece(),
    melody: { notes: [makeNote(100, { duration: 1 }), makeNote(64, { position: { string: 5, fret: 0 } })] },
    bass: lineOf("D2 A1"),
    key: { tonic: "D", mode: null },
    chords: [{ symbol: "Dm7", duration: null }],
  };
  writePiece(piece, storage);
  assert.deepEqual(readPiece(storage), piece);
  box.set(MELODY_KEY, "{roto");
  assert.deepEqual(readPiece(storage), emptyPiece());
  assert.throws(() => writePiece(piece, { setItem() { throw new Error(); } }), /no ha dejado guardar/);
});

test("melodía: leer deja fuera lo que no se entiende y repara el nombre", () => {
  const raw = { version: 1, melody: { notes: [{ midi: 62, name: "X9", position: { string: 9, fret: 0 }, duration: -1 }, { midi: "a" }] }, chords: [{ symbol: "nada" }] };
  assert.deepEqual(parsePiece(JSON.stringify(raw)), { ...emptyPiece(), melody: { notes: [makeNote(62)] } });
  assert.deepEqual(emptyLine(), { notes: [] });
});

test("melodía: el mástil admite varias marcas en la misma cuerda", () => {
  const svg = fretboardSvg([], { marks: [{ string: 5, fret: 0, cls: "placed", tag: "1" }, { string: 5, fret: 3, cls: "ghost" }] });
  assert.equal(svg.match(/class="note"/g).length, 2);
  assert.equal(svg.match(/class="tag"/g).length, 1);
});

// ── Armonizar una melodía ───────────────────────────────────────────────────

const D_MAJOR = { tonic: 2, mode: "major" };
const approach = id => ({ ...DEFAULTS, ...APPROACHES.find(a => a.id === id).w });
const fragmentOf = text => fragmentsOf(lineOf(text))[0];
const insideD = v => [...v.pcs].every(c => [2, 4, 6, 7, 9, 11, 1].includes(c));
const average = (list, f) => list.reduce((n, x) => n + f(x), 0) / list.length;

test("armonizar: el papel de cada nota sale de sus vecinas", () => {
  assert.deepEqual(rolesOf(parseNotes("C4 D4 E4 D4 E4 A4 G4")),
    ["structural", "passing", "neighbor", "structural", "structural", "appoggiatura", "resolution"]);
  // Una nota larga entre cortas no es de paso.
  const long = setDuration(setDuration(setDuration(lineOf("C4 D4 E4"), 0, 1), 1, 2), 2, 1);
  assert.equal(rolesOf(long.notes)[1], "structural");
});

test("armonizar: las notas de paso comparten acorde, salvo que se diga otra cosa", () => {
  const line = lineOf("C4 D4 E4 G4");
  const groups = l => fragmentsOf(l).map(f => f.notes.map(n => n.name).join(" "));
  assert.deepEqual(groups(line), ["C4 D4", "E4", "G4"]);
  assert.deepEqual(groups(setChange(line, 1, true)), ["C4", "D4", "E4", "G4"]);
  assert.deepEqual(groups(setChange(line, 2, false)), ["C4 D4 E4", "G4"]);
  assert.equal(fragmentsOf(line, { everyNote: true }).length, 4);
  // Insertar algo antes no cambia la identidad de lo que ya había.
  const ids = l => fragmentsOf(l, { everyNote: true }).map(f => f.id);
  assert.deepEqual(ids(insertNotes(line, parseNotes("B3"), 0)).slice(1), ids(line));
  assert.equal(new Set(ids(lineOf("C4 C4 C4"))).size, 3);
});

test("armonizar: sin centro tonal se deduce, y se dice de dónde", () => {
  const piece = { ...emptyPiece(), melody: lineOf("D4 F#4 A4 C#5 D5") };
  assert.deepEqual(keyOf(piece), { ...D_MAJOR, source: "melody" });
  assert.deepEqual(keyOf({ ...piece, key: { tonic: "A", mode: "minor" } }), { tonic: 9, mode: "minor", source: "given" });
  assert.deepEqual(keyOf({ ...piece, key: { tonic: "D", mode: null } }), { ...D_MAJOR, source: "mode" });
  assert.equal(keyOf({ ...piece, chords: [{ symbol: "G" }, { symbol: "C" }, { symbol: "D7" }] }).tonic, 7);
});

test("armonizar: D en la melodía sobre F#-A-C# es Dmaj7 entre los dos", () => {
  const d = describe("F#m", [-1, -1, 4, 2, 2, -1], fragmentOf("D5"), STANDARD);
  assert.deepEqual(d.guitar, ["F#", "A", "C#"]);
  assert.equal(d.joint, "Dmaj7/F#");
  assert.deepEqual(d.facts.relations.map(r => r.degree), ["3ª mayor", "5ª justa", "7ª mayor"]);
});

test("armonizar: tonal entiende todas las estructuras del repertorio", () => {
  assert.equal(ALL.length, 12 * 29);
  for (const s of ALL) assert.ok(s.chromas.length >= 2 && s.chromas.every(Number.isInteger) && s.chromas[0] === s.root, s.symbol);
});

test("armonizar: la melodía no tiene que estar en el acorde", () => {
  for (const id of ["diatonic", "color", "open", "free"]) {
    const list = proposeFor(fragmentOf("D4"), D_MAJOR, approach(id), STANDARD, {}, 12);
    assert.ok(list.some(c => !c.structure.chromas.includes(2)), id);
  }
  const names = candidates(fragmentOf("D5"), D_MAJOR, approach("diatonic"), STANDARD).map(c => c.structure.symbol);
  for (const s of ["D", "Bm", "G", "F#m"]) assert.ok(names.includes(s), s);
  const fsharp = candidates(fragmentOf("D4"), D_MAJOR, approach("diatonic"), STANDARD).find(c => c.structure.symbol === "F#m");
  assert.ok(fsharp.voicings.some(v => v.pcs.size === 3), "con su C#, que es lo que hace el Dmaj7");
});

test("armonizar: la sonoridad distingue roce, color y consonancia por la distancia real", () => {
  const kinds = (melody, midis) => sonority(melody, midis).relations.map(r => r.kind);
  assert.deepEqual(kinds(64, [63, 65, 51]), ["rub", "rub", "rub"], "semitono y novena menor");
  assert.deepEqual(kinds(64, [53, 62, 58]), ["color", "color", "color"], "7ª mayor, tono y tritono");
  assert.deepEqual(kinds(64, [60, 57, 52]), ["consonant", "consonant", "double"]);
  assert.deepEqual(kinds(79, [42]), ["color"], "a tres octavas ya no roza");
  assert.equal(sonority(64, [64, 67]).unison, true);
  assert.equal(sonority(64, [64, 67]).above, 1);
});

test("armonizar: las propuestas son tocables y distintas entre sí", () => {
  for (const { midis } of [TUNINGS[0], TUNINGS.find(t => t.id === "dadgad")]) {
    const list = proposeFor(fragmentOf("D4"), D_MAJOR, approach("color"), midis);
    assert.equal(list.length, 6);
    assert.equal(new Set(list.map(c => [...c.voicings[0].pcs].sort().join())).size, 6, "ninguna repite notas");
    assert.ok(new Set(list.map(c => c.structure.root)).size >= 3, "ni son todas de la misma fundamental");
    for (const c of list) for (const v of c.voicings) {
      assert.ok(v.midis.length >= 3);
      for (const m of v.midis) assert.ok(c.structure.chromas.includes(m % 12), `${c.structure.symbol} ${v.frets}`);
      const fretted = v.frets.filter(f => f > 0);
      assert.ok(!fretted.length || Math.max(...fretted) - Math.min(...fretted) < 4);
    }
  }
});

test("armonizar: cada mando mueve lo que dice", () => {
  const f = fragmentOf("D4");
  const first = opt => proposeFor(f, D_MAJOR, { ...approach("diatonic"), ...opt }, STANDARD);
  assert.ok(first({ freedom: 0 }).every(c => insideD(c.voicings[0])), "sin libertad, todo del tono");
  assert.ok(first({ freedom: 1 }).filter(c => !insideD(c.voicings[0])).length >= 4, "con libertad, sale");
  const color = opt => average(first(opt), c => c.structure.color);
  assert.ok(color({ tension: 0.9 }) > color({ tension: 0 }) + 1);
  const open = opt => average(first(opt), c => c.voicings[0].open);
  assert.ok(open({ ring: 1 }) > open({ ring: 0 }) + 1);
  const size = opt => average(first(opt), c => c.voicings[0].midis.length);
  assert.ok(size({ density: 6 }) > size({ density: 3 }) + 1);
  const height = opt => average(first(opt), c => c.voicings[0].mean);
  assert.ok(height({ register: "high" }) > height({ register: "low" }) + 8);
});

test("armonizar: el vecino elegido cuenta", () => {
  const f = fragmentOf("A4");
  const alone = proposeFor(f, D_MAJOR, DEFAULTS, STANDARD)[0];
  const prev = alone.voicings[0];
  assert.notEqual(proposeFor(f, D_MAJOR, DEFAULTS, STANDARD, { prev })[0].structure.symbol, alone.structure.symbol, "no repite el de al lado");
});

test("armonizar: los recorridos cubren la melodía y no son el mismo", () => {
  const fragments = fragmentsOf(lineOf("D4 F#4 A4 C#5 B4 A4"));
  const paths = APPROACHES.map(a => pathFor(fragments, D_MAJOR, approach(a.id), STANDARD));
  for (const path of paths) {
    assert.equal(path.length, fragments.length);
    path.slice(1).forEach((v, i) => assert.ok(v.symbol !== path[i].symbol || path.length > 2));
  }
  assert.equal(new Set(paths.map(path => path.map(v => v.symbol).join())).size, APPROACHES.length);
  assert.deepEqual(pathFor([], D_MAJOR, DEFAULTS, STANDARD), []);
});

test("armonizar: retocado a mano se llama como lo que suena", () => {
  const d = describe(null, [-1, 3, 2, 0, 1, 0], fragmentOf("D5"), STANDARD);
  assert.equal(d.symbol, "C");
  assert.equal(d.joint, "Cadd9");
  assert.equal(describe(null, [-1, -1, -1, -1, -1, -1], fragmentOf("D5"), STANDARD), null);
  assert.equal(spell(new Set([0, 4, 7, 8])), "(b6)", "G(b6) y no Gb6");
});

test("armonizar: lo elegido se guarda aparte y se lee con cuidado", () => {
  const box = new Map();
  const storage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  const bm = { symbol: "Bm7", under: null, frets: [-1, 2, 0, 2, 0, -1], tuning: STANDARD, seats: [4, 3, 2, 1], locked: [2], shift: null };
  const harmony = { opt: { ...DEFAULTS, freedom: 0.3 }, choices: { "62#1": bm }, base: { "62#1": { ...bm, locked: [] } }, versions: [{ name: "Una", steps: [bm] }], lead: { plans: [] }, explore: { profile: "free" } };
  writeHarmony(harmony, storage);
  assert.deepEqual(readHarmony(storage), harmony);
  assert.deepEqual(parseHarmony('{"opt":{"freedom":9,"register":"x"},"choices":{"a":{"frets":[1]}}}'), { opt: DEFAULTS, choices: {}, base: {}, versions: [], lead: {}, explore: {} });
  // Lo guardado en la fase 2 no traía voces: se sigue leyendo.
  const old = JSON.stringify({ opt: DEFAULTS, choices: { x: { symbol: "C", frets: [-1, 3, 2, 0, 1, 0], tuning: STANDARD } } });
  assert.deepEqual(parseHarmony(old).choices.x, { symbol: "C", under: null, frets: [-1, 3, 2, 0, 1, 0], tuning: STANDARD, seats: null, locked: [], shift: null });
  assert.deepEqual(readHarmony({ getItem: () => "{roto" }), { opt: DEFAULTS, choices: {}, base: {}, versions: [], lead: {}, explore: {} });
});

// ── Conducir las voces ──────────────────────────────────────────────────────

const A_MINOR = { tonic: 9, mode: "minor" };
const stepsOf = (...frets) => frets.map(f => ({ symbol: null, frets: f }));
const lineNames = (steps, v) => linesOf(steps, STANDARD).lines[v].map(c => (c ? pitchName(c.midi) : "-")).join(" ");
// Una armonización de verdad para conducir: seis fragmentos, cuatro voces.
const SCENE = (() => {
  const fragments = fragmentsOf(lineOf("A4 C5 B4 G4 E4 A4"), { everyNote: true });
  const opt = approach("color");
  const steps = pathFor(fragments, A_MINOR, opt, STANDARD).map(v => ({ symbol: v.symbol, frets: v.frets }));
  return { fragments, opt, steps, tuning: STANDARD, melody: fragments.map(f => f.main.midi) };
})();
const plansOf = (...types) => types.map(t => (typeof t === "string" ? makePlan(t) : t));

test("voces: altura, sitio e identidad son tres cosas distintas", () => {
  // La E4 pasa de la 1ª al aire a la 2ª en el quinto traste: misma voz, misma altura, otro sitio.
  const steps = stepsOf([-1, -1, -1, 0, 1, 0], [-1, -1, -1, 0, 5, 3]);
  const same = steps.with(1, { ...steps[1], seats: [4, 5, 3] });
  const top = linesOf([{ ...steps[0], seats: [5, 4, 3] }, same[1]], STANDARD).lines[0];
  assert.deepEqual([top[1].delta, top[1].sameString, top[1].still], [0, false, false]);
  // Y la misma pareja de notas se puede leer sin cruce: entonces la de arriba sube.
  const other = linesOf([steps[0], { ...steps[1], seats: [5, 4, 3] }], STANDARD).lines[0];
  assert.deepEqual([other[1].delta, other[1].sameString, other[1].still], [3, true, false]);
});

test("voces: una voz que calla vuelve siendo ella", () => {
  const steps = stepsOf([-1, 3, 2, 0, 1, -1], [-1, 3, -1, 0, 1, -1], [-1, 3, 2, 0, 1, -1]);
  const { n, lines } = linesOf(steps, STANDARD);
  assert.equal(n, 4);
  assert.equal(lineNames(steps, 2), "E3 - E3");
  assert.equal(lines[2][2].gap, true);
  assert.equal(lineNames(steps, 3), "C3 C3 C3");
});

test("voces: el reparto guardado manda mientras valga, y el resto se recompone", () => {
  const steps = stepsOf([-1, 3, 2, 0, 1, -1], [-1, 0, 2, 2, 1, -1], [-1, 3, 2, 0, 1, -1]);
  const swapped = swapVoices(steps, 1, 1, 2, STANDARD);
  assert.deepEqual(swapped.map(s => s.frets), steps.map(s => s.frets), "no cambia ni una nota");
  assert.equal(lineNames(swapped, 1), "G3 E3 E3");
  assert.equal(linesOf(swapped, STANDARD).lines[1][1].crossed, true);
  // Si los trastes ya no son los que decía el reparto, se deduce otro.
  const stale = [steps[0], { frets: [-1, -1, 2, 2, 1, 0], seats: [4, 3, 2, 1] }];
  assert.deepEqual([...seatsOf(stale, STANDARD).seats[1]].sort(), [2, 3, 4, 5]);
  assert.deepEqual(seatsOf([], STANDARD), { n: 0, seats: [] });
});

test("voces: contrario, oblicuo, paralelo, y tensiones que se resuelven", () => {
  assert.deepEqual([motion(2, -1), motion(0, 3), motion(2, 2), motion(2, 1), motion(0, 0)], ["contrary", "oblique", "parallel", "similar", "still"]);
  // F3 contra B4 es un tritono, y baja a E3 cuando la melodía va a C5: sexta menor.
  const steps = stepsOf([-1, -1, 3, 0, 0, -1], [-1, -1, 2, 0, 1, -1]);
  const rel = against(linesOf(steps, STANDARD).lines[2], [71, 72]);
  assert.deepEqual([rel[0].kind, rel[0].resolves, rel[1].motion], ["color", true, "contrary"]);
});

test("voces: cada comportamiento hace lo que dice", () => {
  const lead = (...plans) => conduct({ ...SCENE, plans: plansOf(...plans) }).steps;
  const deltas = (steps, v) => linesOf(steps, STANDARD).lines[v].slice(1).map(c => c.delta);

  assert.deepEqual(deltas(lead("common", "common", makePlan("chromatic", { dir: -1 }), "common"), 2), [-1, -1, -1, -1, -1]);
  const up = deltas(lead("common", makePlan("chromatic", { dir: 1 }), "common", "common"), 1);
  assert.ok(up.filter(d => d === 1).length >= 4, up.join());

  const melody = SCENE.melody.slice(1).map((m, i) => m - SCENE.melody[i]);
  const contrary = deltas(lead("contrary", "minimal", "minimal", "minimal"), 0);
  assert.ok(contrary.filter((d, i) => Math.sign(d) === -Math.sign(melody[i])).length >= 4, contrary.join());

  // Contraria a otra voz de la guitarra, no a la melodía.
  const duo = lead(makePlan("contrary", { ref: 3 }), "common", "common", "step");
  const [a, b] = [deltas(duo, 0), deltas(duo, 3)];
  assert.ok(a.every((d, i) => Math.sign(d) * Math.sign(b[i]) <= 0), `${a} / ${b}`);

  const oblique = deltas(lead("minimal", "oblique", "minimal", "minimal"), 1);
  assert.ok(oblique.filter(d => d === 0).length >= 4, oblique.join());

  const total = steps => report(steps, STANDARD, SCENE.melody).music.moved;
  assert.ok(total(lead("minimal", "minimal", "minimal", "minimal")) <= total(SCENE.steps));
  assert.deepEqual(Object.keys(BEHAVIORS).sort(), ["anticipate", "chromatic", "common", "contrary", "converge", "diverge", "free", "minimal", "oblique", "parallel", "pedal", "step", "suspend", "wedge"]);
});

test("voces: el pedal se queda aunque no sea del acorde, y puede ser una altura pedida", () => {
  const { steps } = conduct({ ...SCENE, plans: plansOf("minimal", makePlan("pedal", { note: 55 }), "minimal", "minimal") });
  assert.equal(lineNames(steps, 1), "G3 G3 G3 G3 G3 G3");
  const inside = SCENE.steps.map(s => Chord.get(s.symbol).notes.includes("G"));
  assert.ok(inside.includes(false), "la escena tiene algún acorde sin G");
  steps.forEach((s, i) => { if (!inside[i]) assert.equal(s.symbol, null, "y ahí deja de llamarse como el acorde"); });
});

test("voces: todo lo que se genera se puede tocar", () => {
  for (const midis of [STANDARD, TUNINGS.find(t => t.id === "dadgad").midis]) {
    const steps = pathFor(SCENE.fragments, A_MINOR, SCENE.opt, midis).map(v => ({ symbol: v.symbol, frets: v.frets }));
    for (const s of STRATEGIES) for (const n of [3, 4]) {
      const out = strategy(s, n, { ...SCENE, steps, tuning: midis });
      assert.ok(out, `${s.id} a ${n}`);
      assert.equal(out.steps.length, steps.length);
      for (const x of out.steps) {
        assert.ok(playable(x.frets) && x.frets.every(f => f <= MAX_FRET), x.frets.join());
        assert.equal(x.frets.filter(f => f >= 0).length, n);
        assert.deepEqual([...x.seats].sort(), x.frets.map((f, i) => (f >= 0 ? i : -1)).filter(i => i >= 0));
      }
    }
  }
  assert.equal(playable([-1, 1, 5, 5, -1, -1]), false, "cinco trastes no");
});

test("voces: las estrategias dan conducciones distintas", () => {
  const all = STRATEGIES.map(s => strategy(s, 4, SCENE).steps.map(x => x.frets.join()).join("|"));
  assert.equal(new Set(all).size, STRATEGIES.length);
});

test("voces: lo fijado a mano no se toca al conducir", () => {
  const [first] = [strategy(STRATEGIES[1], 4, SCENE)];
  const raised = setVoicePitch(first.steps, 2, 2, linesOf(first.steps, STANDARD).lines[2][2].midi + 1, STANDARD);
  const held = toggleLock(raised, 2, 2, STANDARD);
  const again = conduct({ ...SCENE, plans: first.plans, steps: held.map((s, i) => ({ ...s, symbol: SCENE.steps[i].symbol })) });
  assert.equal(linesOf(again.steps, STANDARD).lines[2][2].midi, linesOf(held, STANDARD).lines[2][2].midi);
  assert.deepEqual(toggleLock(held, 2, 2, STANDARD)[2].locked, []);
});

test("voces: los pesos cambian lo que sale", () => {
  const run = weights => conduct({ ...SCENE, plans: plansOf("minimal", "minimal", makePlan("chromatic"), "minimal"), weights: { ...defaultWeights(), ...weights } });
  const altered = out => out.steps.filter(s => s.altered).length;
  assert.ok(altered(run({ chord: 0 })) >= altered(run({ chord: 1 })));
  const shift = w => report(conduct({ ...SCENE, plans: plansOf("contrary", "step", "step", "step"), weights: { ...defaultWeights(), hand: w } }).steps, STANDARD, SCENE.melody).hand;
  assert.ok(shift(1).shift <= shift(0).shift);
});

test("voces: mover una nota no cambia quién es quién ni exige un acorde", () => {
  const steps = stepsOf([-1, 3, 2, 0, 1, -1], [-1, 0, 2, 2, 1, -1]);
  const next = setVoicePitch(steps, 1, 2, 51, STANDARD);
  assert.equal(lineNames(next, 2), "E3 Eb3");
  assert.equal(lineNames(next, 0), lineNames(steps, 0));
  assert.equal(next[1].symbol, null);
  assert.equal(setVoicePitch(steps, 1, 2, 20, STANDARD), null, "fuera del mástil");
  assert.deepEqual(steps[1].frets, [-1, 0, 2, 2, 1, -1], "la de partida no se toca");
});

test("voces: otra digitación con las mismas notas", () => {
  const steps = stepsOf([-1, 3, 2, 0, 1, -1], [-1, 0, 2, 2, 1, -1]);
  const list = fingerings(steps, 1, STANDARD);
  assert.ok(list.length > 1);
  for (const f of list) {
    assert.ok(playable(f.frets));
    assert.equal(lineNames(steps.with(1, f), 2), lineNames(steps, 2));
  }
});

test("voces: el bajo externo solo cuenta si se sabe cómo cuadra", () => {
  const piece = { ...emptyPiece(), melody: lineOf("C4 D4 E4 G4"), bass: lineOf("C2 E2 G2") };
  const fragments = fragmentsOf(piece.melody);
  assert.deepEqual(bassFor(piece, fragments), [36, 40, 43], "uno por fragmento");
  assert.deepEqual(bassFor({ ...piece, bass: lineOf("C2 D2 E2 G2") }, fragments), [36, 40, 43], "o uno por nota");
  assert.equal(bassFor({ ...piece, bass: lineOf("C2 E2") }, fragments), null);
  assert.equal(bassFor({ ...piece, bass: null }, fragments), null);
  const low = report(conduct({ ...SCENE, plans: plansOf("minimal", "minimal", "minimal"), bass: SCENE.melody.map(() => 45) }).steps, STANDARD, SCENE.melody);
  assert.ok(low.music.moved >= 0);
});

test("voces: lo pedido se lee con cuidado", () => {
  assert.deepEqual(readLead(null), { plans: null, weights: defaultWeights() });
  const lead = readLead({ plans: [{ type: "volar" }, { type: "contrary", ref: 9 }, { type: "pedal", note: 55 }], weights: { move: 7, leap: 1 } });
  assert.deepEqual(lead.plans, [makePlan(), makePlan("contrary"), makePlan("pedal", { note: 55 })]);
  assert.deepEqual(lead.weights, { ...defaultWeights(), leap: 1 });
});

test("voces: el dibujo lleva una marca por nota y deja fuera de la guitarra a la melodía", () => {
  const steps = stepsOf([-1, 3, 2, 0, 1, -1], [-1, 0, 2, 2, 1, -1]);
  const heads = steps.map(() => ({ position: null, title: "C", sub: "" }));
  const svg = contourSvg(linesOf(steps, STANDARD).lines, heads, { outside: [{ cls: "melody", midis: [72, 74] }], sel: { voice: 1, step: 0 } });
  assert.equal(svg.match(/class="vnode/g).length, 8);
  assert.equal(svg.match(/class="onode melody"/g).length, 2);
  assert.equal(svg.match(/picked/g).length, 1);
});

// ── Contrapunto ─────────────────────────────────────────────────────────────

const C_MAJOR = { tonic: 0, mode: "major" };
const rolesIn = steps => cellRoles(linesOf(steps, STANDARD).lines, steps, STANDARD);
const EXPLORE = { fragments: SCENE.fragments, key: A_MINOR, opt: DEFAULTS, tuning: STANDARD };
const tell = (steps, key = A_MINOR, fragments = SCENE.fragments) => storyOf(steps, { fragments, key, tuning: STANDARD });
// Explorar es lo caro: una vez por perfil para todas las pruebas.
const EXPLORED = new Map();
const explored = profile => {
  if (!EXPLORED.has(profile)) EXPLORED.set(profile, [...explore({ ...EXPLORE, profile })].filter(Boolean));
  return EXPLORED.get(profile);
};

test("contrapunto: de dónde sale un acorde y a dónde lleva", () => {
  const from = symbol => originOf(structureOf(symbol), C_MAJOR);
  assert.deepEqual(["Dm7", "G7", "Fm", "E7", "C#dim7", "F#m"].map(from), ["diatonic", "diatonic", "borrowed", "dominant", "passing", "chromatic"]);
  assert.equal(originOf(structureOf("E7"), A_MINOR), "diatonic", "la sensible del menor es de casa");
  const to = (a, b) => relationOf(structureOf(a), structureOf(b));
  assert.deepEqual([to("E7", "Am"), to("Bb7", "Am"), to("G#dim7", "Am"), to("Dm", "G"), to("C", "F#")], ["dominant", "tritone", "passing", "fall", null]);
});

test("contrapunto: lo que se abre entra en la búsqueda", () => {
  const f = SCENE.fragments[0];
  const kinds = sources => optionsAt(f, C_MAJOR, DEFAULTS, sources).map(x => x.origin);
  assert.ok(kinds([]).every(k => k === "diatonic"));
  for (const [source, origin] of [["borrowed", "borrowed"], ["secondary", "dominant"], ["passing", "passing"], ["chromatic", "chromatic"]]) assert.ok(kinds([source]).includes(origin), source);
  assert.ok(optionsAt(f, C_MAJOR, DEFAULTS, ["ambiguous"]).some(x => !x.s.third));
});

test("contrapunto: retardos y anticipaciones se leen contra el acorde de debajo", () => {
  // C, luego G con el C de arriba colgando, y el B que lo resuelve.
  const late = [
    { symbol: "C", frets: [-1, 3, 2, 0, 1, -1] },
    { symbol: null, under: "G", frets: [-1, 2, 0, 0, 1, -1] },
    { symbol: "G", frets: [-1, 2, 0, 0, 0, -1] },
  ];
  assert.deepEqual(rolesIn(late)[0], [null, "suspension", null]);
  assert.equal(report(late, STANDARD, [67, 67, 67]).music.suspended, 1);
  // Lo mismo sin caer no es un retardo: se queda sonando.
  assert.equal(rolesIn([...late.slice(0, 2), late[1]])[0][1], "pedal");
  // Y al revés: el B de G suena ya sobre C.
  const early = [late[0], { symbol: null, under: "C", frets: [-1, 3, 2, 0, 0, -1] }, late[2]];
  assert.equal(rolesIn(early)[0][1], "anticipation");
  // Sin saber el acorde de debajo no se inventa nada.
  assert.deepEqual(rolesIn(stepsOf([-1, 3, 2, 0, 1, -1], [-1, 2, 0, 0, 1, -1])).flat().filter(Boolean), []);
});

test("contrapunto: los comportamientos nuevos hacen lo que dicen", () => {
  const lead = (...plans) => conduct({ ...SCENE, plans: plansOf(...plans) }).steps;
  const at = steps => linesOf(steps, STANDARD).lines.map(l => l.map(c => c.midi));
  const deltas = l => l.slice(1).map((m, i) => m - l[i]);
  const par = at(lead("step", makePlan("parallel", { ref: 0 }), "minimal", "minimal"));
  const [a, b] = [deltas(par[0]), deltas(par[1])];
  assert.ok(a.filter((d, i) => d && Math.sign(d) === Math.sign(b[i])).length >= 3, `${a} / ${b}`);
  const gap = l => l[0].map((m, k) => Math.abs(m - l[3][k]));
  const closer = gap(at(lead(makePlan("converge", { ref: 3 }), "common", "common", makePlan("converge", { ref: 0 }))));
  assert.ok(closer.at(-1) < closer[0], closer.join());
  const wider = gap(at(lead(makePlan("diverge", { ref: 3 }), "common", "common", makePlan("diverge", { ref: 0 }))));
  assert.ok(deltas(wider).filter(d => d >= 0).length >= 4, wider.join()); // el último acorde ya está puesto, y puede obligar a volver
  const roles = plans => rolesIn(lead(...plans)).flat();
  assert.ok(roles(["minimal", "suspend", "minimal", "minimal"]).includes("suspension"));
  assert.ok(roles(["common", "anticipate", "common", "common"]).includes("anticipation"));
});

test("contrapunto: cada perfil cambia de verdad lo que sale", () => {
  const sum = (id, k) => explored(id).reduce((n, x) => n + compareRow(x.steps, EXPLORE)[k], 0) / explored(id).length;
  assert.ok(sum("chromatic", "chromatic") > 2 * sum("soft", "chromatic") - 4);
  assert.ok(sum("chromatic", "chromatic") > sum("pedal", "chromatic"));
  assert.ok(sum("contrary", "contrary") > sum("soft", "contrary"));
  assert.ok(sum("pedal", "held") > sum("contrary", "held"));
  assert.ok(sum("pedal", "open") > sum("contrary", "open"));
  assert.ok(sum("free", "out") > sum("soft", "out"));
});

test("contrapunto: las soluciones son tocables, completas y distintas", () => {
  for (const id of [null, ...PROFILES.map(x => x.id)]) {
    const all = explored(id);
    assert.ok(all.length >= (id ? 3 : 5), `${id}: ${all.length}`);
    all.forEach((x, i) => {
      assert.equal(x.steps.length, SCENE.fragments.length);
      for (const s of x.steps) assert.ok(playable(s.frets) && s.frets.filter(f => f >= 0).length === 4, s.frets.join());
      all.slice(i + 1).forEach(y => assert.ok(distance(x.steps, y.steps, STANDARD) >= 0.3));
    });
  }
  assert.equal(distance(SCENE.steps, SCENE.steps, STANDARD), 0);
});

test("contrapunto: también a tres voces, en DADGAD y con notas fijadas", () => {
  const dadgad = TUNINGS.find(x => x.id === "dadgad").midis;
  const all = [...explore({ ...EXPLORE, opt: { ...DEFAULTS, density: 3 }, tuning: dadgad })].filter(Boolean);
  assert.ok(all.length >= 4);
  assert.ok(all.every(x => x.steps.every(s => playable(s.frets) && s.frets.filter(f => f >= 0).length === 3)));
  const steps = SCENE.fragments.map((_, k) => (k === 2 ? { frets: [-1, 0, 2, 2, 1, -1], locked: [4] } : null));
  for (const x of explore({ ...EXPLORE, profile: "soft", steps })) if (x) assert.equal(x.steps[2].frets[4], 1);
});

// Lo importante de las frases es que no mientan: se vuelve a mirar cada una en las notas.
test("contrapunto: cada frase se corresponde con las notas", () => {
  const seen = new Set();
  for (const id of [null, ...PROFILES.map(x => x.id)]) for (const { steps } of explored(id)) {
    const { lines } = linesOf(steps, STANDARD), roles = cellRoles(lines, steps, STANDARD), melody = SCENE.melody;
    for (const x of tell(steps)) {
      seen.add(x.kind);
      const [a, b] = x.voices.map(v => lines[v].slice(x.from, x.to + 1).map(c => c.midi));
      const d = l => l.slice(1).map((m, i) => m - l[i]);
      const gaps = b && a.map((m, i) => Math.abs(m - b[i]));
      if (x.kind === "pedal") for (const v of x.voices) assert.equal(new Set(lines[v].slice(x.from, x.to + 1).map(c => c.midi)).size, 1, x.text);
      if (x.kind === "chromatic") assert.ok(new Set(d(a)).size === 1 && Math.abs(d(a)[0]) === 1, x.text);
      if (x.kind === "scale") assert.ok(new Set(d(a).map(Math.sign)).size === 1 && d(a).every(s => s && Math.abs(s) <= 2), x.text);
      if (x.kind === "parallel") assert.ok(new Set(gaps).size === 1 && d(a).every(Boolean), x.text);
      if (x.kind === "facing") assert.ok(d(a).every((s, i) => s * d(b)[i] < 0), x.text);
      if (x.kind === "converge" || x.kind === "diverge") assert.ok(d(gaps).every(s => (x.kind === "converge" ? s < 0 : s > 0)), x.text);
      if (x.kind === "suspension") assert.equal(roles[x.voices[0]][x.from + 1], "suspension", x.text);
      if (x.kind === "anticipation") assert.ok(a[0] === a[1] && roles[x.voices[0]][x.from] === "anticipation", x.text);
      if (x.kind === "secondary") assert.equal(relationOf(structureOf(steps[x.from].symbol ?? steps[x.from].under), structureOf(steps[x.to].symbol ?? steps[x.to].under)), "dominant", x.text);
      if (x.kind === "resolution") assert.ok([1, 11].includes(Math.abs(a[0] - melody[x.from]) % 12), x.text);
    }
  }
  for (const kind of ["pedal", "chromatic", "scale", "contrary", "parallel", "facing", "converge", "diverge", "suspension", "secondary"]) assert.ok(seen.has(kind), `nadie ha dicho ${kind}`);
});

test("contrapunto: al destacar no se repite clase mientras queden otras", () => {
  const story = [["a", 9], ["a", 8], ["b", 2], ["c", 1]].map(([kind, weight]) => ({ kind, weight }));
  assert.deepEqual(highlights(story, 3).map(x => x.kind), ["a", "b", "c"]);
  assert.equal(highlights(story, 9).length, 4);
});

test("contrapunto: mover una línea entera, o darle la vuelta", () => {
  const steps = [{ symbol: "C", frets: [-1, 3, 2, 0, 1, -1] }, { symbol: "Am", frets: [-1, 0, 2, 2, 1, -1] }, { symbol: "C", frets: [-1, 3, 2, 0, 1, -1] }];
  const notes = (s, v) => linesOf(s, STANDARD).lines[v].map(c => pitchName(c.midi)).join(" ");
  assert.equal(notes(steps, 1), "G3 A3 G3");
  const up = shiftLine(steps, 1, 1, STANDARD);
  assert.equal(notes(up, 1), "Ab3 Bb3 Ab3");
  assert.equal(notes(up, 0), notes(steps, 0), "las demás no se tocan");
  assert.equal(up[0].under, "C", "y se sigue sabiendo sobre qué acorde va");
  assert.equal(notes(shiftLine(steps, 1, 1, STANDARD, 2), 1), "G3 A3 Ab3");
  const high = stepsOf([-1, -1, 5, 5, 5, -1], [-1, -1, 5, 5, 6, -1], [-1, -1, 5, 5, 3, -1]);
  assert.equal(notes(high, 0), "E4 F4 D4");
  assert.equal(notes(invertLine(high, 0, STANDARD), 0), "E4 Eb4 F#4");
  assert.equal(shiftLine(steps, 3, -12, STANDARD), null, "o entera o nada");
});

test("contrapunto: si la mano no llega a la nota nueva, se recoloca el acorde", () => {
  // El C4 baja a Bb3: en la 2ª no existe y la 3ª está ocupada.
  const [s] = setVoicePitch([{ symbol: "C", frets: [-1, 3, 2, 0, 1, -1] }], 0, 0, 58, STANDARD);
  assert.deepEqual(s.frets, [8, 7, 8, 0, -1, -1]);
  assert.deepEqual(linesOf([s], STANDARD).lines.map(l => l[0].midi), [58, 55, 52, 48]);
});

test("contrapunto: una digitación alterada no pasa por el acorde del que salió", () => {
  const altered = SCENE.steps.with(1, { symbol: "Am7", frets: [-1, 0, 2, 3, 1, -1] });
  const out = conduct({ ...SCENE, steps: altered.with(1, { ...altered[1], locked: [1, 2, 3, 4] }), plans: plansOf("minimal", "minimal", "minimal", "minimal") });
  assert.deepEqual([out.steps[1].symbol, out.steps[1].under], [null, "Am7"]);
});

test("contrapunto: mover solo una voz deja las demás donde estaban", () => {
  const out = conductVoice(1, { ...SCENE, plans: plansOf("minimal", "chromatic", "minimal", "minimal") });
  for (const v of [0, 2, 3]) assert.equal(lineNames(out.steps, v), lineNames(SCENE.steps, v));
  assert.notEqual(lineNames(out.steps, 1), lineNames(SCENE.steps, 1));
  assert.ok(out.steps.every(s => !s.locked.length && playable(s.frets)));
  assert.equal(conductVoice(1, { ...SCENE, plans: plansOf("minimal", "minimal", "minimal") }), null, "con otro número de voces no se sabe cuál es");
});

test("contrapunto: el perfil guardado se lee con cuidado", () => {
  assert.deepEqual(readExplore({}), { profile: null, weights: null, sources: null });
  const free = PROFILES.find(x => x.id === "free");
  assert.deepEqual(readExplore({ profile: "free" }), { profile: "free", weights: weightsOf(free), sources: Object.keys(SOURCES) });
  const mine = readExplore({ profile: "soft", weights: { line: 0.2, move: 9 }, sources: ["tritone", "nada"] });
  assert.deepEqual([mine.weights.line, mine.weights.move, mine.sources], [0.2, 0.6, ["tritone"]]);
});

// ── El tiempo ───────────────────────────────────────────────────────────────

const FOUR = meterOf("4/4");
const pieceOf = (text, { bass = null, meter = FOUR } = {}) => ({ ...emptyPiece(), melody: lineOf(text), bass: bass && lineOf(bass), meter });
const shape = (symbol, frets, extra = {}) => ({ symbol, frets, ...extra });
const C_SHAPE = [-1, 3, 2, 0, 1, -1], G_SHAPE = [-1, 2, 0, 0, 0, -1];

test("tiempo: figuras, silencios y puntillos se escriben y se leen igual", () => {
  const text = "D4:n E4:c. -:s F4 G4:r. -:n A4:1.25";
  const line = lineOf(text);
  assert.deepEqual(line.notes.map(n => n.duration), [1, 0.75, null, 6, 1.25]);
  assert.deepEqual(line.notes.map(n => n.rest), [0, 0, 0.25, 0, 1]);
  assert.equal(lineText(line), text);
  assert.equal(parseFigure("1/2"), 0.5);
  assert.equal(figureName(0.5), "corchea");
  assert.throws(() => parseNotes("D4:x"), /duración/);
  assert.throws(() => parseNotes("D4:n -"), /cuánto dura/);
  assert.throws(() => parseNotes("D4:n -:n"), /detrás del último/);
});

test("tiempo: el compás dice qué pesa, y sin compás no pesa nada", () => {
  assert.deepEqual([0, 1, 2, 3, 0.5, 4].map(t => strength(t, FOUR)), [3, 1, 2, 1, 0, 3]);
  const six = meterOf("6/8");
  assert.deepEqual([barLength(six), pulseOf(six)], [3, 1.5]);
  assert.deepEqual([0, 0.5, 1.5, 3].map(t => strength(t, six)), [3, 0, 2, 3]);
  assert.deepEqual([0, 1, 2].map(t => strength(t, meterOf("3/4"))), [3, 1, 1]);
  assert.equal(strength(0, null), null);
  assert.equal(meterOf("9/9"), null);
  assert.equal(whereText(5.5, FOUR), "compás 2, tiempo 2,5");
  assert.equal(whereText(1.5, six), "compás 1, tiempo 2");
  assert.equal(whereText(2, null), "negra 3");
});

test("tiempo: los silencios corren lo que viene detrás, y lo que no se sabe no se inventa", () => {
  assert.deepEqual(timeline(lineOf("D4:n -:c E4:c F4:b")).map(n => n.start), [0, 1.5, 2]);
  assert.deepEqual(timeline(lineOf("-:n D4:n E4")).map(n => n.start), [1, 2]);
  const line = lineOf("D4:n E4 F4:b");
  assert.deepEqual(timeline(line).map(n => n.start), [0, 1, null]);
  assert.deepEqual(["D4 E4", "D4:n E4", "D4:n E4:c"].map(t => rhythmOf(lineOf(t))), ["none", "some", "all"]);
  assert.deepEqual(filled(line).notes.map(n => !!n.assumed), [false, true, false]);
  assert.equal(line.notes[1].duration, null, "suponer no escribe");
  assert.deepEqual(fillDurations(line, 0.5).notes.map(n => n.duration), [1, 0.5, 2]);
});

test("tiempo: varias notas comparten acorde, y una nota atraviesa varios", () => {
  const line = toggleSplit(lineOf("D4:c E4:c F#4:n A4:r"), 3, 2);
  const f = fragmentsOf(line, { meter: FOUR });
  assert.deepEqual(f.map(x => [x.at, x.duration]), spansOf(f, line).map(x => [x.start, x.duration]));
  const held = f.at(-1);
  assert.deepEqual([held.at, held.duration, held.offset, held.main.held, held.id], [4, 2, 2, true, "~69#1"]);
  assert.equal(f.at(-2).main.midi, held.main.midi);
  assert.ok(f.some(x => x.notes.length > 1), "y las de paso siguen con el acorde anterior");
  assert.equal(toggleSplit(line, 3, 2).notes[3].splits.length, 0);
  // Un cambio que ya no cae dentro no cuenta, pero no se pierde.
  assert.equal(fragmentsOf(setDuration(line, 3, 1)).length, f.length - 1);
  // Sin duración no hay dentro.
  assert.equal(fragmentsOf(toggleSplit(lineOf("D4 E4"), 0, 1), { everyNote: true }).length, 2);
});

test("tiempo: sin ritmo los fragmentos son los de siempre", () => {
  const f = fragmentsOf(lineOf("D4 F#4 A4"));
  assert.ok(f.every(x => !("at" in x) && !("stress" in x)));
  const timed = fragmentsOf(lineOf("D4:n F#4:s A4:r"), { meter: FOUR });
  assert.ok(timed[2].stress > timed[1].stress, "un acorde largo se nota más que uno corto");
  // En tiempo fuerte una nota por grados deja de ser de paso.
  const strong = meter => fragmentsOf(lineOf("C4:b D4:b E4:b"), { meter })[0].notes.length;
  assert.deepEqual([strong(null), strong(FOUR)], [2, 1]);
});

test("tiempo: lo nuevo se guarda, y lo viejo se sigue leyendo", () => {
  const piece = { ...pieceOf("-:n D4:n E4:b", { bass: "D2:b A1:b" }), melody: toggleSplit(lineOf("-:n D4:n E4:b"), 1, 1), key: { tonic: "D", mode: "dorian" }, tempo: 72 };
  assert.deepEqual(parsePiece(JSON.stringify(piece)), piece);
  const old = { version: 1, melody: { notes: [{ midi: 62, name: "D4", duration: null, position: null, change: null }] }, bass: null, key: { tonic: "D", mode: "minor" }, chords: null };
  const read = parsePiece(JSON.stringify(old));
  assert.deepEqual(read.melody.notes, [makeNote(62)]);
  assert.deepEqual([read.meter, read.tempo, read.key.mode], [null, null, "minor"]);
  const bad = parsePiece(JSON.stringify({ ...old, meter: { beats: 9, unit: 9 }, tempo: 9999, melody: { notes: [{ midi: 60, rest: -2, splits: ["a", 1] }] } }));
  assert.deepEqual([bad.meter, bad.tempo, bad.melody.notes[0].rest, bad.melody.notes[0].splits], [null, null, 0, [1]]);
});

// ── La partitura ────────────────────────────────────────────────────────────

const scoreFor = (piece, steps, opt = { everyNote: true }) => scoreOf({ piece, fragments: fragmentsOf(piece.melody, { ...opt, meter: piece.meter }), steps, tuning: STANDARD });

test("partitura: melodía, bajo y voces en el mismo tiempo, y lo quieto es una sola nota", () => {
  const score = scoreFor(pieceOf("E4:b D4:b", { bass: "C2:n G2:n G1:b" }), [shape("C", C_SHAPE), shape("G", G_SHAPE)]);
  const of = who => score.events.filter(e => e.who === who).map(e => [pitchName(e.midi), e.start, e.duration]);
  assert.deepEqual(of("melody"), [["E4", 0, 2], ["D4", 2, 2]]);
  assert.deepEqual(of("bass"), [["C2", 0, 1], ["G2", 1, 1], ["G1", 2, 2]]);
  assert.deepEqual(of(0), [["C4", 0, 2], ["B3", 2, 2]]);
  assert.deepEqual(of(1), [["G3", 0, 4]], "la 3ª al aire no se vuelve a tocar");
  assert.deepEqual(score.events.filter(e => e.group === "inner").map(e => e.who).filter((v, i, l) => l.indexOf(v) === i), [1, 2]);
  assert.deepEqual([score.length, score.assumed], [4, false]);
});

test("partitura: sin ritmo suena, pero marcado como supuesto y sin analizar", () => {
  const score = scoreFor(pieceOf("E4 D4", { meter: null }), [shape("C", C_SHAPE), shape("G", G_SHAPE)]);
  assert.ok(score.assumed && score.events.filter(e => e.who === "melody").every(e => e.assumed));
  assert.deepEqual(happenings(score), []);
  assert.match(gridSvg(score), /assumed/);
  // Y con fragmentos sin acorde suena lo que haya.
  assert.equal(scoreFor(pieceOf("E4:n D4:n"), [null, shape("G", G_SHAPE)]).events.filter(e => typeof e.who === "number").length, 4);
});

test("partitura: una voz que llega tarde es un retardo, y si se adelanta, una anticipación", () => {
  const piece = pieceOf("G4:b G4:b"), steps = [shape("C", C_SHAPE), shape("G", G_SHAPE)];
  const late = setShift(steps, 1, 0, 1, STANDARD);
  const score = scoreFor(piece, late);
  assert.deepEqual(score.events.filter(e => e.who === 0).map(e => [e.midi, e.start, e.duration]), [[60, 0, 3], [59, 3, 1]]);
  const what = happenings(score).filter(h => h.who === 0);
  assert.deepEqual(what.map(h => [h.kind, h.at, h.until, h.where]), [["retardation", 2, 3, "compás 1, tiempo 3"]]);
  assert.match(what[0].text, /C4.*viene de C.*sobre G.*baja a B3/);
  const early = happenings(scoreFor(piece, setShift(steps, 1, 0, -0.5, STANDARD))).filter(h => h.who === 0);
  assert.deepEqual(early.map(h => [h.kind, h.at, h.until]), [["anticipation", 1.5, 2]]);
  assert.deepEqual(happenings(scoreFor(piece, steps)).filter(h => h.who === 0), []);
  assert.equal(setShift(late, 1, 0, 0, STANDARD)[1].shift, null);
  // Un desfase más largo que el acorde no se puede cumplir, y no descuadra nada.
  assert.equal(scoreFor(piece, setShift(steps, 1, 0, 5, STANDARD)).events.find(e => e.who === 0).duration, 2);
});

test("partitura: si el desfase no se puede tocar, se dice", () => {
  const steps = [shape("C", C_SHAPE), shape("G", G_SHAPE)];
  assert.equal(shiftTrouble(setShift(steps, 1, 0, 1, STANDARD), 1, 0, STANDARD), null, "misma cuerda, y la mano llega");
  assert.equal(shiftTrouble(steps, 1, 0, STANDARD), null);
  // La voz viene de la 3ª cuerda, que en el acorde nuevo es de otra.
  const cross = [{ symbol: null, frets: [-1, -1, 2, 5, -1, -1], seats: [3, 2] }, { symbol: null, frets: [-1, -1, -1, 0, 3, -1], seats: [4, 3] }];
  assert.match(shiftTrouble(setShift(cross, 1, 0, 1, STANDARD), 1, 0, STANDARD), /3ª cuerda ya la usa/);
});

test("partitura: la melodía contra los acordes, sin juzgar", () => {
  const kinds = (text, steps) => happenings(scoreFor(pieceOf(text), steps, {})).filter(h => h.who === "melody").map(h => h.kind);
  assert.deepEqual(kinds("E4:n D4:n C4:b", [shape("C", C_SHAPE), shape("C", C_SHAPE)]), ["passing"]);
  assert.deepEqual(kinds("E4:n F4:n E4:b", [shape("C", C_SHAPE), shape("C", C_SHAPE)]), ["neighbor"]);
  // F4 cae con el acorde, se apoya y resuelve.
  assert.deepEqual(happenings(scoreFor(pieceOf("F4:n E4:b."), [shape("C", C_SHAPE), shape("C", C_SHAPE)])).filter(h => h.who === "melody").map(h => h.kind), ["appoggiatura"]);
  // La nota larga atraviesa el cambio: con G es 1ª y con C, 5ª. Y el C4 que cuelga sobre G sin caer.
  const long = { ...pieceOf("G4:r"), melody: toggleSplit(lineOf("G4:r"), 0, 2) };
  const across = happenings(scoreFor(long, [shape("G", G_SHAPE), shape("C", C_SHAPE)])).filter(h => h.who === "melody");
  assert.deepEqual(across.map(h => [h.kind, h.at]), [["change", 2]]);
  const hung = { ...pieceOf("C4:r"), melody: toggleSplit(lineOf("C4:r"), 0, 2) };
  assert.deepEqual(happenings(scoreFor(hung, [shape("C", C_SHAPE), shape("G", G_SHAPE)])).filter(h => h.who === "melody").map(h => h.kind), ["suspension"]);
});

test("partitura: el bajo con ritmo se alinea por tiempo y no por número de notas", () => {
  const at = (text, bass) => { const piece = pieceOf(text, { bass }); return bassFor(piece, fragmentsOf(piece.melody, { everyNote: true, meter: FOUR })); };
  assert.deepEqual(at("E4:n D4:n G4:b", "C2:b. -:c G2:c"), [36, 36, 36]);
  assert.deepEqual(at("E4:n D4:n G4:b", "C2:n -:n G2:b"), [36, null, 43]);
  const fragments = fragmentsOf(lineOf("A4:n C5:n B4:n G4:n E4:n A4:n"), { everyNote: true });
  const out = conduct({ ...SCENE, fragments, plans: plansOf("minimal", "minimal", "minimal"), bass: [45, null, 43, 40, null, 45] });
  assert.equal(out.steps.length, 6);
});

test("partitura: conducir no pierde los desfases, y cambiar de voz se los lleva", () => {
  const steps = setShift(SCENE.steps, 2, 1, 0.5, STANDARD);
  assert.deepEqual(conduct({ ...SCENE, steps, plans: plansOf("minimal", "minimal", "minimal", "minimal") }).steps[2].shift, [0, 0.5, 0, 0]);
  assert.deepEqual(swapVoices(steps, 1, 1, 2, STANDARD)[2].shift, [0, 0, 0.5, 0]);
});

// ── El sonido ───────────────────────────────────────────────────────────────

test("sonido: qué toca programar en cada momento", () => {
  const events = [{ start: 0, duration: 4 }, { start: 1, duration: 1 }, { start: 2, duration: 1 }];
  assert.deepEqual(due(events, 1, 2).map(e => e.start), [1]);
  assert.deepEqual(due(events, 1.5, 2, true).map(e => [e.start, e.duration]), [[1.5, 2.5], [1.5, 0.5]], "al retomar, lo que quede de lo que ya sonaba");
});

// Un AudioContext de mentira con el reloj en la mano: apunta cuándo se toca cada nota.
function fakeAudio() {
  const played = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = extra => ({ gain: param(), frequency: param(), connect: next => next, ...extra });
  const ctx = {
    currentTime: 0, state: "running", destination: node(), played,
    createGain: () => node(), createDynamicsCompressor: () => node(),
    createOscillator: () => { const o = node({ start(t) { if (o.type === "triangle") played.push([Math.round(o.frequency.value), +(t).toFixed(2)]); }, stop() {} }); return o; },
  };
  return ctx;
}

test("sonido: tocar, pausar, seguir, cambiar el tempo y parar", async () => {
  const ctx = fakeAudio(), states = [];
  const player = createPlayer({ newContext: () => ctx, onChange: s => states.push(s), every: 1 });
  const go = async t => { ctx.currentTime = t; await new Promise(r => setTimeout(r, 8)); };
  player.load({ length: 4, events: [57, 69, 81].map((midi, i) => ({ who: "melody", group: "melody", midi, start: i, duration: 1 + (i === 2) })) });
  player.setTempo(60);
  await player.play();
  await go(0.95);
  assert.deepEqual(ctx.played, [[220, 0.06], [440, 1.06]]);
  await go(1.56);
  player.pause();
  assert.equal(player.state, "paused");
  assert.ok(Math.abs(player.position() - 1.5) < 0.01);
  await go(5);
  assert.equal(ctx.played.length, 2, "en pausa no suena nada");
  await player.play();
  assert.deepEqual(ctx.played.at(-1), [440, 5.06], "retoma la nota que estaba sonando");
  player.setTempo(120); // lo que falta, el doble de rápido
  await go(5.3);
  assert.deepEqual(ctx.played.at(-1)[0], 880);
  assert.ok(ctx.played.at(-1)[1] < 5.45);
  await go(8);
  assert.deepEqual([player.state, player.position()], ["stopped", 0]);
  assert.deepEqual(states, ["playing", "paused", "playing", "stopped"]);
  player.seek(2);
  assert.equal(player.position(), 2);
  await player.play();
  assert.equal(ctx.played.at(-1)[0], 880);
  player.stop();
});

test("sonido: una voz sola", async () => {
  const ctx = fakeAudio(), player = createPlayer({ newContext: () => ctx, every: 1 });
  player.load({ length: 1, events: [{ who: "melody", group: "melody", midi: 69, start: 0, duration: 1 }, { who: 1, group: "inner", midi: 57, start: 0, duration: 1 }] });
  player.only(1);
  await player.play();
  assert.deepEqual(ctx.played.map(x => x[0]), [220]);
  player.stop();
  assert.equal(player.solo, null, "parar devuelve todas");
});

// ── Los modos ───────────────────────────────────────────────────────────────

test("modos: los siete, con sus acordes y lo que distingue a cada uno", () => {
  const chords = (tonic, mode) => modeChords({ tonic, mode }).map(c => c.symbol).join(" ");
  assert.equal(chords(0, "major"), "Cmaj7 Dm7 Em7 Fmaj7 G7 Am7 Bm7b5");
  // Todos los modos relativos tienen los mismos acordes, empezando en otro.
  for (const [mode, tonic] of [["dorian", 2], ["phrygian", 4], ["lydian", 5], ["mixolydian", 7], ["minor", 9], ["locrian", 11]]) {
    assert.deepEqual(chords(tonic, mode).split(" ").sort(), chords(0, "major").split(" ").sort(), mode);
  }
  assert.deepEqual(modeChords({ tonic: 2, mode: "dorian" }).map(c => c.degree), ["i", "ii", "bIII", "IV", "v", "vi°", "bVII"]);
  assert.equal(MODES.length, 7);
  MODES.forEach((m, i) => assert.ok(m.steps.includes(m.mark) && (!i || m.steps.filter(x => !MODES[i - 1].steps.includes(x)).length === 1), m.id));
});

test("modos: desde D mayor, de dónde sale cada préstamo", () => {
  const from = symbol => lendersOf(structureOf(symbol).chromas, D_MAJOR);
  assert.equal(from("Cmaj7")[0], "mixolydian");
  assert.equal(from("Am7")[0], "mixolydian");
  assert.equal(from("G7")[0], "dorian");
  assert.equal(from("Bbmaj7")[0], "minor");
  assert.equal(from("Ebmaj7")[0], "phrygian");
  assert.equal(from("C#m7")[0], "lydian");
  assert.deepEqual(from("Ab"), ["locrian"]);
  assert.deepEqual(from("Ebm"), [], "y este no es de ninguno");
  assert.deepEqual(lendersOf(structureOf("Bbmaj7").chromas, { ...D_MAJOR, lenders: ["dorian"] }), [], "solo de los que se dejan");
});

test("modos: del modo, prestado, cromático o de función ambigua", () => {
  const nature = (symbol, key = D_MAJOR) => natureOf(structureOf(symbol), key);
  assert.equal(nature("Em7").origin, "diatonic");
  assert.equal(nature("Gm7").origin, "borrowed");
  assert.equal(nature("Ebm").origin, "chromatic");
  assert.match(nature("Dsus4").ambiguous, /tercera/);
  assert.match(nature("C#dim7").ambiguous, /simétrico/);
  assert.match(nature("C7").ambiguous, /dominante y como prestado/);
  assert.equal(natureText(structureOf("G7"), D_MAJOR), "prestado de D dórico · función ambigua: vale como dominante y como prestado".replace("D dórico", natureOf(structureOf("G7"), D_MAJOR).from.map(m => `D ${MODES.find(x => x.id === m).name}`).join(" o ")));
  // Lo mismo desde otro modo es de casa.
  assert.equal(nature("G7", { tonic: 2, mode: "dorian" }).origin, "diatonic");
});

test("modos: el centro con modo manda, y con el centro solo se busca el que mejor va", () => {
  const key = (text, tonic, mode = null) => { const k = keyOf({ ...pieceOf(text), key: tonic && { tonic, mode } }); return [k.tonic, k.mode]; };
  assert.deepEqual(key("D4 E4 F4 G4 A4 B4 C5 D5", "D"), [2, "dorian"]);
  assert.deepEqual(key("D4 E4 F#4 G#4 A4 D5", "D"), [2, "lydian"]);
  assert.deepEqual(key("D4 F#4 A4 D5", "D"), [2, "major"], "si no se distingue, el más corriente");
  assert.deepEqual(key("D4 F#4", "D", "phrygian"), [2, "phrygian"]);
  assert.equal(key("D4 E4 F4 G4 A4 B4 C5", null)[1] in { major: 1, minor: 1 }, true, "sin centro no se adivina un modo");
});

test("modos: el motor propone en el modo pedido y toma prestado de donde se le deja", () => {
  const f = fragmentsOf(lineOf("D4 A4"), { everyNote: true });
  const DORIAN = { tonic: 2, mode: "dorian" };
  for (const c of proposeFor(f[0], DORIAN, DEFAULTS, STANDARD)) assert.equal(originOf(c.structure, DORIAN), "diatonic", c.structure.symbol);
  const lent = lenders => optionsAt(f[0], { ...D_MAJOR, lenders }, approach("free"), ["borrowed"]).filter(x => x.origin === "borrowed");
  assert.ok(lent(["phrygian"]).length && lent(["phrygian"]).every(x => lendersOf(x.s.chromas, { ...D_MAJOR, lenders: ["phrygian"] }).length));
  assert.deepEqual(lent([]), []);
  const v = voiceChord("Bbmaj7", f[0], DEFAULTS, STANDARD);
  assert.ok(playable(v.frets) && v.symbol === "Bbmaj7");
});

test("modos: lo guardado de qué modos prestan se lee con cuidado", () => {
  const read = lenders => parseHarmony(JSON.stringify({ opt: { lenders } })).opt.lenders;
  assert.deepEqual([read(["dorian", "jazz"]), read([]), read("todo")], [["dorian"], [], null]);
});

test("sonido: volver a cargar lo mismo no corta, y parar mientras despierta gana", async () => {
  const ctx = fakeAudio(), player = createPlayer({ newContext: () => ctx, every: 1 });
  const score = () => ({ length: 2, events: [{ who: "melody", group: "melody", midi: 69, start: 0, duration: 2 }] });
  player.load(score());
  await player.play();
  player.load(score());
  player.setTempo(90);
  assert.equal(ctx.played.length, 1);
  player.stop();
  let wake;
  Object.assign(ctx, { state: "suspended", resume: () => new Promise(r => { wake = r; }) });
  const first = player.play(), second = player.play();
  player.stop();
  wake();
  await Promise.all([first, second]);
  assert.deepEqual([player.state, ctx.played.length], ["stopped", 1]);
});

// ── El arreglo entero ───────────────────────────────────────────────────────

test("arreglo: las distancias, con sus octavas", () => {
  assert.deepEqual([0, 1, 4, 6, 7, 11, 12, -13, 15, 16, 18, 24, 28].map(intervalName),
    ["unísono", "2ª menor", "3ª mayor", "tritono", "5ª justa", "7ª mayor", "octava", "9ª menor", "10ª menor", "10ª mayor", "tritono y una octava", "2 octavas", "3ª mayor y 2 octavas"]);
});

test("arreglo: líneas, enlaces, silencios y dónde se toca cada nota", () => {
  const score = scoreFor(pieceOf("E4:n -:n D4:b", { bass: "C2:b G1:b" }), [shape("C", C_SHAPE), shape("G", G_SHAPE)]);
  assert.deepEqual(tracksOf(score).map(t => t.name), ["melodía", "voz superior", "voz interior 1", "voz interior 2", "bajo de guitarra", "bajo externo"]);
  assert.deepEqual(silencesOf(score).map(s => [s.who, s.start, s.duration]), [["melody", 1, 1]]);
  assert.deepEqual(linksOf(score).filter(l => ["melody", 0].includes(l.who)).map(l => [l.who, l.delta, l.kind, l.rest]), [["melody", -2, "step", 1], [0, -1, "semitone", 0]]);
  const still = score.events.find(e => e.who === 1);
  assert.deepEqual(still.cells.map(c => [c.step, c.string, c.fret]), [[0, 3, 0], [1, 3, 0]], "una nota larga pasa por dos acordes");
  assert.equal(cellAt(score, still, 3).step, 1);
  assert.equal(noteAt(score, "melody", 1.5), null);
});

test("arreglo: un instante, visto desde cualquier línea", () => {
  const score = scoreFor(pieceOf("F4:b D4:b"), [shape("C", C_SHAPE), shape("G", G_SHAPE)]);
  const m = momentAt(score, 1);
  assert.deepEqual(m.notes.map(n => [pitchName(n.midi), n.own, n.distance]), [["F4", false, null], ["C4", true, -5], ["G3", true, -10], ["E3", true, -13], ["C3", true, -17]]);
  assert.equal(m.notes.find(n => n.who === 2).kind, "rub");
  assert.equal(momentAt(score, 1, 3).notes.at(-1).distance, null, "la de referencia es la que se pida");
  assert.ok(momentAt(score, 2).notes.find(n => n.who === 1).held, "el G3 ya venía sonando");
  // El roce de F4 con E3 acaba en otra cosa, y se dice en qué.
  const [rub] = tensionsAt(score, 1);
  assert.deepEqual([rub.name, rub.fate], ["9ª menor", "resolves"]);
  assert.match(tensionText(rub), /F4 \(melodía\) y E3 \(voz interior 2\), 9ª menor, rozan\. Después, melodía baja a D4/);
});

test("arreglo: movimiento contrario y oblicuo, pedales y cruces", () => {
  const steps = [shape("C", C_SHAPE), shape("G", G_SHAPE), shape("C", C_SHAPE)];
  const score = scoreFor(pieceOf("E4:b F4:b F4:b"), steps);
  assert.deepEqual(motionsOf(score, linksOf(score), 0, "melody").map(m => m.motion), ["contrary", "oblique"]);
  assert.deepEqual(pedalsOf(score).map(e => [e.who, e.duration]), [[1, 6]], "el G3 aguanta los tres acordes");
  assert.deepEqual(crossingsOf(score), []);
  // La melodía baja por debajo de la voz de arriba: se marca donde pasa, una vez.
  assert.deepEqual(crossingsOf(scoreFor(pieceOf("E4:b A3:b A3:b"), steps)).map(c => [c.at, c.a, c.b]), [[2, "melody", 0]]);
});

test("arreglo: qué cambia al llegar cada acorde", () => {
  const score = scoreFor(pieceOf("E4:b D4:b"), [shape("G7", [3, -1, 3, 4, 3, -1]), shape("C", C_SHAPE)]);
  const [a, b] = [0, 1].map(k => chordAt(score, k, { tonic: 0, mode: "major" }));
  assert.match(a.relation, /dominante/);
  assert.equal(a.nature, "de C mayor");
  assert.deepEqual([b.kept, b.relation].map(x => x?.length ?? x), [0, null]);
  assert.equal(b.added.length, 4);
});

test("arreglo: dos versiones, lo que cambia y sin decir cuál es mejor", () => {
  const piece = pieceOf("E4:b D4:b"), fragments = fragmentsOf(piece.melody, { everyNote: true, meter: FOUR });
  const version = steps => ({ steps, score: scoreOf({ piece, fragments, steps, tuning: STANDARD }) });
  const ctx = { fragments, key: { tonic: 0, mode: "major" }, tuning: STANDARD };
  const one = version([shape("C", C_SHAPE), shape("G", G_SHAPE)]);
  const same = diffOf(one, one, ctx);
  assert.deepEqual([same.chords, same.voices.map(v => v.changed.length), same.refingered], [[], [0, 0, 0, 0], []]);
  const d = diffOf(one, version([shape("C", C_SHAPE), shape("Gm", [-1, 1, 0, 0, -1, 3])]), ctx);
  assert.deepEqual(d.chords.map(c => [c.step, c.at, c.a, c.b]), [[1, 2, "G", "Gm"]]);
  assert.ok(d.voices.every(v => !v.changed.includes(0)));
  assert.deepEqual(diffOf(one, version([shape("C", [-1, -1, 10, 9, 8, 8]), shape("G", G_SHAPE)]), ctx).sizes, [4, 4]);
  // Otra digitación de lo mismo no es otro acorde.
  const again = fingerings(one.steps, 0, STANDARD).find(x => x.frets.join() !== C_SHAPE.join());
  assert.deepEqual(diffOf(one, version([again, one.steps[1]]), ctx).refingered, [0]);
});

test("arreglo: el dibujo lleva cada línea aparte y aguanta sin guitarra ni ritmo", () => {
  const score = scoreFor(pieceOf("E4:n -:n D4:b"), [shape("C", C_SHAPE), shape("G", G_SHAPE)]);
  const svg = gridSvg(score, { what: happenings(score), px: 40, ghost: [{ ...score.events[0], midi: 90 }] });
  for (const x of ['data-who="melody"', 'data-who="3"', 'class="rest melody"', "link semitone v0", 'class="other melody"', "chordspan"]) assert.ok(svg.includes(x), x);
  assert.match(overlaySvg(score, { hi: 90, px: 40 }, { at: 0, who: 0, links: linksOf(score) }), /3ª mayor/);
  assert.equal(overlaySvg(score, { hi: 90, px: 40 }, { at: 0, links: linksOf(score), hidden: new Set([0, 1, 2, 3]) }).includes("gap"), false, "lo oculto no se mide");
  const bare = scoreFor(pieceOf("E4 D4", { meter: null }), [null, null]);
  assert.ok(!/NaN|undefined/.test(svg + gridSvg(bare, { px: 3 }) + gridSvg(bare)));
  assert.deepEqual(momentAt(bare, 0).notes.map(n => n.own), [null]);
});

test("arreglo: retocar la melodía no tira los acordes", () => {
  const side = text => { const line = lineOf(text); return { line, fragments: fragmentsOf(line, { everyNote: true }) }; };
  const old = side("D4 E4 F4"), choices = Object.fromEntries(old.fragments.map((f, i) => [f.id, { symbol: ["Dm", "C", "F"][i], shift: null }]));
  const carry = (from, to, c = choices) => { const out = carryChoices(c, from, to); return to.fragments.map(f => out[f.id]?.symbol ?? null); };
  assert.deepEqual(carry(old, side("D4 G4 F4")), ["Dm", "C", "F"], "cambiar una nota conserva su acorde");
  assert.deepEqual(carry(old, side("D4 F4")), ["Dm", "F"]);
  assert.deepEqual(carry(old, side("D4 E4 A4 F4")), ["Dm", "C", null, "F"], "una nota nueva no trae acorde");
  assert.deepEqual(carry(side("D4 D4"), side("D4 D4 D4"), { "62#1": { symbol: "Dm" }, "62#2": { symbol: "G" } }).slice(0, 2), ["Dm", "G"]);
  // Partir un acorde deja el mismo a los dos lados, sin repetir el desfase.
  const long = side("D4:r"), cut = { line: toggleSplit(long.line, 0, 2) };
  cut.fragments = fragmentsOf(cut.line, { everyNote: true });
  const out = carryChoices({ [long.fragments[0].id]: { symbol: "Dm", shift: [1] } }, long, cut);
  assert.deepEqual(cut.fragments.map(f => [out[f.id].symbol, out[f.id].shift]), [["Dm", [1]], ["Dm", null]]);
});

test("arreglo: mover una nota en el tiempo no mueve las demás", () => {
  const starts = line => timeline(line).map(n => n.start);
  const line = lineOf("D4:n E4:n -:n F4:n");
  const late = slideNote(line, 1, 0.5);
  assert.deepEqual([starts(late), late.notes[1].duration, late.notes[2].rest], [[0, 1.5, 3], 1, 0.5]);
  assert.deepEqual(starts(slideNote(late, 1, -0.5)), starts(line), "y vuelve");
  // Sin silencio detrás, entra más tarde y dura menos; sin silencio delante, se lo quita a la anterior.
  assert.deepEqual(slideNote(lineOf("D4:n E4:n F4:n"), 1, 0.5).notes.map(n => [n.rest, n.duration]), [[0, 1], [0.5, 0.5], [0, 1]]);
  assert.deepEqual(slideNote(lineOf("D4:n E4:n F4:n"), 1, -0.5).notes.map(n => [n.rest, n.duration]), [[0, 0.5], [0, 1], [0.5, 1]]);
  assert.equal(slideNote(line, 0, -0.5), null, "antes del principio no hay nada");
  assert.equal(slideNote(lineOf("D4:c E4:n"), 1, -0.5), null, "la anterior se quedaría sin nada");
  assert.equal(slideNote(lineOf("D4 E4"), 1, 0.5), null);
});

test("arreglo: llevar una voz a un traste concreto", () => {
  const steps = [shape("C", C_SHAPE), shape("G", G_SHAPE)];
  const moved = placeVoice(steps, 0, 0, { string: 5, fret: 0 }, STANDARD);
  assert.deepEqual(moved[0].frets, [-1, 3, 2, 0, -1, 0]);
  assert.deepEqual([moved[0].symbol, moved[0].under, moved[0].seats[0]], [null, "C", 5]);
  assert.equal(placeVoice(steps, 0, 0, { string: 3, fret: 2 }, STANDARD), null, "esa cuerda es de otra voz");
  // La misma altura en otra cuerda no cambia el acorde.
  assert.equal(placeVoice([shape("C", [-1, 3, 2, 0, -1, -1])], 0, 0, { string: 2, fret: 5 }, STANDARD), null);
  assert.equal(placeVoice([shape("C", [-1, 3, 2, 0, -1, -1])], 0, 1, { string: 0, fret: 12 }, STANDARD)[0].symbol, "C");
});

test("arreglo: las versiones guardadas se leen enteras o no se leen", () => {
  const step = { symbol: "C", frets: C_SHAPE, tuning: STANDARD };
  const read = versions => parseHarmony(JSON.stringify({ versions })).versions;
  assert.deepEqual(read([{ name: "Una", steps: [step, step] }]).map(v => [v.name, v.steps.length]), [["Una", 2]]);
  assert.deepEqual(read([{ name: "Rota", steps: [step, { frets: [1] }] }, { steps: "no" }, null]), []);
  assert.deepEqual(read("nada"), []);
});

test("sonido: un tramo, repetirlo y callar líneas", async () => {
  const ctx = fakeAudio(), player = createPlayer({ newContext: () => ctx, every: 1 });
  const go = async t => { ctx.currentTime = t; await new Promise(r => setTimeout(r, 8)); };
  player.load({ length: 4, events: [57, 69, 81, 93].map((midi, i) => ({ who: "melody", group: "melody", midi, start: i, duration: 1 })) });
  player.setTempo(60);
  player.range({ from: 1, to: 2 });
  await player.play();
  await go(0.95);
  assert.deepEqual(ctx.played.map(x => x[0]), [440], "solo lo del tramo");
  await go(1.2);
  assert.deepEqual([player.state, player.position()], ["stopped", 1]);
  player.repeat(true);
  await player.play();
  await go(2.4);
  assert.equal(player.state, "playing");
  assert.deepEqual(ctx.played.map(x => x[0]), [440, 440, 440]);
  player.seek(3);
  assert.ok(player.position() >= 3, "saltar fuera del tramo lo suelta");
  player.stop();
  assert.equal(player.position(), 0);
  player.mute(0, true);
  player.mute("inner", true);
  assert.deepEqual([player.muted(0), player.muted("inner"), player.muted(1)], [true, true, false]);
  player.unmute();
  assert.equal(player.muted(0), false);
});

// ── Cejilla: Línea melódica ─────────────────────────────────────────────────

const LINE_SONGS = ["D G A D", "C Am F G", "Am F C G", "Dm7 G7 Cmaj7 A7", "C G Am F C G F C", "Bb Eb F Gm"];

test("línea melódica: digitaciones de verdad, y la línea es la voz que dice ser", () => {
  const open = TUNINGS[0].midis;
  for (const text of LINE_SONGS) {
    const prog = parseProgression(text);
    for (const voice of ["top", "inner"]) {
      const cards = melodicArrangements(guitarDb, prog, 7, voice);
      assert.ok(cards.length >= 5, `${text}, ${voice}: solo ${cards.length} cejillas`);
      for (const { capo, lines } of cards) for (const a of lines) {
        assert.equal(a.steps.length, prog.length);
        a.steps.forEach((s, i) => {
          const where = `${text}, ${voice}, cejilla ${capo}, ${s.shape}`;
          assert.equal(Chord.get(s.sounding).tonic, prog[i].tonic, where);
          assert.ok(findShape(guitarDb, s.shape).positions.includes(s.position), `${where}: no está en la base de datos`);
          assert.ok(s.frets.every(f => capo + f <= MAX_FRET), `${where}: se sale del mástil`);
          const tones = Chord.get(s.sounding).notes.map(Note.chroma);
          assert.ok(tones.includes(a.notes[i] % 12), `${where}: ${s.note} no es de ${s.sounding}`);
          // La cuerda señalada suena, y da justo la nota de la línea.
          assert.ok(s.frets[s.string] >= 0, `${where}: cuerda muda`);
          assert.equal(open[s.string] + capo + s.frets[s.string], a.notes[i], where);
          const sounding = s.frets.flatMap((f, k) => (f < 0 ? [] : [open[k] + capo + f])).sort((x, y) => y - x);
          assert.equal(sounding[a.seat], a.notes[i], `${where}: no es la voz ${a.seat + 1}`);
          if (voice === "top") assert.equal(a.seat, 0);
          else assert.ok(a.notes[i] < sounding[0] && a.notes[i] > sounding.at(-1), `${where}: no va por dentro`);
        });
      }
    }
  }
});

test("línea melódica: frases, no escalas ni notas clavadas, y distintas entre sí", () => {
  for (const text of LINE_SONGS) {
    for (const voice of ["top", "inner"]) {
      const cards = melodicArrangements(guitarDb, parseProgression(text), 7, voice);
      const best = cards[0].lines[0];
      assert.ok(best.turns >= 1, `${text}, ${voice}: ${best.line.join(" ")} no cambia de dirección`);
      assert.ok(best.paces + best.leaps > best.held, `${text}, ${voice}: casi no se mueve`);
      assert.ok(best.widest <= 9, `${text}, ${voice}: salto de ${best.widest}`);
      // Las tres tarjetas que se ven de entrada no son la misma frase.
      const shown = cards.slice(0, 3).map(c => c.lines[0].line.join(" "));
      assert.equal(new Set(shown).size, 3, `${text}, ${voice}: ${shown.join(" / ")}`);
      // Y dentro de una cejilla tampoco se repiten.
      for (const c of cards) assert.equal(new Set(c.lines.map(l => l.notes.join())).size, c.lines.length);
    }
  }
  // Por dentro se busca que la de arriba no acompañe: pasa en la mayoría.
  const inner = LINE_SONGS.map(t => melodicArrangements(guitarDb, parseProgression(t), 7, "inner")[0].lines[0]);
  const sum = k => inner.reduce((n, a) => n + a[k], 0);
  assert.ok(sum("apart") > (sum("paces") + sum("leaps")) / 2);
});

test("línea melódica: es otra respuesta que las de línea y la de movimiento mínimo", () => {
  const prog = parseProgression("D G A D");
  const frets = a => a.steps.map(s => s.frets.join()).join(" ");
  const line = melodicArrangements(guitarDb, prog)[0];
  for (const id of ["descending", "ascending", "pedal", "minimal"]) {
    const same = capoArrangements(guitarDb, prog, 7, PRESETS.find(p => p.id === id)).find(a => a.capo === line.capo);
    assert.notEqual(frets(same), frets(line.lines[0]), id);
  }
  assert.ok(!PRESETS.some(p => p.id === "melodic"), "los seis de siempre no cambian");
});

test("línea melódica: un solo acorde no rompe nada", () => {
  for (const voice of ["top", "inner"]) assert.ok(melodicArrangements(guitarDb, parseProgression("C"), 7, voice)[0].lines[0].line.length === 1);
});

// ── De Melodía a la progresión ──────────────────────────────────────────────

test("enviar a progresión: lo que sale lo leen todas las herramientas", () => {
  for (const melody of ["D4 F#4 A4 C#5 B4 A4", "A4 C5 B4 G4 E4 A4", "Eb4 Gb4 Bb4 Ab4"]) {
    const fragments = fragmentsOf(lineOf(melody));
    for (const a of APPROACHES) {
      const path = pathFor(fragments, D_MAJOR, approach(a.id), STANDARD);
      const symbols = progressionOf(path, fragments, STANDARD);
      assert.equal(symbols.length, path.length);
      // El camino de verdad: el campo, y la URL ida y vuelta.
      const back = decodeURIComponent(encodeURIComponent(symbols.join("-"))).replaceAll("-", " ");
      const progression = parseProgression(back);
      assert.deepEqual(progression.map(c => c.symbol), symbols);
      symbols.forEach((s, i) => {
        const [chord, bass] = s.split("/");
        assert.equal(chord, path[i].symbol, "la tensión se conserva");
        const low = noteName(Math.min(...path[i].midis));
        if (bass) assert.equal(bass, low, `${s}: el bajo es ${low}`);
        else if (path[i].midis.some(m => m % 12 === Note.chroma(progression[i].tonic))) assert.equal(Note.chroma(low), Note.chroma(progression[i].tonic), s);
      });
      const drawn = symbols.every(s => findShape(guitarDb, s));
      assert.equal(capoArrangements(guitarDb, progression).length > 0, drawn, back);
      assert.equal(melodicArrangements(guitarDb, progression).length > 0, drawn, back);
      assert.equal(tuningArrangements(progression, [TUNINGS[0]]).length, 1, back);
      assert.ok(suggest(progression));
    }
  }
});

test("enviar a progresión: inversiones, huecos y acordes retocados", () => {
  const [f] = fragmentsOf(lineOf("G4"));
  const steps = [
    { symbol: "C", frets: [0, 3, 2, 0, 1, 0] },                        // C/E
    null,                                                             // sin acorde
    { symbol: null, under: "G7", frets: [3, -1, -1, 0, -1, 3] },       // solo soles: no es un acorde
    { symbol: null, under: "C", frets: [-1, 0, 2, 2, 1, 0] },          // retocado hasta sonar Am
  ];
  assert.deepEqual(progressionOf(steps, steps.map(() => f), STANDARD), ["C/E", "G7", "Am"]);
});

test("poner un acorde donde falta: se nota y es una propuesta de ese trozo", () => {
  const fragments = fragmentsOf(lineOf("C4 E4 G4 C5 A4 F4"), { everyNote: true });
  const chosen = fragments.map(() => null);
  fragments.forEach((f, k) => {
    const v = chordFor(fragments, k, chosen, D_MAJOR, DEFAULTS, STANDARD);
    assert.ok(v && v.frets.length === 6);
    if (k) assert.notEqual(v.symbol, chosen[k - 1].symbol, "un cambio que no cambia no se oye");
    chosen[k] = v;
  });
  const middle = chordFor(fragments, 2, chosen.with(2, null), D_MAJOR, DEFAULTS, STANDARD);
  assert.ok(![chosen[1].symbol, chosen[3].symbol].includes(middle.symbol));
});

test("enviar a progresión: un acorde sin diagrama va como el más parecido, y Cejilla no se queda en blanco", () => {
  const has = s => !!findShape(guitarDb, s), C = { tonic: 0, mode: "major" };
  assert.equal(drawableFor("E5/B", C, has), "Em/B");
  assert.equal(drawableFor("F5", C, has), "F");
  assert.equal(drawableFor("A9sus4", C, has), "A7sus4");
  assert.equal(drawableFor("Fmaj7#11", C, has), "Fmaj7");
  assert.equal(drawableFor("Am9/G", C, has), "Am9/G", "lo que tiene diagrama no se toca");
  for (const symbol of ["Ebsus2/Bb", "C5", "G#5/D#", "Gadd9/A", "C7sus4/G", "D9sus4/A"]) assert.ok(has(drawableFor(symbol, C, has)), symbol);
  assert.equal(findShape(guitarDb, "Gadd9/A").name, findShape(guitarDb, "Gadd9").name);
  const sent = ["F/A", "Am", "Em7/B", "G6", "E5/B"].map(s => drawableFor(s, C, has));
  assert.ok(capoArrangements(guitarDb, parseProgression(sent.join(" "))).length > 0);
});
