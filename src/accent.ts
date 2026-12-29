// Persist a palette name, never CSS supplied by a profile or archive.
export const accents = [
  ['default', 'Del tema'],
  ['amethyst', 'Ametista'],
  ['ocean', 'Oceano'],
  ['amber', 'Ambra'],
  ['leaf', 'Foglia'],
  ['rose', 'Rosa'],
  ['iris', 'Iris'],
  ['sky', 'Cielo'],
  ['cyan', 'Ciano'],
  ['jade', 'Giada'],
  ['lime', 'Lime'],
  ['lemon', 'Limone'],
  ['coral', 'Corallo'],
  ['crimson', 'Cremisi'],
  ['orchid', 'Orchidea'],
  ['peach', 'Pesca'],
] as const

export type Accent = (typeof accents)[number][0]

export function accentId(value: unknown): Accent {
  return accents.find(([id]) => value === id)?.[0] ?? 'default'
}
