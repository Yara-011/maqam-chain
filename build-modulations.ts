/**
 * Exports al-Shawwā's jins modulations for every maqām transposition, using
 * DiArMaqAr's own modulate() function. Output goes to data-mod/, one file per
 * tuning system, named to match the existing data/system-N.js files. The
 * existing data/ folder is read for the file names but never written.
 *
 * Run from the DiArMaqAr-main folder:
 *   npx tsx --tsconfig tsconfig.json ../maqam-chain/build-modulations.ts
 */
import { writeFileSync, mkdirSync, readFileSync } from "fs";
import { join } from "path";
import { getTuningSystems, getAjnas, getMaqamat } from "@/functions/import";
import getTuningSystemPitchClasses from "@/functions/getTuningSystemPitchClasses";
import { calculateJinsTranspositions, calculateMaqamTranspositions } from "@/functions/transpose";
import modulate from "@/functions/modulate";
import PitchClass from "@/models/PitchClass";
import { Jins, AjnasModulations } from "@/models/Jins";

const tuningSystems = getTuningSystems();
const ajnas = getAjnas();
const maqamat = getMaqamat();

// Same system ids and file numbers as data/index.js.
const indexSrc = readFileSync(join(__dirname, "data", "index.js"), "utf8");
const INDEX = JSON.parse(indexSrc.slice(indexSrc.indexOf("{"), indexSrc.lastIndexOf("}") + 1));
const fileOf = new Map<string, string>(INDEX.systems.map((s: any) => [s.id, s.file]));

const indexer = (all: PitchClass[]) => {
  const key = (pc: PitchClass) => `${pc.octave}:${pc.pitchClassIndex}`;
  const map = new Map(all.map((pc, i) => [key(pc), i]));
  return (pc: PitchClass) => {
    const i = map.get(key(pc));
    if (i === undefined) throw new Error(`Unknown pitch class ${pc.noteName}`);
    return i;
  };
};

// Rule codes: 1 tonic, 3 third, 3a niṣf below third, 4 fourth, 5 fifth,
// 6a sixth ascending, 6d sixth descending, 6n sixth when no third.
const BUCKETS: [keyof AjnasModulations, string][] = [
  ["modulationsOnFirstDegree", "1"],
  ["modulationsOnThirdDegree", "3"],
  ["modulationsOnAltThirdDegree", "3a"],
  ["modulationsOnFourthDegree", "4"],
  ["modulationsOnFifthDegree", "5"],
  ["modulationsOnSixthDegreeAsc", "6a"],
  ["modulationsOnSixthDegreeDesc", "6d"],
  ["modulationsOnSixthDegreeIfNoThird", "6n"],
];

const outDir = join(__dirname, "data-mod");
mkdirSync(outDir, { recursive: true });
let written = 0;

for (const ts of tuningSystems) {
  for (const set of ts.getNoteNameSets()) {
    const startingNote = set[0];
    const id = `${ts.getId()}|${startingNote}`;
    const file = fileOf.get(id);
    if (!file) continue;
    let all: PitchClass[];
    try {
      all = getTuningSystemPitchClasses(ts, startingNote);
    } catch {
      continue;
    }
    if (!all.length) continue;
    const idx = indexer(all);

    const jinsCache = new Map<string, Jins[]>();
    for (const j of ajnas) jinsCache.set(j.getId(), calculateJinsTranspositions(all, j, true, 5));

    const out: Record<string, any[]> = {};
    for (const m of maqamat) {
      const trs = calculateMaqamTranspositions(all, ajnas, m, true);
      if (!trs.length) continue;
      out[m.getId()] = trs.map((t) => {
        const mods = modulate(all, ajnas, maqamat, t, true, 5, undefined, jinsCache) as AjnasModulations;
        // One entry per distinct jins placement, listing every rule that allows it.
        const byKey = new Map<string, [string[], string, number[]]>();
        for (const [bucket, code] of BUCKETS) {
          for (const j of (mods[bucket] as Jins[]) || []) {
            const tones = j.jinsPitchClasses.map(idx);
            const k = j.jinsId + ":" + tones.join(",");
            if (!byKey.has(k)) byKey.set(k, [[], j.jinsId, tones]);
            const e = byKey.get(k)!;
            if (!e[0].includes(code)) e[0].push(code);
          }
        }
        return {
          a0: idx(t.ascendingPitchClasses[0]), // to check alignment with data/
          n3: mods.noteNameNisfBelowThird || "",
          m: [...byKey.values()].map(([rules, jid, tones]) => [rules.join(" "), jid, tones]),
        };
      });
    }
    const name = file.replace("system-", "mod-");
    writeFileSync(
      join(outDir, name),
      `window.MAQAM_MODS = window.MAQAM_MODS || {};\nwindow.MAQAM_MODS[${JSON.stringify(id)}] = ${JSON.stringify(out)};\n`
    );
    written++;
    console.log(`${id}: ${Object.keys(out).length} maqāmāt -> ${name}`);
  }
}
console.log(`wrote ${written} files to data-mod/`);
