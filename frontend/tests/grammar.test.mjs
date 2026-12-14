import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuestion, checkAnswer } from '../src/services/quizEngine.js';
import { elidesBefore } from '../src/services/elision.js';
import { VERB_BASE } from '../src/config/verbBase.generated.js';
import verbs from '../src/services/verbesData.js';

const POOLS = {
  pc: [{ mood: 'indicatif', tense: 'passé composé' }],
  pqp: [{ mood: 'indicatif', tense: 'plus-que-parfait' }],
  present: [{ mood: 'indicatif', tense: 'présent' }],
  subjPasse: [{ mood: 'subjonctif', tense: 'passé' }]
};

/** Renvoie la liste des réponses acceptées pour (verbe, temps, personne). */
function acceptedFor(lemma, pool, person) {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const question = createQuestion('C1', 'trouver_conjugaison', {
      poolDefinitions: pool,
      allowedLemmas: [lemma],
      recentLemmas: []
    });
    assert.ok(question, `aucune question pour ${lemma}`);
    if (question.person === person) {
      return {
        question,
        accepts(answer) {
          // Une question n'est vérifiable qu'une fois : on en recrée une identique pour chaque essai.
          const again = findSame(question, lemma, pool);
          return checkAnswer(again.questionId, answer).correct;
        }
      };
    }
    checkAnswer(question.questionId, '__discard__');
  }
  throw new Error(`personne ${person} introuvable pour ${lemma}`);
}

function findSame(reference, lemma, pool) {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const question = createQuestion('C1', 'trouver_conjugaison', { poolDefinitions: pool, allowedLemmas: [lemma], recentLemmas: [] });
    if (question.person === reference.person) {
      return question;
    }
    checkAnswer(question.questionId, '__discard__');
  }
  throw new Error('question introuvable');
}

const cases = [
  // verbe, temps, personne, correction affichée, réponses acceptées, réponses refusées
  ['naître', POOLS.pc, 'nous', 'sommes nés', ['sommes nées', 'nous sommes nés'], ['avons nés', 'avons né', 'sommes né']],
  ['repartir', POOLS.pc, 'ils/elles', 'sont repartis', ['sont reparties', 'ils sont repartis', 'elles sont reparties'], ['ont repartis', 'ont reparti', 'ils sont reparties', 'elles sont repartis']],
  ['intervenir', POOLS.pc, 'il/elle', 'est intervenu', ['est intervenue', 'il est intervenu', 'elle est intervenue', 'on est intervenu'], ['a intervenu', 'il est intervenue', 'elle est intervenu']],
  ['aller', POOLS.pc, 'je', 'suis allé', ['suis allée', 'je suis allé'], ['suis allés', 'ai allé']],
  ['aller', POOLS.pc, 'vous', 'êtes allés', ['êtes allées', 'êtes allé', 'êtes allée'], ['avez allé']],
  ['mourir', POOLS.pqp, 'tu', 'étais mort', ['étais morte'], ['avais mort', 'étais morts']],
  ['finir', POOLS.pc, 'nous', 'avons fini', ['nous avons fini'], ['avons finis', 'sommes finis']],
  ['finir', POOLS.pc, 'je', 'ai fini', ["j'ai fini"], ['je ai fini', 'ai finie']],
  // Double auxiliaire : les deux sont acceptés, « être » est montré en premier.
  ['passer', POOLS.pc, 'je', 'suis passé', ['ai passé', 'suis passée', "j'ai passé"], ['ai passée']],
  ['sortir', POOLS.pc, 'ils/elles', 'sont sortis', ['ont sorti', 'sont sorties'], ['ont sortis']],
  // Pronominaux
  ['se laver', POOLS.pc, 'je', 'me suis lavé', ['me suis lavée'], ['suis lavé', 'me suis lavés']],
  ["s'amuser", POOLS.present, 'je', "m'amuse", [], ['amuse', 'me amuse']],
  ["s'asseoir", POOLS.pc, 'ils/elles', 'se sont assis', ['se sont assises'], ['se sont assi']],
  ['se parler', POOLS.pc, 'ils/elles', 'se sont parlé', [], ['se sont parlés', 'se sont parlées']],
  ['se demander', POOLS.subjPasse, 'nous', 'nous soyons demandé', [], ['nous soyons demandés']]
];

for (const [lemma, pool, person, expected, ok, ko] of cases) {
  test(`${lemma} (${pool[0].tense}, ${person}) → ${expected}`, () => {
    const { question, accepts } = acceptedFor(lemma, pool, person);
    assert.equal(question.expected, expected);
    for (const answer of [expected, ...ok]) {
      assert.equal(accepts(answer), true, `« ${answer} » devrait être accepté`);
    }
    for (const answer of ko) {
      assert.equal(accepts(answer), false, `« ${answer} » devrait être refusé`);
    }
  });
}

const DUAL_AUXILIARY_VERBS = [
  ['monter', 'monté'], ['remonter', 'remonté'],
  ['descendre', 'descendu'], ['redescendre', 'redescendu'],
  ['entrer', 'entré'], ['rentrer', 'rentré'],
  ['sortir', 'sorti'], ['ressortir', 'ressorti'],
  ['passer', 'passé'], ['repasser', 'repassé'],
  ['retourner', 'retourné']
];

for (const [lemma, participle] of DUAL_AUXILIARY_VERBS) {
  test(`double auxiliaire : ${lemma}`, () => {
    const { question, accepts } = acceptedFor(lemma, POOLS.pc, 'il/elle');
    assert.equal(question.expected, `est ${participle}`);
    for (const answer of [`est ${participle}e`, `a ${participle}`, `elle est ${participle}e`, `il a ${participle}`]) {
      assert.equal(accepts(answer), true, `« ${answer} » devrait être accepté`);
    }
    for (const answer of [`a ${participle}e`, `il est ${participle}e`]) {
      assert.equal(accepts(answer), false, `« ${answer} » devrait être refusé`);
    }
  });
}

test('un verbe hors de la liste n\'accepte qu\'un seul auxiliaire', () => {
  const { accepts } = acceptedFor('aller', POOLS.pc, 'je');
  assert.equal(accepts('ai allé'), false);
  const finir = acceptedFor('finir', POOLS.pc, 'je');
  assert.equal(finir.accepts('suis fini'), false);
});

const NEW_VERB_FORMS = [
  // verbe, temps, personne, correction attendue (dont les erreurs corrigées de Verbiste)
  ['répartir', POOLS.present, 'nous', 'répartissons'],
  ['repartir', POOLS.present, 'nous', 'repartons'],
  ['se taire', POOLS.present, 'il/elle', 'se tait'],
  ['se taire', POOLS.pc, 'il/elle', "s'est tu"],
  ['suffire', POOLS.pc, 'il/elle', 'a suffi'],
  ['émouvoir', POOLS.pc, 'nous', 'avons ému'],
  ['accroître', POOLS.present, 'je', 'accrois'],
  ['accroître', [{ mood: 'indicatif', tense: 'passé simple' }], 'il/elle', 'accrut'],
  ['accroître', POOLS.pc, 'ils/elles', 'ont accru'],
  ['haïr', POOLS.present, 'je', 'hais'],
  ['vaincre', POOLS.present, 'il/elle', 'vainc'],
  ["s'ennuyer", POOLS.present, 'je', "m'ennuie"],
  ['épeler', [{ mood: 'indicatif', tense: 'futur simple' }], 'je', 'épellerai']
];

for (const [lemma, pool, person, expected] of NEW_VERB_FORMS) {
  test(`nouveau verbe : ${lemma} (${pool[0].tense}, ${person}) → ${expected}`, () => {
    const { question } = acceptedFor(lemma, pool, person);
    assert.equal(question.expected, expected);
  });
}

for (const lemma of ['falloir', 'pleuvoir']) {
  test(`${lemma} : personne « il » seule, « elle » refusé`, () => {
    for (const pool of [POOLS.present, POOLS.pc, POOLS.subjPasse, [{ mood: 'subjonctif', tense: 'présent' }]]) {
      for (let index = 0; index < 20; index += 1) {
        const question = createQuestion('C1', 'trouver_conjugaison', { poolDefinitions: pool, allowedLemmas: [lemma] });
        assert.equal(question.person, 'il');
        assert.equal(question.details.person, 'il');
        assert.doesNotMatch(question.prompt, /elle/);
        checkAnswer(question.questionId, '__discard__');
      }
    }
    const { question, accepts } = acceptedFor(lemma, POOLS.pc, 'il');
    const participle = question.expected.split(' ')[1];
    assert.equal(accepts(`il a ${participle}`), true);
    assert.equal(accepts(`elle a ${participle}`), false);
    assert.equal(accepts(`on a ${participle}`), false);
  });
}

test('« je hais » ne s\'élide pas (h aspiré)', () => {
  assert.equal(elidesBefore('hais'), false);
  assert.equal(elidesBefore('haïssons'), false);
});

test('les pronominaux en s\' sont proposés et affichés correctement', () => {
  const { question } = acceptedFor("s'amuser", POOLS.present, 'nous');
  assert.equal(question.displayLemma, "s'amuser");
  assert.equal(question.expected, 'nous amusons');
});

test('« laver » et « se laver » restent deux verbes distincts', () => {
  const plain = acceptedFor('laver', POOLS.pc, 'je');
  assert.equal(plain.question.displayLemma, 'laver');
  assert.equal(plain.question.expected, 'ai lavé');
  const pronominal = acceptedFor('se laver', POOLS.pc, 'je');
  assert.equal(pronominal.question.displayLemma, 'se laver');
});

for (const lemma of ['concerner', 'coûter', 'durer', 'émerger', 'survenir']) {
  test(`${lemma} n'est conjugué qu'à la 3e personne, sans impératif`, () => {
    const persons = new Set();
    for (let index = 0; index < 300; index += 1) {
      const question = createQuestion('C1', 'trouver_conjugaison', { allowedLemmas: [lemma], recentLemmas: [] });
      assert.ok(question);
      persons.add(question.person);
      assert.notEqual(question.mood, 'Impératif');
      checkAnswer(question.questionId, '__discard__');
    }
    assert.deepEqual([...persons].sort(), ['il/elle', 'ils/elles']);
  });
}

test('les verbes supprimés de la base ne sont plus proposés', () => {
  for (const lemma of ['renaître', 'demeurer', 'convenir', 'apparaître', 'importer']) {
    assert.equal(createQuestion('C1', 'trouver_conjugaison', { allowedLemmas: [lemma] }), null, lemma);
  }
});

test('un verbe hors de la base Excel n\'est jamais proposé', () => {
  const question = createQuestion('C1', 'trouver_conjugaison', { poolDefinitions: POOLS.pc, allowedLemmas: ['démonter'] });
  assert.equal(question, null);
});

test('élision devant voyelle et h muet, pas devant h aspiré', () => {
  assert.equal(elidesBefore('habite'), true);
  assert.equal(elidesBefore('héberge'), true);
  assert.equal(elidesBefore('étais'), true);
  assert.equal(elidesBefore('hais'), false);
  assert.equal(elidesBefore('hâte'), false);
  assert.equal(elidesBefore('parle'), false);
});

test('chaque verbe de la base Excel a ses conjugaisons dans les données allégées', () => {
  const available = new Set(verbs.map((entry) => entry.Infinitif['Présent'][0]));
  const missing = VERB_BASE
    .map((entry) => entry.infinitif.replace(/^(se |s')/, ''))
    .filter((lemma) => !available.has(lemma));
  assert.deepEqual(missing, []);
});

test('les niveaux sont cumulatifs : B1 reprend A1 et A2, sans proposer de verbes B2 ou C1', async () => {
  const { LEVEL_ALLOWED_VERBS } = await import('../src/config/verbBase.generated.js');
  const levelOf = new Map();
  for (const [level, lemmas] of Object.entries(LEVEL_ALLOWED_VERBS)) {
    for (const lemma of lemmas) {
      levelOf.set(lemma, level);
    }
  }

  const seenLevels = new Set();
  for (let index = 0; index < 3000; index += 1) {
    const question = createQuestion('B1', 'trouver_conjugaison');
    const level = levelOf.get(question.displayLemma);
    seenLevels.add(level);
    assert.ok(['A1', 'A2', 'B1'].includes(level), `${question.displayLemma} (${level}) ne devrait pas sortir en B1`);
    checkAnswer(question.questionId, '__discard__');
  }
  assert.deepEqual([...seenLevels].sort(), ['A1', 'A2', 'B1']);

  for (let index = 0; index < 1000; index += 1) {
    const question = createQuestion('A1', 'trouver_conjugaison');
    assert.equal(levelOf.get(question.displayLemma), 'A1', `${question.displayLemma} ne devrait pas sortir en A1`);
    checkAnswer(question.questionId, '__discard__');
  }
});

test('les personnes varient : les 6 sortent dans chaque série de 6, jamais deux fois de suite', () => {
  const persons = [];
  for (let index = 0; index < 600; index += 1) {
    const question = createQuestion('A1', 'trouver_conjugaison', {
      poolDefinitions: [{ mood: 'indicatif', tense: 'présent' }],
      verbGroups: ['group2']
    });
    persons.push(question.person);
    checkAnswer(question.questionId, '__discard__');
  }

  for (let start = 0; start + 6 <= persons.length; start += 6) {
    assert.equal(new Set(persons.slice(start, start + 6)).size, 6, `série ${start / 6 + 1} : ${persons.slice(start, start + 6).join(', ')}`);
  }
  for (let index = 1; index < persons.length; index += 1) {
    assert.notEqual(persons[index], persons[index - 1], `répétition à la question ${index + 1}`);
  }
});

test('chaque question est générée rapidement (index construit une seule fois)', () => {
  createQuestion('C1', 'trouver_conjugaison');
  const start = performance.now();
  for (let index = 0; index < 500; index += 1) {
    const question = createQuestion(['A1', 'A2', 'B1', 'B2', 'C1'][index % 5], 'trouver_conjugaison');
    checkAnswer(question.questionId, '__discard__');
  }
  const perQuestion = (performance.now() - start) / 500;
  assert.ok(perQuestion < 5, `${perQuestion.toFixed(2)} ms par question`);
});

test('chaque question de chaque niveau a une correction non vide et acceptée', () => {
  for (const level of ['A1', 'A2', 'B1', 'B2', 'C1']) {
    for (let index = 0; index < 300; index += 1) {
      const question = createQuestion(level, 'trouver_conjugaison');
      assert.ok(question.expected && question.expected.trim(), `correction vide : ${question.prompt}`);
      assert.equal(checkAnswer(question.questionId, question.expected).correct, true, question.prompt);
    }
  }
});
