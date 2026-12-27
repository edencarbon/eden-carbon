// Make equal names distinguishable before any view filters or truncates them.
// IDs, on-disk filenames and requests to model runtimes stay unchanged.
type Named = {id:string; name:string}

export function modelNames(models: readonly Named[]) {
  const names = new Map<string,string>()
  const groups = new Map<string,string[]>()
  for (const {id,name} of models) {
    if (names.has(id)) continue
    names.set(id, name)
    const key = name.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
    const ids = groups.get(key)
    if (ids) ids.push(id)
    else groups.set(key, [id])
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue
    // Each GGUF ID is its SHA-256 digest. If eight digits coincide, extend
    // every member of that group equally so order never changes its label.
    let width = 8
    while (width < 64 && new Set(ids.map(id => id.slice(0,width))).size < ids.length)
      width += 4
    for (const id of ids) names.set(id, '#' + id.slice(0,width) + ' · ' + names.get(id))
  }
  return names
}

export function labeledModels<T extends Named>(models: readonly T[]): readonly T[] {
  if (models.length < 2) return models
  const names = modelNames(models)
  return models.map(m => {
    const name = names.get(m.id)
    return name && name !== m.name ? {...m,name} : m
  })
}
