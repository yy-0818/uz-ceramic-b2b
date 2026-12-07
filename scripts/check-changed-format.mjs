/** Check source formatting for the current change without reformatting unrelated legacy files. */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
const base = process.env.FORMAT_BASE_REF || 'HEAD'
if (!/^[\w./~-]+$/.test(base)) throw new Error('Invalid format base ref')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const changed = git('diff', '--name-only', '--diff-filter=ACMR', '-z', base).split('\0')
const untracked = git('ls-files', '--others', '--exclude-standard', '-z').split('\0')
const files = [...new Set([...changed, ...untracked])].filter(
  (file) => /^(src\/.*\.(ts|tsx|vue|css)|tests\/.*\.ts)$/.test(file) && existsSync(file),
)
if (!files.length) console.log('No changed source files to format-check')
else {
  const result = spawnSync(process.execPath, ['node_modules/prettier/bin/prettier.cjs', '--check', ...files], {
    stdio: 'inherit',
  })
  process.exitCode = result.status ?? 1
}
