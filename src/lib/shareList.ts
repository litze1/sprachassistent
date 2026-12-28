export type ShareListFormat = 'dash' | 'checkbox' | 'numbered'

export interface ShareListOptions {
  title?: string
  items: string[]
  format?: ShareListFormat
  done?: boolean[]
  omitDone?: boolean
}

export function formatListForShare(opts: ShareListOptions): string {
  const format = opts.format ?? 'dash'
  const items = opts.items
  const done = opts.done ?? items.map(() => false)
  const lines: string[] = []
  if (opts.title) {
    lines.push(opts.title)
    lines.push('')
  }
  let n = 1
  for (let i = 0; i < items.length; i++) {
    if (opts.omitDone && done[i]) continue
    let marker = ''
    if (format === 'dash') marker = '-'
    else if (format === 'checkbox') marker = done[i] ? '☑' : '☐'
    else if (format === 'numbered') marker = `${n}.`
    lines.push(`${marker} ${items[i]}`)
    n++
  }
  return lines.join('\n')
}