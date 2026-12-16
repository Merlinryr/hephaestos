export type Defines = Record<string, boolean | number | string>

export interface Preprocessed {
  code: string
  /** Source file and 1-based line of each output line. */
  map: { file: string, line: number }[]
}

const DIRECTIVE = /^\s*#(include|define|if|else|endif)\b(.*)$/

/** `#include "path"` (once per file), `#define NAME [value]`, `#if NAME` / `#else` / `#endif`. Valued defines replace NAME in code. */
export function preprocess(id: string, sources: Readonly<Record<string, string>>, defines: Defines = {}): Preprocessed {
  const defs: Defines = { ...defines }
  const out: string[] = []
  const map: Preprocessed['map'] = []
  const seen = new Set<string>()

  const expand = (line: string): string => Object.entries(defs)
    .filter(([, v]) => typeof v !== 'boolean')
    .reduce((s, [k, v]) => s.replace(new RegExp(`\\b${k}\\b`, 'g'), String(v)), line)

  const visit = (file: string, from: string): void => {
    if (seen.has(file))
      return
    seen.add(file)
    const text = sources[file]
    if (text === undefined)
      throw new Error(`${from}: shader "${file}" not found`)
    const stack: boolean[] = []
    text.split(/\r?\n/).forEach((line, i) => {
      const at = `${file}:${i + 1}`
      const active = stack.every(Boolean)
      const m = DIRECTIVE.exec(line)
      if (!m) {
        if (active) {
          out.push(expand(line))
          map.push({ file, line: i + 1 })
        }
        return
      }
      const arg = m[2]!.trim()
      switch (m[1]) {
        case 'if': {
          const v = defs[arg]
          stack.push(v !== undefined && v !== false && v !== 0 && v !== '0')
          break
        }
        case 'else':
        case 'endif':
          if (!stack.length)
            throw new Error(`${at}: #${m[1]} without #if`)
          if (m[1] === 'else')
            stack.push(!stack.pop())
          else
            stack.pop()
          break
        case 'include':
          if (active)
            visit(/^"(.+)"$/.exec(arg)?.[1] ?? arg, at)
          break
        case 'define':
          if (active) {
            const [name = '', ...value] = arg.split(/\s+/)
            defs[name] = value.length
              ? value.join(' ')
              : true
          }
      }
    })
    if (stack.length)
      throw new Error(`${file}: unterminated #if`)
  }

  visit(id, id)
  return {
    code: out.join('\n'),
    map,
  }
}

/** Maps WGSL compiler messages (1-based lines in the preprocessed code) back to `file:line`. */
export function mapMessages(messages: readonly Pick<GPUCompilationMessage, 'type' | 'lineNum' | 'message'>[], map: Preprocessed['map']): string[] {
  return messages.map((m) => {
    const src = map[m.lineNum - 1]
    return `${src
      ? `${src.file}:${src.line}`
      : '?'}: ${m.type}: ${m.message}`
  })
}
