import { LEVEL_RULES } from '../config/cecrl.js';
import { GLOBAL_ALLOWED_VERBS } from '../config/allowedVerbs.js';
import { group1verbs as a1Group1Verbs, group2verbs as a1Group2Verbs, group3verbs as a1Group3Verbs } from '../config/a1Verbs.js';
import { A2_ALLOWED_VERBS } from '../config/a2Verbs.js';
import { B1_ALLOWED_VERBS } from '../config/b1Verbs.js';
import { B2_ALLOWED_VERBS } from '../config/b2Verbs.js';
import { C1_ALLOWED_VERBS } from '../config/c1Verbs.js';
import { IMPERSONAL_LEMMAS, PRONOMINAL_LEMMAS, VERB_BASE } from '../config/verbBase.generated.js';
import { detectVerbGroup, normalizeSelectedVerbGroups } from '../config/verbGroups.js';
import { lemmaKey, normalizeKey } from './normalize.js';
import { elidesBefore } from './elision.js';
import verbs from './verbesData.js';

const QUESTION_TTL_MS = 1000 * 60 * 10;
const questionStore = new Map();
const recentLemmaByScope = new Map();
const MAX_RECENT_LEMMAS = 4;
const DEFAULT_MODE = 'trouver_conjugaison';
const GROUP_KEY_BY_NUMBER = {
  1: 'group1',
  2: 'group2',
  3: 'group3'
};

const GAME_MODES = {
  trouver_conjugaison: { label: 'Trouver la conjugaison' },
  battre_la_montre: { label: 'Battre la montre', timeLimitSeconds: 12 },
  trouver_le_temps: { label: 'Trouver le temps' },
  trouver_infinitif: { label: "Trouver l'infinitif" }
};

const SIX_PERSON_LABELS = ['je', 'tu', 'il/elle', 'nous', 'vous', 'ils/elles'];
const THREE_PERSON_IMPERATIVE_LABELS = ['tu', 'nous', 'vous'];
const SINGULAR_PERSONS = new Set(['je', 'tu', 'il/elle']);
const AUXILIARY_CONJUGATIONS = {
  avoir: {
    present: ['ai', 'as', 'a', 'avons', 'avez', 'ont'],
    imparfait: ['avais', 'avais', 'avait', 'avions', 'aviez', 'avaient'],
    passeSimple: ['eus', 'eus', 'eut', 'eûmes', 'eûtes', 'eurent'],
    futurSimple: ['aurai', 'auras', 'aura', 'aurons', 'aurez', 'auront'],
    subjonctifPresent: ['aie', 'aies', 'ait', 'ayons', 'ayez', 'aient'],
    subjonctifImparfait: ['eusse', 'eusses', 'eût', 'eussions', 'eussiez', 'eussent'],
    conditionnelPresent: ['aurais', 'aurais', 'aurait', 'aurions', 'auriez', 'auraient']
  },
  etre: {
    present: ['suis', 'es', 'est', 'sommes', 'êtes', 'sont'],
    imparfait: ['étais', 'étais', 'était', 'étions', 'étiez', 'étaient'],
    passeSimple: ['fus', 'fus', 'fut', 'fûmes', 'fûtes', 'furent'],
    futurSimple: ['serai', 'seras', 'sera', 'serons', 'serez', 'seront'],
    subjonctifPresent: ['sois', 'sois', 'soit', 'soyons', 'soyez', 'soient'],
    subjonctifImparfait: ['fusse', 'fusses', 'fût', 'fussions', 'fussiez', 'fussent'],
    conditionnelPresent: ['serais', 'serais', 'serait', 'serions', 'seriez', 'seraient']
  }
};
const COMPOUND_TENSE_BASES = {
  'indicatif:passe compose': 'present',
  'indicatif:plus que parfait': 'imparfait',
  'indicatif:passe anterieur': 'passeSimple',
  'indicatif:futur anterieur': 'futurSimple',
  'subjonctif:passe': 'subjonctifPresent',
  'subjonctif:plus que parfait': 'subjonctifImparfait',
  'conditionnel:passe 1ere forme': 'conditionnelPresent',
  'conditionnel:passe 2eme forme': 'subjonctifImparfait'
};
const REFLEXIVE_PRONOUN_BY_PERSON = {
  je: { full: 'me', elided: "m'" },
  tu: { full: 'te', elided: "t'" },
  'il/elle': { full: 'se', elided: "s'" },
  nous: { full: 'nous', elided: 'nous' },
  vous: { full: 'vous', elided: 'vous' },
  'ils/elles': { full: 'se', elided: "s'" }
};
// Pronominaux dont le pronom est complément indirect : participe invariable
// (« ils se sont parlé », « elles se sont demandé »).
const INVARIABLE_PRONOMINAL_PARTICIPLES = new Set(['complaire', 'demander', 'parler']);
// Verbes à double auxiliaire (être sans COD, avoir avec COD). Cette liste fait foi,
// y compris contre la base Excel : seuls ces verbes acceptent les deux auxiliaires.
const DUAL_AUXILIARY_LEMMAS = new Set([
  'monter', 'remonter',
  'descendre', 'redescendre',
  'entrer', 'rentrer',
  'sortir', 'ressortir',
  'passer', 'repasser',
  'retourner'
]);

// ---------------------------------------------------------------------------
// Lexique (source de vérité : base_verbes.xlsx → verbBase.generated.js)
// ---------------------------------------------------------------------------

const REFLEXIVE_PREFIX = /^(se\s+|s['’]\s*)/i;

function hasReflexivePrefix(lemma) {
  return REFLEXIVE_PREFIX.test(String(lemma ?? '').trim());
}

function bareKey(lemma) {
  return lemmaKey(String(lemma ?? '').trim().replace(REFLEXIVE_PREFIX, ''));
}

const PLAIN_BASE = new Map();
const PRONOMINAL_BASE = new Map();

for (const entry of VERB_BASE) {
  const key = bareKey(entry?.infinitif);
  if (!key) {
    continue;
  }
  const isPronominal = Boolean(entry.pronominal) || hasReflexivePrefix(entry.infinitif);
  (isPronominal ? PRONOMINAL_BASE : PLAIN_BASE).set(key, entry);
}

for (const lemma of PRONOMINAL_LEMMAS) {
  const key = bareKey(lemma);
  if (key && !PRONOMINAL_BASE.has(key)) {
    PRONOMINAL_BASE.set(key, { infinitif: lemma, pronominal: true, auxiliaire1: 'être' });
  }
}

const NORMALIZED_IMPERSONAL_LEMMAS = new Set(Array.from(IMPERSONAL_LEMMAS, (lemma) => bareKey(lemma)));
// Verbes naturels seulement à la 3e personne (« ça coûte », « ils durent ») :
// pas de « je concerne », « nous survenons » ni d'impératif.
const THIRD_PERSON_ONLY_LEMMAS = new Set(['concerner', 'coûter', 'durer', 'émerger', 'survenir']);
const THIRD_PERSON_INDEXES = new Set([2, 5]);

/**
 * Résout un lemme autorisé (« se laver », « s'amuser », « laver », « souvenir »)
 * en variante : verbe de base + emploi pronominal ou non + fiche Excel.
 */
function resolveVariant(lemma) {
  const key = bareKey(lemma);
  if (!key) {
    return null;
  }

  let pronominal;
  if (hasReflexivePrefix(lemma)) {
    pronominal = true;
  } else if (PLAIN_BASE.has(key)) {
    pronominal = false;
  } else {
    pronominal = PRONOMINAL_BASE.has(key);
  }

  const info = (pronominal ? PRONOMINAL_BASE : PLAIN_BASE).get(key) ?? null;
  return {
    key,
    pronominal,
    info,
    variantKey: pronominal ? `se ${key}` : key
  };
}

function getVariantGroup(variant, dataLemma) {
  const info = variant.info ?? PLAIN_BASE.get(variant.key) ?? PRONOMINAL_BASE.get(variant.key);
  return GROUP_KEY_BY_NUMBER[Number(info?.groupe)] ?? detectVerbGroup(dataLemma);
}

function getDisplayLemma(variant, dataLemma) {
  const bare = String(dataLemma ?? '').trim().toLocaleLowerCase('fr-FR');
  if (!variant.pronominal) {
    return bare;
  }

  if (variant.info?.infinitif && hasReflexivePrefix(variant.info.infinitif)) {
    return String(variant.info.infinitif).trim().toLocaleLowerCase('fr-FR');
  }

  return elidesBefore(bare) ? `s'${bare}` : `se ${bare}`;
}

/** Auxiliaires acceptés ; pour les verbes à double auxiliaire (DUAL_AUXILIARY_LEMMAS), « être » est affiché en premier. */
function getAuxiliaryKeys(variant) {
  if (variant.pronominal) {
    return ['etre'];
  }

  if (DUAL_AUXILIARY_LEMMAS.has(variant.key)) {
    return ['etre', 'avoir'];
  }

  // Hors liste des doubles auxiliaires, seul l'auxiliaire principal de la base Excel compte.
  return normalizeKey(variant.info?.auxiliaire1) === 'etre' ? ['etre'] : ['avoir'];
}

// ---------------------------------------------------------------------------
// Construction des réponses attendues
// ---------------------------------------------------------------------------

function normalizeSpaces(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

function ensureLevel(level) {
  return LEVEL_RULES[level] ? level : 'A1';
}

function ensureMode(mode) {
  return mode && GAME_MODES[mode] ? mode : DEFAULT_MODE;
}

function getCompoundTenseBase(moodRaw, tenseRaw) {
  return COMPOUND_TENSE_BASES[`${normalizeKey(moodRaw)}:${normalizeKey(tenseRaw)}`] ?? null;
}

/**
 * Formes du participe selon l'auxiliaire et la personne.
 * Chaque forme porte un genre ('m' | 'f') pour vérifier l'accord avec il/elle/ils/elles.
 */
function getParticipleForms(baseParticiple, usesEtre, personLabel, invariable) {
  if (!usesEtre || invariable) {
    return [{ form: baseParticiple, gender: null }];
  }

  const masculineSingular = { form: baseParticiple, gender: 'm' };
  const feminineSingular = { form: `${baseParticiple}e`, gender: 'f' };
  const masculinePlural = { form: /[sx]$/i.test(baseParticiple) ? baseParticiple : `${baseParticiple}s`, gender: 'm' };
  const femininePlural = { form: `${baseParticiple}es`, gender: 'f' };

  if (personLabel === 'vous') {
    // « vous » de politesse : le singulier est aussi correct.
    return [masculinePlural, femininePlural, masculineSingular, feminineSingular];
  }

  return SINGULAR_PERSONS.has(personLabel)
    ? [masculineSingular, feminineSingular]
    : [masculinePlural, femininePlural];
}

/** Sujets possibles, avec le genre qu'ils imposent au participe accordé. */
function getSubjects(personLabel, nextWord) {
  switch (personLabel) {
    case 'je':
      return [{ text: elidesBefore(nextWord) ? "j'" : 'je', gender: null }];
    case 'tu':
    case 'nous':
    case 'vous':
      return [{ text: personLabel, gender: null }];
    case 'il/elle':
      return [
        { text: 'il', gender: 'm' },
        { text: 'elle', gender: 'f' },
        { text: 'on', gender: null }
      ];
    case 'ils/elles':
      return [
        { text: 'ils', gender: 'm' },
        { text: 'elles', gender: 'f' }
      ];
    default:
      return [];
  }
}

function joinWords(first, rest) {
  return normalizeSpaces(first.endsWith("'") ? `${first}${rest}` : `${first} ${rest}`);
}

function getReflexivePronoun(personLabel, nextWord) {
  const pronoun = REFLEXIVE_PRONOUN_BY_PERSON[personLabel];
  if (!pronoun) {
    return null;
  }
  return elidesBefore(nextWord) ? pronoun.elided : pronoun.full;
}

function buildPronominalImperativeAnswers(verbForm, personLabel) {
  const suffix = { tu: 'toi', nous: 'nous', vous: 'vous' }[personLabel];
  return suffix ? [`${verbForm}-${suffix}`] : [];
}

function buildExpectedAnswers(selected) {
  const { variant, personLabel } = selected;
  const compoundBase = getCompoundTenseBase(selected.moodRaw, selected.tenseRaw);

  if (!compoundBase) {
    const form = normalizeSpaces(selected.expected);
    if (!variant.pronominal) {
      return [form];
    }

    if (selected.mood === 'imperatif') {
      const imperativeAnswers = buildPronominalImperativeAnswers(form, personLabel);
      if (imperativeAnswers.length > 0) {
        return imperativeAnswers;
      }
    }

    const pronoun = getReflexivePronoun(personLabel, form);
    return pronoun ? [joinWords(pronoun, form)] : [form];
  }

  const baseParticiple = normalizeSpaces(selected.baseParticiple);
  const invariable = variant.pronominal && INVARIABLE_PRONOMINAL_PARTICIPLES.has(variant.key);
  const answers = new Set();

  for (const auxiliaryKey of getAuxiliaryKeys(variant)) {
    const auxiliaryForm = AUXILIARY_CONJUGATIONS[auxiliaryKey]?.[compoundBase]?.[selected.personIndex];
    if (!auxiliaryForm) {
      continue;
    }

    const participles = getParticipleForms(baseParticiple, auxiliaryKey === 'etre', personLabel, invariable);

    if (variant.pronominal) {
      const pronoun = getReflexivePronoun(personLabel, auxiliaryForm);
      for (const participle of participles) {
        answers.add(joinWords(pronoun ?? '', `${auxiliaryForm} ${participle.form}`));
      }
      continue;
    }

    for (const participle of participles) {
      answers.add(normalizeSpaces(`${auxiliaryForm} ${participle.form}`));
    }

    const subjects = selected.impersonal ? [{ text: 'il', gender: null }] : getSubjects(personLabel, auxiliaryForm);
    for (const subject of subjects) {
      for (const participle of participles) {
        if (subject.gender && participle.gender && subject.gender !== participle.gender) {
          continue;
        }
        answers.add(joinWords(subject.text, `${auxiliaryForm} ${participle.form}`));
      }
    }
  }

  return answers.size > 0 ? Array.from(answers) : [baseParticiple];
}

function buildQuestionByMode(mode, selected) {
  const displayLemma = selected.displayLemma;

  if (mode === 'trouver_le_temps') {
    return {
      prompt: `Trouve le temps de "${selected.expected}" (${selected.displayPerson}) pour ${displayLemma}`,
      expected: selected.tenseRaw,
      matchStrategy: 'key',
      details: {
        conjugatedForm: selected.expected,
        person: selected.displayPerson,
        displayLemma
      }
    };
  }

  if (mode === 'trouver_infinitif') {
    return {
      prompt: `Trouve l'infinitif de "${selected.expected}" (${selected.displayPerson}, ${selected.moodRaw} ${selected.tenseRaw})`,
      expected: displayLemma,
      matchStrategy: 'key',
      details: {
        conjugatedForm: selected.expected,
        person: selected.displayPerson,
        mood: selected.moodRaw,
        tense: selected.tenseRaw,
        displayLemma
      }
    };
  }

  const expectedAnswers = buildExpectedAnswers(selected);
  const moodLower = String(selected.moodRaw).toLocaleLowerCase('fr-FR');
  const article = moodLower === 'conditionnel' || moodLower === 'subjonctif' ? 'au ' : "à l'";

  return {
    prompt: `Conjugue le verbe "${displayLemma.toLocaleUpperCase('fr-FR')}" ${article}${moodLower} ${String(selected.tenseRaw).toLocaleLowerCase('fr-FR')}, à la personne "${selected.displayPerson}"`,
    expected: expectedAnswers[0],
    acceptedAnswers: expectedAnswers,
    matchStrategy: 'text',
    details: {
      person: selected.displayPerson,
      mood: selected.moodRaw,
      tense: selected.tenseRaw,
      displayLemma
    }
  };
}

function isAnswerCorrect(expected, answer) {
  const candidates = Array.isArray(expected) ? expected : [expected];
  const cleanAnswer = normalizeSpaces(answer);
  return candidates.some((candidate) => normalizeSpaces(candidate) === cleanAnswer);
}

function cleanExpiredQuestions() {
  const now = Date.now();
  for (const [id, value] of questionStore.entries()) {
    if (now - value.createdAt > QUESTION_TTL_MS) {
      questionStore.delete(id);
    }
  }
}

// ---------------------------------------------------------------------------
// Index des conjugaisons (construit une seule fois) et candidats (mis en cache)
// ---------------------------------------------------------------------------

function getLemma(entry) {
  return (
    entry?.infinitif?.['présent']?.[0] ??
    entry?.Infinitif?.['Présent']?.[0] ??
    entry?.infinitif?.['Present']?.[0] ??
    entry?.Infinitif?.['Present']?.[0] ??
    null
  );
}

function isStringArray(forms, length) {
  return Array.isArray(forms) && forms.length === length && forms.every((form) => typeof form === 'string');
}

function getPersonLabelsForTense(moodKey, forms) {
  if (isStringArray(forms, 6)) {
    return SIX_PERSON_LABELS;
  }

  if (moodKey === 'imperatif' && isStringArray(forms, 3)) {
    return THREE_PERSON_IMPERATIVE_LABELS;
  }

  return null;
}

function getAllowedPersonIndexes(variant, moodKey, formsLength) {
  if (!variant.pronominal && THIRD_PERSON_ONLY_LEMMAS.has(variant.key)) {
    if (moodKey === 'imperatif') {
      return new Set();
    }
    return formsLength === 6 ? THIRD_PERSON_INDEXES : null;
  }

  if (!NORMALIZED_IMPERSONAL_LEMMAS.has(variant.key)) {
    return null;
  }

  if (moodKey === 'imperatif') {
    return new Set();
  }

  return formsLength === 6 ? new Set([2]) : null;
}

function buildTenseIndex(entry) {
  const index = [];
  for (const [moodName, moodValue] of Object.entries(entry)) {
    if (!moodValue || typeof moodValue !== 'object') {
      continue;
    }
    const moodKey = normalizeKey(moodName);
    for (const [tenseName, forms] of Object.entries(moodValue)) {
      const personLabels = getPersonLabelsForTense(moodKey, forms);
      if (!personLabels) {
        continue;
      }
      index.push({
        mood: moodKey,
        tense: normalizeKey(tenseName),
        moodRaw: moodName,
        tenseRaw: tenseName,
        forms,
        personLabels
      });
    }
  }
  return index;
}

let entryIndex = null;

/** lemme normalisé → { lemma, tenses } ; construit au premier appel uniquement. */
function getEntryIndex() {
  if (entryIndex) {
    return entryIndex;
  }

  entryIndex = new Map();
  for (const raw of verbs ?? []) {
    const lemma = getLemma(raw);
    const key = lemmaKey(lemma);
    if (!key || entryIndex.has(key)) {
      continue;
    }
    const tenses = buildTenseIndex(raw);
    if (tenses.length > 0) {
      entryIndex.set(key, { lemma, tenses });
    }
  }
  return entryIndex;
}

const A1_ALLOWED_VERBS = [...a1Group1Verbs, ...a1Group2Verbs, ...a1Group3Verbs];
const LEVEL_ALLOWED_VERBS = {
  A1: A1_ALLOWED_VERBS,
  A2: A2_ALLOWED_VERBS,
  B1: B1_ALLOWED_VERBS,
  B2: B2_ALLOWED_VERBS,
  C1: C1_ALLOWED_VERBS
};

// Niveaux cumulatifs : chaque niveau reprend les verbes des niveaux précédents
// (un élève B1 conjugue aussi « être » ou « aller » aux temps du B1).
const CUMULATIVE_ALLOWED_VERBS = (() => {
  const result = {};
  const accumulated = [];
  for (const level of Object.keys(LEVEL_RULES)) {
    accumulated.push(...(LEVEL_ALLOWED_VERBS[level] ?? []));
    result[level] = [...new Set(accumulated)];
  }
  return result;
})();

function getAllowedLemmasForLevel(level) {
  const levelLemmas = CUMULATIVE_ALLOWED_VERBS[level];
  return Array.isArray(levelLemmas) && levelLemmas.length > 0 ? levelLemmas : GLOBAL_ALLOWED_VERBS;
}

function poolSignature(poolDefinitions) {
  return (poolDefinitions ?? [])
    .map((pool) => `${normalizeKey(pool?.mood)}::${normalizeKey(pool?.tense)}`)
    .sort()
    .join('|');
}

const MAX_CACHED_CANDIDATE_SETS = 64;
const candidateCache = new Map();

function buildCandidates(poolDefinitions, allowedLemmas, verbGroups) {
  const index = getEntryIndex();
  const poolKeys = new Set(poolDefinitions.map((pool) => `${normalizeKey(pool?.mood)}::${normalizeKey(pool?.tense)}`));
  const groupSet = new Set(verbGroups);
  const seenVariants = new Set();
  const candidates = [];

  for (const lemma of allowedLemmas) {
    const variant = resolveVariant(lemma);
    if (!variant || seenVariants.has(variant.variantKey)) {
      continue;
    }
    seenVariants.add(variant.variantKey);

    const entry = index.get(variant.key);
    if (!entry) {
      continue;
    }

    if (groupSet.size > 0 && !groupSet.has(getVariantGroup(variant, entry.lemma))) {
      continue;
    }

    const displayLemma = getDisplayLemma(variant, entry.lemma);
    const impersonal = NORMALIZED_IMPERSONAL_LEMMAS.has(variant.key);

    for (const tense of entry.tenses) {
      if (!poolKeys.has(`${tense.mood}::${tense.tense}`)) {
        continue;
      }

      const allowedPersonIndexes = getAllowedPersonIndexes(variant, tense.mood, tense.forms.length);
      const baseParticiple = variant.info?.participePasse || tense.forms[0];

      for (let personIndex = 0; personIndex < tense.forms.length; personIndex += 1) {
        if (allowedPersonIndexes && !allowedPersonIndexes.has(personIndex)) {
          continue;
        }

        candidates.push({
          lemma: entry.lemma,
          displayLemma,
          variant,
          mood: tense.mood,
          tense: tense.tense,
          moodRaw: tense.moodRaw,
          tenseRaw: tense.tenseRaw,
          personIndex,
          personLabel: tense.personLabels[personIndex],
          // Verbes impersonnels : « il » seul (« il pleut », jamais « elle pleut »).
          displayPerson: impersonal ? 'il' : tense.personLabels[personIndex],
          impersonal,
          expected: tense.forms[personIndex],
          baseParticiple
        });
      }
    }
  }

  return candidates;
}

// Clé courte et stable par liste de verbes, pour ne pas sérialiser ~600 lemmes à chaque question.
const lemmaListKeys = new WeakMap();
let lemmaListCounter = 0;

function getLemmaListKey(allowedLemmas) {
  let key = lemmaListKeys.get(allowedLemmas);
  if (!key) {
    lemmaListCounter += 1;
    key = `list${lemmaListCounter}`;
    lemmaListKeys.set(allowedLemmas, key);
  }
  return key;
}

function getCandidates(poolDefinitions, allowedLemmas, verbGroups) {
  const cacheKey = `${poolSignature(poolDefinitions)}#${getLemmaListKey(allowedLemmas)}#${[...verbGroups].sort().join('|')}`;
  let pool = candidateCache.get(cacheKey);

  if (!pool) {
    const all = buildCandidates(poolDefinitions, allowedLemmas, verbGroups);
    const byPerson = new Map();
    for (const candidate of all) {
      if (!byPerson.has(candidate.personLabel)) {
        byPerson.set(candidate.personLabel, []);
      }
      byPerson.get(candidate.personLabel).push(candidate);
    }
    pool = { all, byPerson, persons: [...byPerson.keys()] };
    if (candidateCache.size >= MAX_CACHED_CANDIDATE_SETS) {
      candidateCache.delete(candidateCache.keys().next().value);
    }
    candidateCache.set(cacheKey, pool);
  }

  return pool;
}

// « Sac mélangé » de personnes par contexte de jeu : chaque personne sort une fois
// avant qu'une autre ne revienne, et jamais deux fois de suite au remélange.
const personBagByScope = new Map();

function shuffle(items, randomFn) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor((randomFn?.() ?? Math.random()) * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function drawPerson(scopeKey, persons, randomFn) {
  if (!scopeKey || persons.length <= 1) {
    return persons[0] ?? null;
  }

  let bag = personBagByScope.get(scopeKey);
  const available = new Set(persons);
  if (bag) {
    bag.remaining = bag.remaining.filter((person) => available.has(person));
  }

  if (!bag || bag.remaining.length === 0) {
    const remaining = shuffle(persons, randomFn);
    const last = bag?.last;
    // La prochaine personne tirée est la dernière du tableau : éviter qu'elle répète la précédente.
    if (last && remaining[remaining.length - 1] === last) {
      [remaining[0], remaining[remaining.length - 1]] = [remaining[remaining.length - 1], remaining[0]];
    }
    bag = { remaining, last };
    personBagByScope.set(scopeKey, bag);
  }

  const person = bag.remaining.pop();
  bag.last = person;
  return person;
}

function pickRandomItem(items, randomFn) {
  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  const index = Math.floor((randomFn?.() ?? Math.random()) * items.length);
  return items[index] ?? null;
}

function pickQuestion(poolDefinitions, options = {}) {
  if (!Array.isArray(poolDefinitions) || poolDefinitions.length === 0) {
    return null;
  }

  const pool = getCandidates(poolDefinitions, options.allowedLemmas ?? [], normalizeSelectedVerbGroups(options.verbGroups));
  if (pool.all.length === 0) {
    return null;
  }

  const person = drawPerson(options.scopeKey, pool.persons, options.random);
  const eligible = (person && pool.byPerson.get(person)) || pool.all;

  const recentLemmas = new Set(options.recentLemmas ?? []);
  if (recentLemmas.size === 0) {
    return pickRandomItem(eligible, options.random);
  }

  // Tirage avec relance (évite de filtrer des dizaines de milliers de candidats à chaque question).
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = pickRandomItem(eligible, options.random);
    if (!recentLemmas.has(candidate.variant.variantKey)) {
      return candidate;
    }
  }

  const diversified = eligible.filter((candidate) => !recentLemmas.has(candidate.variant.variantKey));
  return pickRandomItem(diversified.length > 0 ? diversified : eligible, options.random);
}

// ---------------------------------------------------------------------------
// API publique
// ---------------------------------------------------------------------------

let questionCounter = 0;

function createQuestionId() {
  questionCounter += 1;
  return `q-${Date.now().toString(36)}-${questionCounter}`;
}

export function getLevelRules() {
  return LEVEL_RULES;
}

export function getGameModes() {
  return GAME_MODES;
}

export function createQuestion(level, mode, options = {}) {
  cleanExpiredQuestions();
  const safeLevel = ensureLevel(level);
  const safeMode = ensureMode(mode);
  const configuredPool = Array.isArray(options.poolDefinitions) && options.poolDefinitions.length > 0
    ? options.poolDefinitions
    : LEVEL_RULES[safeLevel].pools;
  const selectedVerbGroups = normalizeSelectedVerbGroups(options.verbGroups);
  const allowedLemmas = Array.isArray(options.allowedLemmas) && options.allowedLemmas.length > 0
    ? options.allowedLemmas
    : getAllowedLemmasForLevel(safeLevel);
  const scopeKey = `${safeLevel}::${safeMode}::${poolSignature(configuredPool)}::${[...selectedVerbGroups].sort().join('|')}`;
  const recentForScope = recentLemmaByScope.get(scopeKey) ?? [];

  const selected = pickQuestion(configuredPool, {
    allowedLemmas,
    verbGroups: selectedVerbGroups,
    recentLemmas: options.recentLemmas ?? recentForScope,
    random: options.random,
    scopeKey
  });
  if (!selected) {
    return null;
  }

  const variantKey = selected.variant.variantKey;
  recentLemmaByScope.set(
    scopeKey,
    [variantKey, ...recentForScope.filter((key) => key !== variantKey)].slice(0, MAX_RECENT_LEMMAS)
  );

  const modeQuestion = buildQuestionByMode(safeMode, selected);
  const questionId = createQuestionId();

  questionStore.set(questionId, {
    createdAt: Date.now(),
    expected: modeQuestion.acceptedAnswers ?? modeQuestion.expected,
    displayExpected: modeQuestion.expected,
    level: safeLevel,
    mode: safeMode
  });

  return {
    questionId,
    level: safeLevel,
    mode: safeMode,
    lemma: selected.lemma,
    displayLemma: selected.displayLemma,
    mood: selected.moodRaw,
    tense: selected.tenseRaw,
    person: selected.displayPerson,
    prompt: modeQuestion.prompt,
    timeLimitSeconds: GAME_MODES[safeMode].timeLimitSeconds ?? null,
    details: modeQuestion.details,
    expected: modeQuestion.expected
  };
}

export function checkAnswer(questionId, answer) {
  cleanExpiredQuestions();
  const snapshot = questionStore.get(questionId);
  if (!snapshot) {
    return { error: 'QUESTION_EXPIREE' };
  }

  questionStore.delete(questionId);
  return {
    correct: isAnswerCorrect(snapshot.expected, answer),
    expected: snapshot.displayExpected ?? (Array.isArray(snapshot.expected) ? snapshot.expected[0] : snapshot.expected),
    answer: typeof answer === 'string' ? answer : '',
    level: snapshot.level,
    mode: snapshot.mode
  };
}

export function computeProgression(level, history) {
  const safeLevel = ensureLevel(level);
  const currentIndex = Object.keys(LEVEL_RULES).indexOf(safeLevel);
  const nextLevel = Object.keys(LEVEL_RULES)[currentIndex + 1] ?? null;
  const rules = LEVEL_RULES[safeLevel];

  if (!history.length) {
    return { nextLevel, promoted: false, successRate: 0 };
  }

  const total = history.length;
  const successCount = history.filter(Boolean).length;
  const successRate = successCount / total;
  const promoted = Boolean(nextLevel && total >= rules.minQuestions && successRate >= rules.successRateToPromote);

  return {
    nextLevel,
    promoted,
    successRate
  };
}
