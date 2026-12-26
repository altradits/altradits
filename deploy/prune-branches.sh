#!/bin/sh
# Prune local branches whose remotes are gone and that are fully merged into
# main (#750). Dry-run by default: lists candidates and stashes, deletes
# nothing. --delete takes explicit branch names only and re-verifies each one
# (gone remote, merged into main, not current, not worktree-bound) before
# deleting it. Anything unverified is refused, never forced.
set -eu

ROOT=$(git rev-parse --show-toplevel 2>/dev/null || true)
if [ -z "$ROOT" ]; then echo "prune-branches: not inside a git repository" >&2; exit 2; fi
cd "$ROOT"
git rev-parse --verify --quiet main >/dev/null || { echo "prune-branches: no main branch here" >&2; exit 2; }

MODE="dry"
NAMES=""
for a in "$@"; do
  case "$a" in
    --dry-run) MODE="dry" ;;
    --delete) MODE="delete" ;;
    -h|--help) echo "usage: sh deploy/prune-branches.sh [--dry-run] [--delete branch...]"; exit 0 ;;
    -*) echo "prune-branches: unknown flag $a" >&2; exit 2 ;;
    *) NAMES="$NAMES $a" ;;
  esac
done

current=$(git branch --show-current 2>/dev/null || true)
worktrees=$(git worktree list --porcelain | sed -n 's|^branch refs/heads/||p')

# One line per candidate: "<name> gone merged|unmerged".
candidates() {
  git branch --format='%(refname:short)' | while read -r name; do
    track=$(git branch --format='%(upstream:track)' --list "$name")
    [ "$track" = "[gone]" ] || continue
    [ "$name" = "main" ] && continue
    [ -n "$current" ] && [ "$name" = "$current" ] && continue
    echo "$worktrees" | grep -qx "$name" && continue
    if git merge-base --is-ancestor "$name" main 2>/dev/null; then echo "$name gone merged";
    else echo "$name gone unmerged"; fi
  done
}

if [ "$MODE" = "dry" ]; then
  if [ -n "$NAMES" ]; then echo "prune-branches: dry run takes no branch names" >&2; exit 2; fi
  echo "Branches whose remotes are gone (merged ones are safe to delete with --delete):"
  candidates
  echo "---"
  echo "Stashes (resolve by hand, never deleted here):"
  git stash list
  exit 0
fi

# --delete with explicit names only.
if [ -z "$NAMES" ]; then echo "prune-branches: --delete needs branch names; refusing to delete everything" >&2; exit 2; fi
fail=0
for name in $NAMES; do
  [ "$name" = "main" ] && { echo "prune-branches: refusing main" >&2; fail=1; continue; }
  [ -n "$current" ] && [ "$name" = "$current" ] && { echo "prune-branches: refusing the checked-out branch ($name)" >&2; fail=1; continue; }
  echo "$worktrees" | grep -qx "$name" && { echo "prune-branches: refusing worktree-bound $name" >&2; fail=1; continue; }
  git rev-parse --verify --quiet "refs/heads/$name" >/dev/null || { echo "prune-branches: no such branch $name" >&2; fail=1; continue; }
  track=$(git branch --format='%(upstream:track)' --list "$name")
  [ "$track" = "[gone]" ] || { echo "prune-branches: refusing $name (remote not gone: ${track:-no upstream})" >&2; fail=1; continue; }
  git merge-base --is-ancestor "$name" main 2>/dev/null || { echo "prune-branches: refusing $name (not merged into main)" >&2; fail=1; continue; }
  git branch -d "$name"
done
exit $fail
