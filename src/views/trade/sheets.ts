import type { Doc } from './model'
export async function readSheet(file: File) {
  if (file.size > 3000000) throw Error()
  if (!/\.xlsx$/i.test(file.name)) return file.text()
  const { default: Zip } = await import('jszip')
  const z = await Zip.loadAsync(file)
  const xml = async (name: string) => {
    const f = z.file('xl/' + name + '.xml')
    if (!f) return new DOMParser().parseFromString('<root/>', 'text/xml')
    if ((f as any)._data.uncompressedSize > 8000000) throw Error()
    const s = await f.async('string')
    if (/<!DOCTYPE/i.test(s)) throw Error()
    return new DOMParser().parseFromString(s, 'text/xml')
  }
  const shared = Array.from((await xml('sharedStrings')).querySelectorAll('si'), (x) => x.textContent)
  const sheet = await xml('worksheets/sheet1')
  if (sheet.querySelector('f,parsererror') || !sheet.querySelector('row')) throw Error()
  return Array.from(sheet.querySelectorAll('row'), (r) =>
    Array.from(r.querySelectorAll('c'), (c) => {
      const v = c.querySelector('v')?.textContent || c.querySelector('is')?.textContent || ''
      return c.getAttribute('t') === 's' ? shared[Number(v)] : v
    }).join('\t'),
  ).join('\n')
}
export async function excel(doc: Doc) {
  const { default: write } = await import('write-excel-file/browser')
  const data = doc.lines.map((l) =>
    [l.model, 'L' + l.level, l.shade, l.amount + ' ' + l.unit].map((value) => ({ type: String, value })),
  )
  const blob = await write([{ sheet: 'Purchase', data }]).toBlob()
  download(blob, doc.title + '.xlsx')
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
