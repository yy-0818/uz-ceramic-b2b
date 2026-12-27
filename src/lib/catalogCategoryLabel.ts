// Keep the inventory key intact for filtering and ordering.
export function catalogCategoryLabel(category = '') {
  return category.replace(/(?:\s*[;；]\s*[0-9０-９]+(?:[.,，．][0-9０-９]+)?)+(?:\s*[;；])?\s*$/, '')
}
