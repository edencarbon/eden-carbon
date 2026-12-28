// Persist a palette name, never CSS supplied by a profile or archive.
export const accents = [
  ['default', 'Del tema'],
  ['amethyst', 'Ametista'],
  ['ocean', 'Oceano'],
  ['amber', 'Ambra'],
  ['leaf', 'Foglia'],
  ['rose', 'Rosa'],
] as const

export type Accent = (typeof accents)[number][0]

export function accentId(value: unknown): Accent {
  return accents.find(([id]) => value === id)?.[0] ?? 'default'
}
