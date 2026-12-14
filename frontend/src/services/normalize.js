export function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ');
}

/**
 * Clé d'identification d'un verbe : minuscules, apostrophes et espaces normalisés,
 * accents CONSERVÉS (« répartir » ≠ « repartir », « pécher » ≠ « pêcher »).
 */
export function lemmaKey(value) {
  return String(value ?? '')
    .normalize('NFC')
    .trim()
    .toLocaleLowerCase('fr-FR')
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ');
}

export function normalizeKey(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
