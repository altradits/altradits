#!/bin/sh
# Merge a pull request the way Bitcoin Core maintainers do with
# contrib/devtools/github-merge.py: fetch exactly the reviewed commit, refuse
# if anything changed, the checks didn't pass, or a commit names an AI
# co-author, make the merge commit with a one-line message, run the tests
# on the merged result, and only push when told to. Signing removed as a
# merge requirement 2026-12-18 (Stanley's call); verify-commits.sh stays
# available as an optional manual check.
#
#   sh deploy/merge-pr.sh 177          prepare and check the merge locally
#   sh deploy/merge-pr.sh 177 --push   ... and push it (this deploys)
set -eu
PR="${1:?usage: sh deploy/merge-pr.sh <pr-number> [--push]}"
PUSH="${2:-}"
ID="-c user.name=altradits -c user.email=altradits@gmail.com"
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
die() { echo "merge-pr: $*" >&2; exit 1; }

[ -z "$(git status --porcelain)" ] || die "the working tree has changes; commit or stash them first."
[ -d node_modules ] || die "node_modules is missing; run npm ci first (the merge runs the tests)."
git checkout -q main
git fetch -q origin main
git merge -q --ff-only origin/main || die "local main has diverged from origin/main."

STATE=$(gh pr view "$PR" --json state --jq .state)
[ "$STATE" = "OPEN" ] || die "PR #$PR is $STATE, not open."
BASE=$(gh pr view "$PR" --json baseRefName --jq .baseRefName)
[ "$BASE" = "main" ] || die "PR #$PR targets $BASE, not main."
TITLE=$(gh pr view "$PR" --json title --jq .title | tr -d '\n')
HEAD=$(gh pr view "$PR" --json headRefOid --jq .headRefOid)
gh pr checks "$PR" >/dev/null 2>&1 || die "PR #$PR's checks haven't all passed (gh pr checks $PR)."

# Exactly the commit that was reviewed: if the branch moved since, stop.
git fetch -q origin "pull/$PR/head"
[ "$(git rev-parse FETCH_HEAD)" = "$HEAD" ] || die "the PR branch changed while preparing the merge; review again."

# No AI co-authors reach main: GitHub lists every Co-Authored-By as a contributor.
sh deploy/no-ai-coauthor.sh "main..$HEAD" || die "the PR branch names an AI co-author; strip the trailer and review again."

echo "== Merging #$PR: $TITLE"
git log --oneline "main..$HEAD"
git diff --stat "main...$HEAD" | tail -1

# shellcheck disable=SC2086
git $ID merge -q --no-ff "$HEAD" -m "Merge #$PR: $TITLE" || { git merge --abort 2>/dev/null; die "the merge didn't apply cleanly; rebase the PR and review again."; }
echo "== Tests on the merged result"
if ! npm test --silent >/tmp/merge-pr-$PR.log 2>&1; then
  git reset -q --merge ORIG_HEAD
  die "tests failed on the merged result (log: /tmp/merge-pr-$PR.log). Nothing was merged."
fi
grep -E "^ℹ (pass|fail)" "/tmp/merge-pr-$PR.log" || true

if [ "$PUSH" = "--push" ]; then
  git push origin main
  echo "== Pushed. The deploy runs now (GitHub Action, then the 5-minute cron as backup)."
else
  echo "== Ready: the merge is on your local main. Push it with:  git push origin main"
  echo "   (or undo it with:  git reset --merge ORIG_HEAD)"
fi
