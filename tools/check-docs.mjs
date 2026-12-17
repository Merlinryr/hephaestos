import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../docs/', import.meta.url))
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const files = readdirSync(root, { recursive: true }).filter(f => f.endsWith('.md'))
files.push('../README.md')
const roadmap = read(resolve(root, 'ROADMAP.md'))
const records = new Map()
const errors = []
let links = 0

for (const file of files) {
  const path = resolve(root, file)
  const doc = read(path)
  for (const [, href] of doc.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^\w+:/.test(href))
      continue
    const [target, anchor] = href.split('#')
    const dest = target
      ? resolve(dirname(path), target)
      : path
    links++
    if (!existsSync(dest)) {
      errors.push(`${file} missing ${href}`)
    }
    else if (anchor && dest.endsWith('.md')) {
      const headings = [
        ...read(dest).matchAll(/^#+ (.+)$/gm),
      ]
      if (!headings.some(([, h]) => h.toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-') === anchor))
        errors.push(`${file} missing heading ${href}`)
    }
  }
  const id = file.match(/\b(M\d+)_/)?.[1]
  if (!id)
    continue
  const state = doc.match(/^\*\*State:\*\* (.+)$/m)?.[1]
  const deps = doc.match(/^- Depends on: (.+)$/m)?.[1]
  if (records.has(id) || !doc.startsWith(`# ${id}:`) || !deps)
    errors.push(`${file} invalid ID or dependencies`)
  const rows = roadmap.split('\n').filter(line => line.startsWith(`| ${id} |`))
  if (rows.length !== 1 || rows[0].split('|')[3]?.trim() !== state || !rows[0].includes(file.replaceAll('\\', '/')))
    errors.push(`${id} check roadmap row, path and state`)
  const checks = [
    ...doc.matchAll(/^- \[([ x])\] (R\d+|VA?\d+)\b/gm),
  ]
  if (new Set(checks.map(m => m[2])).size !== checks.length || !['R', 'V', 'VA'].every(k => checks.some(m => m[2].replace(/\d+$/, '') === k)))
    errors.push(`${id} missing or duplicate checks`)
  if (state === 'Done' && checks.some(m => m[1] === ' '))
    errors.push(`${id} done with open checks`)
  records.set(id, deps?.match(/\bM\d+\b/g) ?? [])
}

const visited = new Set()
function visit(id, path) {
  if (path.includes(id))
    errors.push(`Dependency cycle ${[...path, id].join(' → ')}`)
  if (visited.has(id))
    return
  visited.add(id)
  if (!records.has(id))
    errors.push(`Unknown milestone ${id}`)
  for (const dep of records.get(id) ?? [])
    visit(dep, [...path, id])
}
for (const [, id] of roadmap.matchAll(/^\| (M\d+) \|/gm))
  visit(id, [])
if (errors.length)
  throw new Error(errors.join('\n'))
console.log(`${files.length} documents, ${records.size} milestones, ${links} local links checked`)
