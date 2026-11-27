import type { ReactNode } from 'react'

// Markdown draws the common parts of a README: headings, paragraphs, lists,
// quotes, rules, fenced code and inline code, emphasis and links. It builds
// React elements and never HTML, so nothing in a file can run in the page;
// raw HTML in the file shows as text. Images show their alt text, so a
// README cannot make the browser fetch from another site.
export function Markdown({ source }: { source: string }) {
  return <div className="md">{blocks(source.replace(/\r\n?/g, '\n').split('\n'))}</div>
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(\s+#+)?\s*$/
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/
const QUOTE = /^\s{0,3}>/
const ITEM = /^\s*([-*+]|\d{1,9}[.)])\s+/

function startsBlock(line: string) {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line)
}

function blocks(lines: string[]): ReactNode[] {
  const out: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const key = out.length
    if (!line.trim()) {
      i++
      continue
    }
    const fence = line.match(FENCE)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++])
      i++
      out.push(
        <pre key={key}>
          <code>{body.join('\n')}</code>
        </pre>,
      )
      continue
    }
    const heading = line.match(HEADING)
    if (heading) {
      const Tag = `h${heading[1].length}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
      out.push(<Tag key={key}>{inline(heading[2])}</Tag>)
      i++
      continue
    }
    if (RULE.test(line)) {
      out.push(<hr key={key} />)
      i++
      continue
    }
    if (QUOTE.test(line)) {
      const body: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ''))
      out.push(<blockquote key={key}>{blocks(body)}</blockquote>)
      continue
    }
    if (ITEM.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items: string[] = []
      while (i < lines.length && lines[i].trim()) {
        if (ITEM.test(lines[i])) items.push(lines[i].replace(ITEM, ''))
        else items[items.length - 1] += ' ' + lines[i].trim()
        i++
      }
      const List = ordered ? 'ol' : 'ul'
      out.push(
        <List key={key}>
          {items.map((text, n) => (
            <li key={n}>{inline(text)}</li>
          ))}
        </List>,
      )
      continue
    }
    const body = [line.trim()]
    i++
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) body.push(lines[i++].trim())
    out.push(<p key={key}>{inline(body.join(' '))}</p>)
  }
  return out
}

// One pass over a line of text, longest constructs first: code spans, a
// linked image (a badge), an image, a link, strong and emphasis, autolinks.
const INLINE =
  /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\[!\[([^\]]*)\]\([^)]*\)\]\(([^)\s]*)[^)]*\)|!\[([^\]]*)\]\([^)]*\)|\[([^\]]+)\]\(([^)\s]*)[^)]*\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s](?:[^*]*[^*\s])?)\*|<((?:https?:\/\/|mailto:)[^>\s]+)>/g

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const key = out.length
    if (m[2] !== undefined) out.push(<code key={key}>{m[2].trim()}</code>)
    else if (m[4] !== undefined) out.push(link(key, m[4], <span className="md-image">{m[3] || 'image'}</span>))
    else if (m[5] !== undefined) out.push(<span key={key} className="md-image">{m[5] || 'image'}</span>)
    else if (m[6] !== undefined) out.push(link(key, m[7], inline(m[6])))
    else if (m[8] !== undefined) out.push(<strong key={key}>{inline(m[8])}</strong>)
    else if (m[9] !== undefined) out.push(<strong key={key}>{inline(m[9])}</strong>)
    else if (m[10] !== undefined) out.push(<em key={key}>{inline(m[10])}</em>)
    else if (m[11] !== undefined) out.push(link(key, m[11], m[11]))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

// Only links that leave for a web page or a mail client become links; a
// relative link names a file in the repository, which this page does not
// resolve, so it stays text.
function link(key: number, href: string, children: ReactNode) {
  if (!/^(https?:|mailto:)/i.test(href)) return <span key={key}>{children}</span>
  return (
    <a key={key} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}
