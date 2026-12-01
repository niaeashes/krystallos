import { Link, Navigate, useParams } from 'react-router'
import { repoPath, useApi, type Numbered } from '../api'
import { ErrorBox, Loading } from '../ui'

// numberedPath is where a numbered thing is shown. A plan has no page of its
// own; it is shown on its issue's.
function numberedPath(org: string, repo: string, it: Numbered) {
  const base = `/${org}/${repo}`
  switch (it.kind) {
    case 'changeset':
      return `${base}/changesets/${it.number}`
    case 'plan':
      return `${base}/issues/${it.issue}#plan-${it.number}`
    default:
      return `${base}/issues/${it.number}`
  }
}

const kindNames: Record<Numbered['kind'], string> = { issue: 'issue', plan: 'plan', changeset: 'change set' }

// NumberPage sends /org/repo/12 on to whatever #12 is. A number given out
// before issues, plans and change sets shared one sequence can name more
// than one thing; then it lists them.
export function NumberPage() {
  const { org = '', repo = '', n = '' } = useParams()
  const valid = /^[1-9][0-9]*$/.test(n)
  const res = useApi<{ items: Numbered[] }>(valid ? `${repoPath(org, repo)}/numbers/${n}` : null)
  if (!valid) return <ErrorBox error={new Error('not found')} />
  if (res.isPending) return <Loading />
  if (res.error) return <ErrorBox error={res.error} />
  const items = res.data.items
  if (items.length === 1) return <Navigate to={numberedPath(org, repo, items[0])} replace />
  return (
    <>
      <div className="page-head">
        <div className="crumbs">
          <Link to={`/${org}`}>{org}</Link> / <Link to={`/${org}/${repo}`}>{repo}</Link> / #{n}
        </div>
        <h1>#{n} names more than one thing</h1>
        <p className="muted small">It was given out before issues, plans and change sets shared one sequence of numbers.</p>
      </div>
      <ul className="list">
        {items.map((it) => (
          <li key={it.kind} className="list-row">
            <span className="muted small">{kindNames[it.kind]}</span>
            <Link to={numberedPath(org, repo, it)} className="list-title">
              {it.title}
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
