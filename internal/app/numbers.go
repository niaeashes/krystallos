package app

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
)

// A repository numbers its issues, plans and change sets from one counter, so
// #12 in a repository names one thing, whatever its kind. Ideas live in the
// org and are numbered there.
//
// Numbers given out before the counter was shared can name more than one
// thing (issue 1 and change set 1). They stay as they are: events carry them,
// and the log is hash-chained.

// The kinds of things a repository numbers.
const (
	KindIssue     = "issue"
	KindPlan      = "plan"
	KindChangeSet = "changeset"
)

// nextRepoNumber is the number the next issue, plan or change set of a
// repository gets. Nothing is ever deleted, so the largest number in use is
// also the last one given out.
func nextRepoNumber(ctx context.Context, q querier, repo string) (int, error) {
	var n sql.NullInt64
	err := q.QueryRowContext(ctx, `SELECT MAX(n) FROM (
		SELECT MAX(number) AS n FROM issues WHERE repo = ?
		UNION ALL SELECT MAX(number) FROM plans WHERE repo = ?
		UNION ALL SELECT MAX(number) FROM changesets WHERE repo = ?)`, repo, repo, repo).Scan(&n)
	return int(n.Int64) + 1, err
}

// nextIdeaNumber is the number the next idea of an org gets.
func nextIdeaNumber(ctx context.Context, q querier, org string) (int, error) {
	var n sql.NullInt64
	err := q.QueryRowContext(ctx, `SELECT MAX(number) FROM ideas WHERE org = ?`, org).Scan(&n)
	return int(n.Int64) + 1, err
}

// Numbered is what a number names in a repository.
type Numbered struct {
	Kind   string `json:"kind"`
	Number int    `json:"number"`
	// Issue is the issue it belongs to; an issue's own number for an issue.
	Issue int    `json:"issue"`
	Title string `json:"title"`
}

// Resolve says what a number names in a repository: nothing, one thing, or,
// for a number given out before the counter was shared, several.
func (a *App) Resolve(ctx context.Context, repo string, n int) ([]Numbered, error) {
	return resolve(ctx, a.Store.DB(), repo, n)
}

func resolve(ctx context.Context, q querier, repo string, n int) ([]Numbered, error) {
	rows, err := q.QueryContext(ctx,
		`SELECT 'issue', number, number, title FROM issues WHERE repo = ? AND number = ?
		 UNION ALL SELECT 'plan', number, issue, title FROM plans WHERE repo = ? AND number = ?
		 UNION ALL SELECT 'changeset', number, issue, title FROM changesets WHERE repo = ? AND number = ?`,
		repo, n, repo, n, repo, n)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Numbered{}
	for rows.Next() {
		var it Numbered
		if err := rows.Scan(&it.Kind, &it.Number, &it.Issue, &it.Title); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// missing is the error for a number that names no thing of the wanted kind.
// When the number names something else, the error says what, so a number
// passed to the wrong call is caught rather than mistaken for another.
func missing(ctx context.Context, q querier, repo, want string, n int, err error) error {
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	found, err := resolve(ctx, q, repo, n)
	if err != nil {
		return err
	}
	if len(found) == 0 {
		return errf(http.StatusNotFound, "%s %s#%d not found", kindName(want), repo, n)
	}
	what := make([]string, len(found))
	for i, f := range found {
		what[i] = withArticle(kindName(f.Kind))
	}
	return errf(http.StatusNotFound, "%s#%d is %s, not %s", repo, n, strings.Join(what, " and "), withArticle(kindName(want)))
}

func kindName(kind string) string {
	if kind == KindChangeSet {
		return "change set"
	}
	return kind
}

func withArticle(name string) string {
	if strings.HasPrefix(name, "i") {
		return "an " + name
	}
	return "a " + name
}
