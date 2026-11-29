/**
 * Exports DiArMaqAr data (tuning systems, ajnās, maqāmāt) into a compact JSON
 * file for the tone-chain visualisation. It reuses DiArMaqAr's own
 * transposition engine, so every jins transposition and every jins embedded in
 * a maqām is exactly what the DiArMaqAr site computes.
 *
 * Run from the DiArMaqAr-main folder:
 *   npx tsx --tsconfig tsconfig.json ../maqam-chain/build-data.ts
 */
import { writeFileSync, mkdirSync, rmSync } from "fs";
import { join } from "path";
import { getTuningSystems, getAjnas, getMaqamat } from "@/functions/import";
import getTuningSystemPitchClasses from "@/functions/getTuningSystemPitchClasses";
import { calculateJinsTranspositions, calculateMaqamTranspositions } from "@/functions/transpose";
import PitchClass from "@/models/PitchClass";
import { Jins } from "@/models/Jins";

const tuningSystems = getTuningSystems();
const ajnas = getAjnas();
const maqamat = getMaqamat();

// Every tone is identified by its position in the tuning system's full
// 4-octave pitch-class list.
const indexer = (all: PitchClass[]) => {
  const key = (pc: PitchClass) => `${pc.octave}:${pc.pitchClassIndex}`;
  const map = new Map(all.map((pc, i) => [key(pc), i]));
  return (pc: PitchClass) => {
    const i = map.get(key(pc));
    if (i === undefined) throw new Error(`Unknown pitch class ${pc.noteName}`);
    return i;
  };
};

const out: any = {
  generated: new Date().toISOString(),
  ajnas: ajnas.map((j) => ({ id: j.getId(), name: j.getName(), notes: j.getNoteNames() })),
  maqamat: maqamat.map((m) => ({ id: m.getId(), name: m.getName() })),
  systems: [] as any[],
};

for (const ts of tuningSystems) {
  for (const set of ts.getNoteNameSets()) {
    const startingNote = set[0];
    let all: PitchClass[];
    try {
      all = getTuningSystemPitchClasses(ts, startingNote);
    } catch {
      continue;
    }
    if (!all.length) continue;
    const idx = indexer(all);
    const base = parseFloat(all[0].cents);

    const tones = all.map((pc) => [pc.noteName, Math.round((parseFloat(pc.cents) - base) * 10) / 10, pc.octave, pc.englishName ?? ""]);

    // Ajnās: every transposition, first entry flagged as the base form.
    const jinsOut: Record<string, any[]> = {};
    for (const j of ajnas) {
      const tr = calculateJinsTranspositions(all, j, true);
      if (!tr.length) continue;
      jinsOut[j.getId()] = tr.map((t) => [t.jinsPitchClasses.map(idx), t.isBaseForm ? 1 : 0]);
    }

    // Maqāmāt: every transposition with ascending/descending tones and the
    // ajnās found on each degree.
    const encodeAjnas = (perDegree: Jins[][] | undefined) => {
      const list: any[] = [];
      (perDegree ?? []).forEach((matches) => {
        for (const m of matches) list.push([m.jinsId, m.jinsPitchClasses.map(idx)]);
      });
      return list;
    };
    const maqamOut: Record<string, any[]> = {};
    for (const m of maqamat) {
      const tr = calculateMaqamTranspositions(all, ajnas, m, true);
      if (!tr.length) continue;
      maqamOut[m.getId()] = tr.map((t) => ({
        b: t.isBaseForm ? 1 : 0,
        a: t.ascendingPitchClasses.map(idx),
        d: t.descendingPitchClasses.map(idx),
        aj: encodeAjnas(t.ascendingMaqamAjnas),
        dj: encodeAjnas(t.descendingMaqamAjnas),
      }));
    }

    out.systems.push({
      id: `${ts.getId()}|${startingNote}`,
      label: `${ts.getCreatorEnglish()} (${ts.getYear() || "n.d."}) ${ts.getTitleEnglish()} — from ${startingNote}`,
      perOctave: ts.getOriginalPitchClassValues().length,
      tones,
      ajnas: jinsOut,
      maqamat: maqamOut,
    });
    console.log(`${ts.getId()} / ${startingNote}: ${Object.keys(jinsOut).length} ajnās, ${Object.keys(maqamOut).length} maqāmāt`);
  }
}

// One small index file, plus one file per tuning system that the page loads
// on demand (plain <script> files so the page also works when opened from disk).
const dir = join(__dirname, "data");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir);
const systems = out.systems as any[];
out.systems = systems.map((s, i) => ({ id: s.id, label: s.label, file: `system-${i}.js`, maqamCount: Object.keys(s.maqamat).length }));
writeFileSync(join(dir, "index.js"), `window.MAQAM_INDEX = ${JSON.stringify(out)};\n`);
systems.forEach((s, i) => writeFileSync(join(dir, `system-${i}.js`), `window.MAQAM_SYSTEMS = window.MAQAM_SYSTEMS || {};\nwindow.MAQAM_SYSTEMS[${JSON.stringify(s.id)}] = ${JSON.stringify(s)};\n`));
console.log(`wrote ${systems.length} system files to data/`);
