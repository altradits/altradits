#!/bin/sh
# Merge a pull request through GitHub's protected merge path only.
# No direct pushes to main and no bypassing branch protection or
# rulesets, ever (Stanley's rule). Refuses if the head changed, checks
# have not passed, or a commit names an AI co-author. Updates the branch
# when it has fallen behind main, tests the merged result locally, then
# merges with the GitHub API. Signing removed as a merge requirement
# 2026-12-18 (Stanley's call); verify-commits.sh stays available as an
# optional manual check.
#
#   sh deploy/merge-pr.sh 177          prepare and check the merge locally
#   sh deploy/merge-pr.sh 177 --push   ... and merge through GitHub (this deploys)
set -eu
PR="${1:?usage: sh deploy/merge-pr.sh <pr-number> [--push]}"
PUSH="${2:-}"
ID="-c user.name=altradits -c user.email=altradits@gmail.com"
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
die() { echo "merge-pr: $*" >&2; exit 1; }
# Leave the worktree on the PR branch, never stranded on main: while
# this worktree holds main, no other worktree can check it out and the
# next merge dies with 'main is already used by worktree'.
back() {
  git checkout -q "$HEAD_REF" 2>/dev/null || git checkout -q --detach "$HEAD" 2>/dev/null || true
}

[ -z "$(git status --porcelain)" ] || die "the working tree has changes; commit or stash them first."
[ -d node_modules ] || die "node_modules is missing; run npm ci first (the merge runs the tests)."
git fetch -q origin main

STATE=$(gh pr view "$PR" --json state --jq .state)
[ "$STATE" = "OPEN" ] || die "PR #$PR is $STATE, not open."
BASE=$(gh pr view "$PR" --json baseRefName --jq .baseRefName)
[ "$BASE" = "main" ] || die "PR #$PR targets $BASE, not main."
TITLE=$(gh pr view "$PR" --json title --jq .title | tr -d '\n')
HEAD=$(gh pr view "$PR" --json headRefOid --jq .headRefOid)
HEAD_REF=$(gh pr view "$PR" --json headRefName --jq .headRefName)
gh pr checks "$PR" >/dev/null 2>&1 || die "PR #$PR's checks haven't all passed (gh pr checks $PR)."

# Exactly the commit that was reviewed: if the branch moved since, stop.
git fetch -q origin "$HEAD_REF"
[ "$(git rev-parse FETCH_HEAD)" = "$HEAD" ] || die "the PR branch changed while preparing the merge; review again."

# Strict protection needs an up-to-date branch. Update it through the
# normal PR path (merge main into the branch, push the branch, wait for
# checks), never by pushing main directly.
if ! git merge-base --is-ancestor origin/main "$HEAD"; then
  echo "== Branch is behind main; updating it on the PR path"
  git checkout -q "$HEAD_REF" 2>/dev/null || git checkout -q -b "$HEAD_REF" FETCH_HEAD
  # shellcheck disable=SC2086
  git $ID merge -q --no-ff origin/main -m "Merge main into $HEAD_REF" || { git merge --abort 2>/dev/null; die "the update merge conflicts; resolve it on the branch and review again."; }
  git push -q origin "$HEAD_REF"
  HEAD=$(git rev-parse HEAD)
  echo "== Waiting for checks on the updated head"
  n=0
  while ! gh pr checks "$PR" >/dev/null 2>&1; do
    n=$((n + 1))
    [ "$n" -gt 40 ] && die "checks did not pass within 10 minutes of the update."
    sleep 15
  done
  git fetch -q origin "pull/$PR/head"
  [ "$(git rev-parse FETCH_HEAD)" = "$HEAD" ] || die "the PR branch changed while updating; review again."
fi

# No AI co-authors reach main: GitHub lists every Co-Authored-By as a contributor.
sh deploy/no-ai-coauthor.sh "main..$HEAD" || die "the PR branch names an AI co-author; strip the trailer and review again."

echo "== Merging #$PR: $TITLE"
git log --oneline "origin/main..$HEAD"
git diff --stat "origin/main...$HEAD" | tail -1

# Test the merged result on a throwaway local merge commit. It is never
# pushed; GitHub creates the real merge commit through protection.
# Refetch first: main may have moved while checks ran (another session
# merging in parallel), and merging a stale main would misreport that
# as a stale branch.
git fetch -q origin main || die "could not fetch origin/main; check the network and review again."
git checkout -q main
git merge -q --ff-only origin/main || die "local main has diverged from origin/main."
# shellcheck disable=SC2086
git $ID merge -q --no-ff "$HEAD" -m "Merge #$PR: $TITLE" || { git merge --abort 2>/dev/null; back; die "the merge didn't apply cleanly; main may have moved while checks ran. Update the branch with current main, resolve any conflicts there, and review again."; }
echo "== Tests on the merged result"
# A stale install (main gained a dependency this worktree predates)
# fails the suite with module-not-found, which reads like a code
# failure. Refresh when a declared dependency is not installed.
stale=$(node --input-type=module -e '
import fs from "node:fs";
const want = JSON.parse(fs.readFileSync("package.json", "utf8")).dependencies || {};
const missing = Object.keys(want).filter((d) => !fs.existsSync("node_modules/" + d + "/package.json"));
process.stdout.write(missing.join(","));
')
if [ -n "$stale" ]; then
  echo "== Missing dependencies ($stale); refreshing with npm ci"
  npm ci --silent >/dev/null 2>&1 || die "npm ci failed while refreshing missing dependencies."
fi
if ! npm test --silent >/tmp/merge-pr-$PR.log 2>&1; then
  git reset -q --merge ORIG_HEAD
  back
  die "tests failed on the merged result (log: /tmp/merge-pr-$PR.log). Nothing was merged."
fi
grep -E "^ℹ (pass|fail)" "/tmp/merge-pr-$PR.log" || true
git reset -q --merge ORIG_HEAD

if [ "$PUSH" = "--push" ]; then
  CUR=$(gh pr view "$PR" --json headRefOid --jq .headRefOid)
  [ "$CUR" = "$HEAD" ] || { back; die "the PR branch changed after the tests; review again."; }
  echo "== Merging through GitHub protection (no bypass)"
  gh pr merge "$PR" --merge || { back; die "GitHub refused the merge. Fix the setting or branch state it names; do not bypass."; }
  git fetch -q origin main
  git merge -q --ff-only origin/main
  back
  echo "== Merged. The deploy runs now (GitHub Action, then the 5-minute cron as backup)."
else
  back
  echo "== Ready: the merged result passes locally. Merge through GitHub protection with:  sh deploy/merge-pr.sh $PR --push"
fi
