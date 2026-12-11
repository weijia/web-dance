import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const run = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

const sha = process.env.VITE_APP_COMMIT_SHA || run('git', ['rev-parse', '--short', 'HEAD']) || 'unknown'
const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown'
const tag = run('git', ['describe', '--tags', '--exact-match']) || ''

// CI 会传 VITE_APP_VERSION（tag 名）与 VITE_APP_BUILD_TIME，优先使用它们，
// 保证线上 version.json 与本机包内清单在同一套规则下生成
const version = process.env.VITE_APP_VERSION || tag || (branch === 'unknown' ? sha : `${branch}-${sha}`)
const buildTime =
  process.env.VITE_APP_BUILD_TIME ||
  new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })

const payload = { version, buildTime, sha, branch, tag }

const outFile = fileURLToPath(new URL('../src/version.json', import.meta.url))
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`)

console.log('[version]', JSON.stringify(payload))