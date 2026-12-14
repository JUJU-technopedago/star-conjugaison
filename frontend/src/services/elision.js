// Élision devant voyelle ou h muet (j', m', t', s', qu').
// Les radicaux ci-dessous commencent par un h aspiré : pas d'élision (« je hais », « se hâter »).
const H_ASPIRE_STEMS = [
  'hach', 'hai', 'hand', 'hant', 'happ', 'harass', 'harcel', 'hardi', 'harnach', 'harpon',
  'hasard', 'hat', 'hauss', 'heriss', 'heurt', 'hiss', 'hoch', 'hongr', 'honni', 'houspill',
  'hurl', 'hutt'
];

function fold(word) {
  return String(word ?? '')
    .trim()
    .toLocaleLowerCase('fr-FR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export function elidesBefore(word) {
  const plain = fold(word);
  if (/^[aeiouœæ]/.test(plain)) {
    return true;
  }

  if (plain.startsWith('h')) {
    return !H_ASPIRE_STEMS.some((stem) => plain.startsWith(stem));
  }

  return false;
}
