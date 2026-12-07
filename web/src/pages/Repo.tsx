import { Fragment, useState } from 'react'
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  post,
  repoPath,
  useApi,
  type Blob,
  type ChangeSetSummary,
  type Commit,
  type IdentityInfo,
  type IssueSummary,
  type RepoInfo,
  type TreeEntry,
} from '../api'
import { CommandBlock, Empty, ErrorBox, Identity, Loading, Oid, Section, State, Toggle, parseIdentity, when } from '../ui'
import { Markdown } from '../markdown'
import { useMe } from '../App'

type Tab = 'issues' | 'changesets' | 'code'

export function RepoPage({ tab }: { tab: Tab }) {
  const { org = '', repo = '' } = useParams()
  const info = useApi<RepoInfo>(repoPath(org, repo))
  if (info.isPending) return <Loading />
  if (info.error) return <ErrorBox error={info.error} />
  const base = `/${org}/${repo}`
  return (
    <>
      <header className="repo-head">
        <h1 className="repo-path">
          <Link to={`/${org}`}>{org}/</Link>
          <span className="repo-name">{repo}</span>
        </h1>
      </header>
      <nav className="tabs">
        <NavLink to={base} end>
          Issues
        </NavLink>
        <NavLink to={`${base}/changesets`}>Change sets</NavLink>
        <NavLink to={`${base}/code`}>Code</NavLink>
      </nav>
      <div className="tab-body">
        {tab === 'issues' && <Issues org={org} repo={repo} />}
        {tab === 'changesets' && <ChangeSets org={org} repo={repo} />}
        {tab === 'code' && <Code org={org} repo={repo} info={info.data} />}
      </div>
    </>
  )
}

// sshKeyFile is where the clone command expects an identity's key: the
// person's usual key, and a key of its own for each identity derived from
// them, so an agent's clone never pushes with the person's.
function sshKeyFile(identity: string) {
  const { labels } = parseIdentity(identity)
  return labels.length === 0 ? '~/.ssh/id_ed25519' : `~/.ssh/krystallos_${labels.join('_')}`
}

// cloneCommand makes a clone that belongs to one identity: its config names
// the committer and the key, so whoever works in it, a person or an agent,
// has neither to remember. A derived identity's ssh reads no ssh config
// (-F none): a "Host *" IdentityFile there, common on macOS, would offer the
// person's key after the agent's, and a missing or revoked agent key would
// then push as the person.
function cloneCommand(identity: string, email: string, url: string, dir: string) {
  const derived = parseIdentity(identity).labels.length > 0
  const ssh = `ssh${derived ? ' -F none' : ''} -i ${sshKeyFile(identity)} -o IdentitiesOnly=yes`
  return ['git clone', `  -c user.name=${identity}`, `  -c user.email=${email}`, `  -c core.sshCommand="${ssh}"`, `  ${url} ${dir}`].join(
    ' \\\n',
  )
}

function ClonePanel({ info, onClose }: { info: RepoInfo; onClose: () => void }) {
  const me = useMe()
  const ids = useApi<IdentityInfo[]>('/api/identities')
  const [as, setAs] = useState('')
  const identity = as || me.identity
  const host = me.commit_email.slice(me.commit_email.lastIndexOf('@') + 1)
  const { labels } = parseIdentity(identity)
  const dir = [info.repo.name, ...labels].join('-')
  return (
    <Section
      title="Clone"
      className="clone-panel"
      actions={
        <button type="button" className="button button-quiet" onClick={onClose}>
          Close
        </button>
      }
    >
      <h3>Over HTTP, with a token from the Identities page</h3>
      <CommandBlock command={`git clone ${info.clone_url}`} />
      {info.ssh_clone_url && (
        <>
          <h3>Over SSH, as an identity</h3>
          <div className="form-actions">
            <select aria-label="Identity" value={identity} onChange={(e) => setAs(e.target.value)}>
              {(ids.data ?? [{ id: me.identity, disabled: false }])
                .filter((i) => !i.disabled)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.id}
                  </option>
                ))}
            </select>
          </div>
          <CommandBlock command={cloneCommand(identity, `${identity}@${host}`, info.ssh_clone_url, dir)} />
          <p className="muted small">
            Everything committed and pushed in that clone belongs to <Identity handle={identity} />.{' '}
            {labels.length > 0 ? (
              <>
                Make its key with <code>ssh-keygen -t ed25519 -f {sshKeyFile(identity)} -C {identity}</code> and add the{' '}
                <code>.pub</code> line under SSH keys on the Identities page. Run the agent in that clone.
              </>
            ) : (
              <>
                Add your key's <code>.pub</code> line under SSH keys on the Identities page.
              </>
            )}{' '}
            Working in one clone together is fine too: your pushes may carry your agents' commits, and are recorded as yours.
          </p>
        </>
      )}
    </Section>
  )
}

function Issues({ org, repo }: { org: string; repo: string }) {
  const issues = useApi<IssueSummary[]>(`${repoPath(org, repo)}/issues`)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ title: '', body: '' })
  const create = useMutation({
    mutationFn: () => post<{ number: number }>(`${repoPath(org, repo)}/issues`, form),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: [`${repoPath(org, repo)}/issues`] })
      navigate(`/${org}/${repo}/issues/${res.number}`)
    },
  })
  return (
    <Section
      title="Issues"
      actions={
        <Toggle label="New issue">
          {(close) => (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                create.mutate()
              }}
            >
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" autoFocus />
              <textarea
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                placeholder="What should be done, and why?"
                rows={4}
              />
              <div className="form-actions">
                <button className="button button-primary" disabled={!form.title || create.isPending}>
                  Open issue
                </button>
                <button type="button" className="button button-quiet" onClick={close}>
                  Cancel
                </button>
              </div>
              <ErrorBox error={create.error} />
            </form>
          )}
        </Toggle>
      }
    >
      {issues.isPending && <Loading />}
      <ErrorBox error={issues.error} />
      {issues.data?.length === 0 && <Empty>No issues yet.</Empty>}
      <ul className="list">
        {issues.data
          ?.slice()
          .reverse()
          .map((i) => (
            <li key={i.number} className="list-row">
              <span className="num">#{i.number}</span>
              <Link to={`/${org}/${repo}/issues/${i.number}`} className="list-title">
                {i.title}
              </Link>
              <Identity handle={i.author} />
              <State ok={i.closed}>{i.closed ? 'closed' : 'open'}</State>
            </li>
          ))}
      </ul>
    </Section>
  )
}

function ChangeSets({ org, repo }: { org: string; repo: string }) {
  const sets = useApi<ChangeSetSummary[]>(`${repoPath(org, repo)}/changesets`)
  return (
    <Section title="Change sets">
      <p className="muted small">Every change set belongs to an issue. Open one from its issue.</p>
      {sets.isPending && <Loading />}
      <ErrorBox error={sets.error} />
      {sets.data?.length === 0 && <Empty>No change sets yet.</Empty>}
      <ul className="list">
        {sets.data?.map((c) => (
          <li key={c.number} className="list-row">
            <span className="num">#{c.number}</span>
            <Link to={`/${org}/${repo}/changesets/${c.number}`} className="list-title">
              {c.title}
            </Link>
            <span className="muted small">
              {c.branch} → {c.base} · issue #{c.issue}
            </span>
            <Identity handle={c.author} />
            <State ok={c.merged}>{c.merged ? 'merged' : 'open'}</State>
          </li>
        ))}
      </ul>
    </Section>
  )
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function Code({ org, repo, info }: { org: string; repo: string; info: RepoInfo }) {
  const [params, setParams] = useSearchParams()
  const [cloning, setCloning] = useState(false)
  const ref = params.get('ref') || info.repo.default_branch
  const path = params.get('path') || ''
  const isFile = params.get('file') === '1'
  const go = (next: { ref?: string; path?: string; file?: boolean }) => {
    const p = new URLSearchParams()
    p.set('ref', next.ref ?? ref)
    if (next.path) p.set('path', next.path)
    if (next.file) p.set('file', '1')
    setParams(p)
  }
  const cloneButton = (
    <button type="button" className="button button-primary" aria-expanded={cloning} onClick={() => setCloning(!cloning)}>
      Clone
    </button>
  )
  const clonePanel = cloning && <ClonePanel info={info} onClose={() => setCloning(false)} />
  if (info.refs.length === 0) {
    return (
      <div className="repo-main">
        <div className="code-bar">
          <span>No branches yet</span>
          {cloneButton}
        </div>
        {clonePanel}
        <Section title="Empty repository">
          <p className="muted">Push to it to fill it:</p>
          <CommandBlock command={`git push ${info.clone_url} HEAD:${info.repo.default_branch}`} />
        </Section>
      </div>
    )
  }
  const branches = info.refs.filter((r) => r.kind === 'branch').length
  const tags = info.refs.filter((r) => r.kind === 'tag').length
  return (
    <div className="repo-workspace">
      <div className="repo-main">
        <div className="code-bar">
          <select aria-label="Branch or tag" value={ref} onChange={(e) => go({ ref: e.target.value })}>
            {info.refs.map((r) => (
              <option key={`${r.kind}/${r.name}`} value={r.name}>
                {r.kind === 'tag' ? `tag ${r.name}` : r.name}
              </option>
            ))}
          </select>
          <span>{count(branches, 'branch', 'branches')}</span>
          <span>/ {count(tags, 'tag', 'tags')}</span>
          {cloneButton}
        </div>
        {clonePanel}
        {isFile ? (
          <FileView org={org} repo={repo} gitRef={ref} path={path} onGo={(p) => go({ path: p })} />
        ) : (
          <>
            <TreeView org={org} repo={repo} gitRef={ref} path={path} onOpen={go} />
            <Readme org={org} repo={repo} gitRef={ref} path={path} onOpen={go} />
          </>
        )}
      </div>
      <aside className="repo-side">
        <History org={org} repo={repo} gitRef={ref} path={path} />
      </aside>
    </div>
  )
}

const treePath = (org: string, repo: string, ref: string, path: string) =>
  `${repoPath(org, repo)}/tree?${new URLSearchParams({ ref, path })}`
const blobPath = (org: string, repo: string, ref: string, path: string) =>
  `${repoPath(org, repo)}/blob?${new URLSearchParams({ ref, path })}`

// PathBar names the folder or file shown, each folder above it a step back.
function PathBar({ repo, path, onGo }: { repo: string; path: string; onGo: (path: string) => void }) {
  const parts = path.split('/')
  return (
    <nav className="pathbar" aria-label="Path">
      <button type="button" className="linklike" onClick={() => onGo('')}>
        {repo}
      </button>
      {parts.map((part, i) => (
        <Fragment key={i}>
          <span aria-hidden="true">/</span>
          {i === parts.length - 1 ? (
            <span className="pathbar-current">{part}</span>
          ) : (
            <button type="button" className="linklike" onClick={() => onGo(parts.slice(0, i + 1).join('/'))}>
              {part}
            </button>
          )}
        </Fragment>
      ))}
    </nav>
  )
}

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

type Open = (n: { path: string; file?: boolean }) => void

function TreeView(props: { org: string; repo: string; gitRef: string; path: string; onOpen: Open }) {
  const tree = useApi<{ commit: string; entries: TreeEntry[] }>(treePath(props.org, props.repo, props.gitRef, props.path))
  // Folders first, as a file browser lists them; each group keeps git's order.
  const entries = tree.data
    ? [...tree.data.entries.filter((e) => e.type === 'tree'), ...tree.data.entries.filter((e) => e.type !== 'tree')]
    : []
  return (
    <div className="box">
      {props.path && (
        <div className="box-head">
          <PathBar repo={props.repo} path={props.path} onGo={(p) => props.onOpen({ path: p })} />
          {tree.data && (
            <span className="small muted">
              at <Oid oid={tree.data.commit} len={7} />
            </span>
          )}
        </div>
      )}
      {tree.isPending && (
        <div className="section-body">
          <Loading />
        </div>
      )}
      {tree.error && (
        <div className="section-body">
          <ErrorBox error={tree.error} />
        </div>
      )}
      {tree.data && entries.length === 0 && (
        <div className="section-body">
          <Empty>This folder is empty.</Empty>
        </div>
      )}
      {entries.length > 0 && (
        <ul className="tree">
          {entries.map((e) => (
            <li key={e.path}>
              <button
                type="button"
                className={`file-row file-row-${e.type}`}
                onClick={() => props.onOpen({ path: e.path, file: e.type === 'blob' })}
              >
                <span className="file-name">
                  {e.name}
                  {e.type === 'tree' && '/'}
                </span>
                <span className="file-meta">{e.size !== undefined ? size(e.size) : e.type === 'commit' ? 'submodule' : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const README = /^readme(\.(md|markdown|txt))?$/i
const isMarkdown = (name: string) => /\.(md|markdown)$/i.test(name)

// Readme shows the README of the folder being browsed, under its files.
function Readme(props: { org: string; repo: string; gitRef: string; path: string; onOpen: Open }) {
  // The same query as the file list above, so it is read from the cache.
  const tree = useApi<{ commit: string; entries: TreeEntry[] }>(treePath(props.org, props.repo, props.gitRef, props.path))
  const entry = tree.data?.entries
    .filter((e) => e.type === 'blob' && README.test(e.name))
    .sort((a, b) => Number(isMarkdown(b.name)) - Number(isMarkdown(a.name)))[0]
  const blob = useApi<{ commit: string; blob: Blob }>(entry ? blobPath(props.org, props.repo, props.gitRef, entry.path) : null)
  if (!entry || !blob.data || blob.data.blob.binary) return null
  const b = blob.data.blob
  return (
    <section className="box readme">
      <div className="box-head">
        <button type="button" className="linklike pathbar-current" onClick={() => props.onOpen({ path: entry.path, file: true })}>
          {entry.name}
        </button>
      </div>
      <div className="readme-body">
        {isMarkdown(entry.name) ? <Markdown source={b.content} /> : <pre className="readme-plain">{b.content}</pre>}
      </div>
    </section>
  )
}

function FileView(props: { org: string; repo: string; gitRef: string; path: string; onGo: (path: string) => void }) {
  const blob = useApi<{ commit: string; blob: Blob }>(blobPath(props.org, props.repo, props.gitRef, props.path))
  return (
    <div className="box file">
      <div className="file-head">
        <PathBar repo={props.repo} path={props.path} onGo={props.onGo} />
        {blob.data && (
          <span className="small muted">
            {size(blob.data.blob.size)} at <Oid oid={blob.data.commit} len={7} />
          </span>
        )}
      </div>
      {blob.isPending && (
        <div className="section-body">
          <Loading />
        </div>
      )}
      {blob.error && (
        <div className="section-body">
          <ErrorBox error={blob.error} />
        </div>
      )}
      {blob.data &&
        (blob.data.blob.binary ? (
          <div className="section-body">
            <Empty>Binary file.</Empty>
          </div>
        ) : (
          <pre className="code">
            {blob.data.blob.content.split('\n').map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span>{line}</span>
              </div>
            ))}
          </pre>
        ))}
      {blob.data?.blob.truncated && <div className="section-body muted small">Truncated at 1 MiB.</div>}
    </div>
  )
}

function History(props: { org: string; repo: string; gitRef: string; path: string }) {
  const q = new URLSearchParams({ ref: props.gitRef, path: props.path, limit: '20' })
  const log = useApi<{ commits: Commit[] }>(`${repoPath(props.org, props.repo)}/commits?${q}`)
  return (
    <section className="history">
      <div className="history-head">
        <h2>History</h2>
        {props.path && <span className="small">{props.path.split('/').pop()}</span>}
      </div>
      {log.isPending && <Loading />}
      <ErrorBox error={log.error} />
      {log.data?.commits.length === 0 && <Empty>No commits.</Empty>}
      {log.data && log.data.commits.length > 0 && (
        <ul className="commits">
          {log.data.commits.map((c) => (
            <li key={c.oid}>
              <div className="commit-subject">{c.subject}</div>
              <div className="commit-meta">
                <Oid oid={c.oid} len={7} />
                {c.committer_identity ? (
                  <Identity handle={c.committer_identity} />
                ) : (
                  <span title={c.committer_email}>{c.committer_name} (no identity)</span>
                )}
                {c.author_identity !== c.committer_identity && (
                  <span title={c.author_email}>authored by {c.author_identity ?? c.author_name}</span>
                )}
                <time dateTime={c.committer_date} title={new Date(c.committer_date).toLocaleString()}>
                  {when(c.committer_date)}
                </time>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
