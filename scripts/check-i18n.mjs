#!/usr/bin/env node
// 比较四个语言包的字符串键。发现缺漏时写出 CI 报告，--strict 另以非零状态退出。
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const LANGS = ['zh', 'ru', 'uz', 'en']

// 字典是无依赖的 JS 对象模块。内存加载兼容未默认启用 TypeScript 的 Node 22.12。
async function loadLocale(lang) {
  const source = await readFile(path.join(ROOT, 'src', 'locales', `${lang}.ts`), 'base64')
  const { default: messages } = await import(`data:text/javascript;base64,${source}`)
  return messages
}

function flatten(obj, prefix = '') {
  if (obj == null) return []
  if (typeof obj === 'string') return [prefix.replace(/\.$/, '')]
  if (typeof obj !== 'object') return []
  const out = []
  for (const [k, v] of Object.entries(obj)) {
    out.push(...flatten(v, `${prefix}${k}.`))
  }
  return out
}

function diff(a, b) {
  const A = new Set(a)
  const B = new Set(b)
  const onlyInA = [...A].filter((x) => !B.has(x)).sort()
  const onlyInB = [...B].filter((x) => !A.has(x)).sort()
  return { onlyInA, onlyInB }
}

async function main() {
  const strict = process.argv.includes('--strict')
  const reports = {}
  for (const lang of LANGS) {
    try {
      reports[lang] = flatten(await loadLocale(lang)).sort()
      console.log(`📦 ${lang}: ${reports[lang].length} keys`)
    } catch (e) {
      console.error(`❌ Failed to load ${lang}.ts:`, e.message)
      process.exit(1)
    }
  }

  let hasDiff = false
  const missing = Object.fromEntries(LANGS.map((lang) => [lang, new Set()]))
  for (let i = 0; i < LANGS.length; i++) {
    for (let j = i + 1; j < LANGS.length; j++) {
      const a = LANGS[i],
        b = LANGS[j]
      const { onlyInA, onlyInB } = diff(reports[a], reports[b])
      if (onlyInA.length || onlyInB.length) {
        hasDiff = true
        onlyInA.forEach((k) => missing[b].add(k))
        onlyInB.forEach((k) => missing[a].add(k))
        console.error(`\n⚠️  Diff between ${a} and ${b}:`)
        if (onlyInA.length) {
          console.error(`  only in ${a} (${onlyInA.length}):`)
          onlyInA.slice(0, 10).forEach((k) => console.error(`    - ${k}`))
          if (onlyInA.length > 10) console.error(`    ... and ${onlyInA.length - 10} more`)
        }
        if (onlyInB.length) {
          console.error(`  only in ${b} (${onlyInB.length}):`)
          onlyInB.slice(0, 10).forEach((k) => console.error(`    - ${k}`))
          if (onlyInB.length > 10) console.error(`    ... and ${onlyInB.length - 10} more`)
        }
      } else {
        console.log(`✅ ${a} ↔ ${b} identical (${reports[a].length} keys)`)
      }
    }
  }

  if (hasDiff) {
    // 总是输出 JSON 给 CI 上传
    const reportPath = path.join(ROOT, `i18n-missing-${Date.now()}.json`)
    await writeFile(
      reportPath,
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          missing: Object.fromEntries(LANGS.map((lang) => [lang, [...missing[lang]].sort()])),
          stats: Object.fromEntries(LANGS.map((l) => [l, reports[l].length])),
        },
        null,
        2,
      ),
      'utf8',
    )
    console.warn(`\n📝 写出缺失清单：${reportPath}`)

    if (strict) {
      console.error('\n💡 --strict 模式：CI 会阻断了')
      process.exit(1)
    } else {
      console.warn(`\n💡 非 --strict 模式：仅警告。lib/i18n.ts fallback 链会让 ru/uz/en 缺 key 时回到 zh，请人工补齐。`)
      console.warn(`   跑 \`npm run i18n:check -- --strict\` 可以手动验证补齐完成。`)
      process.exit(0)
    }
  }
  console.log('\n✅ 翻译一致性 check 通过')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
