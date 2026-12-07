package app

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// TestNumbersAreShared numbers a repository's issues, plans and change sets
// from one sequence, refuses a number passed for the wrong kind with what it
// names, and lives with numbers given out before the sequence was shared.
func TestNumbersAreShared(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	ctx := context.Background()
	a, err := Open(ctx, Config{DataDir: filepath.Join(t.TempDir(), "data"), GitBin: "git"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(a.Initialize(ctx, "localhost"))
	must(a.CreateOrg(ctx, System, "acme"))
	for _, name := range []string{"app", "lib"} {
		_, err := a.CreateRepo(ctx, System, "acme", name)
		must(err)
	}

	issue, err := a.CreateIssue(ctx, System, "acme/app", "greet people", "")
	must(err)
	plan, err := a.CreatePlan(ctx, System, "acme/app", issue, "a hello file", "", []StepInput{{Title: "write hello.txt"}})
	must(err)
	cs, err := a.CreateChangeSet(ctx, System, "acme/app", issue, ChangeSetInput{Title: "hello", Branch: "feat", Plan: plan, Steps: []string{"s1"}})
	must(err)
	next, err := a.CreateIssue(ctx, System, "acme/app", "greet in French", "")
	must(err)
	if got := []int{issue, plan, cs, next}; !slices.Equal(got, []int{1, 2, 3, 4}) {
		t.Fatalf("issue, plan, change set and issue should be numbered 1 to 4, got %v", got)
	}
	if other, err := a.CreateIssue(ctx, System, "acme/lib", "elsewhere", ""); err != nil || other != 1 {
		t.Fatalf("another repository keeps a sequence of its own: %d %v", other, err)
	}

	found, err := a.Resolve(ctx, "acme/app", plan)
	must(err)
	if want := []Numbered{{Kind: KindPlan, Number: 2, Issue: 1, Title: "a hello file"}}; !slices.Equal(found, want) {
		t.Fatalf("#2 should resolve to the plan on issue 1: %+v", found)
	}

	refused := func(what string, err error, want string) {
		t.Helper()
		var e *Error
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("%s: want an error saying %q, got %v", what, want, err)
		}
		if !errors.As(err, &e) || e.Code != 404 {
			t.Fatalf("%s: want a 404, got %v", what, err)
		}
	}
	_, err = a.Issue(ctx, "acme/app", cs)
	refused("a change set read as an issue", err, "acme/app#3 is a change set, not an issue")
	_, err = a.CreatePlan(ctx, System, "acme/app", plan, "nested", "", nil)
	refused("a plan given as a plan's issue", err, "acme/app#2 is a plan, not an issue")
	_, err = a.Plan(ctx, "acme/app", issue)
	refused("an issue read as a plan", err, "acme/app#1 is an issue, not a plan")
	_, err = a.ChangeSetView(ctx, System, "acme/app", plan)
	refused("a plan read as a change set", err, "acme/app#2 is a plan, not a change set")
	_, err = a.CreateChangeSet(ctx, System, "acme/app", issue, ChangeSetInput{Title: "x", Branch: "feat", Plan: cs})
	refused("a change set given as a plan", err, "acme/app#3 is a change set, not a plan")
	_, err = a.Issue(ctx, "acme/app", 99)
	refused("a number never given out", err, "issue acme/app#99 not found")

	// Before the sequence was shared, change set 1 was numbered beside
	// issue 1. It keeps its number, and the sequence goes on past both.
	_, err = a.Store.DB().ExecContext(ctx, `INSERT INTO changesets (repo, number, issue, title, author, branch, base) VALUES ('acme/app', 1, 1, 'old', 'user:x', 'old', 'main')`)
	must(err)
	found, err = a.Resolve(ctx, "acme/app", 1)
	must(err)
	if len(found) != 2 || found[0].Kind != KindIssue || found[1].Kind != KindChangeSet {
		t.Fatalf("#1 should name both the issue and the old change set: %+v", found)
	}
	if v, err := a.Issue(ctx, "acme/app", 1); err != nil || v.Title != "greet people" {
		t.Fatalf("the issue is still read as #1: %+v %v", v, err)
	}
	_, err = a.Plan(ctx, "acme/app", 1)
	refused("an old number read as a plan", err, "acme/app#1 is an issue and a change set, not a plan")
	if n, err := a.CreateIssue(ctx, System, "acme/app", "after", ""); err != nil || n != 5 {
		t.Fatalf("the next number should be 5: %d %v", n, err)
	}
}
