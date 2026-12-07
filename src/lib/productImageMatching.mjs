/** Catalog-aware matching shared by the browser preview and production importer. */
export const normalizeModel = (value) => value.normalize('NFKC').trim().toUpperCase()
const stemOf = (filename) =>
  normalizeModel(
    filename
      .split('/')
      .pop()
      .replace(/\.[^.]+$/, ''),
  )
const startsWithModel = (stem, model) =>
  stem.startsWith(model) && (stem.length === model.length || !/[A-Z0-9]/.test(stem[model.length]))

export function catalogImageMatches(paths, products) {
  const matches = new Map()
  for (const path of paths) {
    const stem = stemOf(path)
    const primary = stem.split('=')[0]
    for (const product of products) {
      const model = normalizeModel(product.model)
      let rank = Infinity
      let reason = ''
      if (stem === model) {
        rank = 0
        reason = 'exact_filename'
      } else if (startsWithModel(primary, model)) {
        rank = 1
        reason = 'primary_model_prefix'
      } else if (
        stem
          .split('=')
          .slice(1)
          .some((part) => startsWithModel(part, model))
      ) {
        rank = 3
        reason = 'alias_requires_review'
      } else {
        const factory = model.match(/^\d{2,3}[A-Z](\d{8,})$/)?.[1]
        if (factory && startsWithModel(primary, factory)) {
          const owners = products.filter(
            (p) => normalizeModel(p.model).match(/^\d{2,3}[A-Z](\d{8,})$/)?.[1] === factory,
          )
          if (owners.length === 1) {
            rank = 2
            reason = 'unique_factory_number'
          }
        }
      }
      const previous = matches.get(product.id)
      if (Number.isFinite(rank) && (!previous || rank < previous.rank)) {
        matches.set(product.id, { productId: product.id, model: product.model, rank, reason, source: path })
      }
    }
  }
  return [...matches.values()]
}

export function planProductImageLinks(assets, products, { expandGallery = false } = {}) {
  const normalized = new Map()
  for (const product of products) {
    const key = normalizeModel(product.model)
    normalized.set(key, [...(normalized.get(key) ?? []), product.id])
  }
  const choices = new Map()
  for (const asset of assets) {
    for (const match of catalogImageMatches(
      asset.sources.map((s) => s.path),
      products,
    )) {
      const candidates = choices.get(match.productId) ?? []
      candidates.push({ ...match, assetId: asset.id })
      choices.set(match.productId, candidates)
    }
  }
  return products.map((product) => {
    const candidates = (choices.get(product.id) ?? []).sort(
      (a, b) => a.rank - b.rank || a.source.localeCompare(b.source) || a.assetId.localeCompare(b.assetId),
    )
    // A catalog model can have multiple designs and filename aliases. Keep every matched asset.
    const assetIds = [...new Set(candidates.map((candidate) => candidate.assetId))]
    const currentId = product.image_url?.match(/\/assets\/v1\/([a-f0-9]{64})\/detail\.webp$/)?.[1]
    const managedImage = expandGallery && currentId && assetIds.includes(currentId)
    if (managedImage) {
      assetIds.splice(assetIds.indexOf(currentId), 1)
      assetIds.unshift(currentId)
    }
    let status = 'unmatched'
    if (product.image_url && !managedImage) status = 'preserve_existing'
    else if ((normalized.get(normalizeModel(product.model))?.length ?? 0) !== 1) status = 'ambiguous_model'
    else if (assetIds.length) status = 'ready'
    return {
      productId: product.id,
      model: product.model,
      previousUrl: product.image_url ?? null,
      previousUrls: product.image_urls ?? [],
      status,
      assetId: status === 'ready' ? assetIds[0] : null,
      assetIds: status === 'ready' ? assetIds : [],
      candidates,
    }
  })
}
