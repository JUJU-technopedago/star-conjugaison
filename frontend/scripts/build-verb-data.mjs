// Génère src/data/verbs.slim.js à partir de src/data/verbs.json (~21 Mo, 10 900 verbes) :
// ne garde que les verbes de la base Excel et les temps utilisés par les niveaux CECRL.
// Lancé automatiquement avant dev / build / test (voir package.json).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GLOBAL_ALLOWED_VERBS, LEVEL_ALLOWED_VERBS } from '../src/config/verbBase.generated.js';
import { LEVEL_RULES } from '../src/config/cecrl.js';
import { lemmaKey, normalizeKey } from '../src/services/normalize.js';

const sourcePath = fileURLToPath(new URL('../src/data/verbs.json', import.meta.url));
const targetPath = fileURLToPath(new URL('../src/data/verbs.slim.js', import.meta.url));

const bareKey = (lemma) => lemmaKey(String(lemma ?? '').trim().replace(/^(se\s+|s['’]\s*)/i, ''));

const wantedLemmas = new Set(
  [...GLOBAL_ALLOWED_VERBS, ...Object.values(LEVEL_ALLOWED_VERBS).flat()].map(bareKey)
);

const wantedTenses = new Set(
  Object.values(LEVEL_RULES).flatMap((rule) => rule.pools.map((pool) => `${normalizeKey(pool.mood)}::${normalizeKey(pool.tense)}`))
);

const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
const slim = [];
const seen = new Set();

for (const entry of source) {
  const lemma = entry?.Infinitif?.['Présent']?.[0];
  const key = bareKey(lemma);
  if (!wantedLemmas.has(key) || seen.has(key)) {
    continue;
  }
  seen.add(key);

  const kept = { Infinitif: { 'Présent': [lemma] } };
  for (const [mood, tenses] of Object.entries(entry)) {
    if (!tenses || typeof tenses !== 'object') {
      continue;
    }
    for (const [tense, forms] of Object.entries(tenses)) {
      if (wantedTenses.has(`${normalizeKey(mood)}::${normalizeKey(tense)}`)) {
        kept[mood] ??= {};
        kept[mood][tense] = forms;
      }
    }
  }
  slim.push(kept);
}

// Corrections des erreurs connues de la source (voir verb-corrections.json).
const COMPOUND_TENSES = new Set([
  'indicatif::passe compose', 'indicatif::plus que parfait', 'indicatif::passe anterieur', 'indicatif::futur anterieur',
  'subjonctif::passe', 'subjonctif::plus que parfait', 'conditionnel::passe 1ere forme', 'conditionnel::passe 2eme forme'
]);
const corrections = JSON.parse(readFileSync(fileURLToPath(new URL('./verb-corrections.json', import.meta.url)), 'utf8'));
let correctedForms = 0;

for (const [lemma, correction] of Object.entries(corrections)) {
  if (lemma.startsWith('_')) {
    continue;
  }
  const entry = slim.find((verb) => verb.Infinitif['Présent'][0] === lemma);
  if (!entry) {
    continue; // verbe absent de la base : rien à corriger
  }

  for (const { mood, tense, index, from, to } of correction.forms ?? []) {
    const forms = entry[mood]?.[tense];
    if (forms?.[index] !== from) {
      throw new Error(`[build-verb-data] ${lemma} ${mood} ${tense}[${index}] : « ${from} » attendu, « ${forms?.[index]} » trouvé`);
    }
    forms[index] = to;
    correctedForms += 1;
  }

  if (correction.participle) {
    const { from, to } = correction.participle;
    let replaced = 0;
    for (const [mood, tenses] of Object.entries(entry)) {
      for (const [tense, forms] of Object.entries(tenses)) {
        if (!COMPOUND_TENSES.has(`${normalizeKey(mood)}::${normalizeKey(tense)}`)) {
          continue;
        }
        tenses[tense] = forms.map((form) => {
          if (form === from || form.startsWith(from)) {
            replaced += 1;
            return to + form.slice(from.length);
          }
          return form;
        });
      }
    }
    if (replaced === 0) {
      throw new Error(`[build-verb-data] ${lemma} : participe « ${from} » introuvable`);
    }
    correctedForms += replaced;
  }
}

const missing = [...wantedLemmas].filter((key) => !seen.has(key));
if (missing.length > 0) {
  console.error(`[build-verb-data] Verbes de la base absents de verbs.json : ${missing.join(', ')}`);
  process.exitCode = 1;
}

// JSON.parse sur une chaîne est plus rapide à analyser qu'un littéral JS équivalent.
const output = [
  '// Généré par scripts/build-verb-data.mjs à partir de verbs.json. Ne pas modifier à la main.',
  `export default JSON.parse(${JSON.stringify(JSON.stringify(slim))});`,
  ''
].join('\n');

writeFileSync(targetPath, output);
console.log(`[build-verb-data] ${slim.length} verbes, ${wantedTenses.size} temps, ${correctedForms} formes corrigées → ${(output.length / 1024).toFixed(0)} Ko`);
