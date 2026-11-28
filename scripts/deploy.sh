#!/usr/bin/env bash
# Deploy the podtask2 experiment: push branch `test` of the podtask repo.
#
# podtask2 is a side experiment inside the SAME Vercel project as Podtask.
# The main product is branch `main` (podtask.org); the experiment is branch
# `test`, which Vercel builds as a Preview deployment and serves on
# https://test.podtask.org. This script only ever pushes `test`:
#   0. refuses to run unless the current branch is `test` and the push
#      target is the podtask repo
#   1. refuses to run with uncommitted changes (commit explicitly first, so a
#      stray working-tree edit never ships by accident)
#   2. runs the local gates: typecheck + lint
#   3. pushes test:test (never main; the pre-push hook enforces it too)
#   4. polls the GitHub commit status that Vercel reports until it settles
#   5. prints the test URL
#
# Usage:
#   scripts/deploy.sh               # gate, push HEAD to test, wait for Vercel
#   scripts/deploy.sh --wait-only   # only poll the current HEAD
set -euo pipefail

REPO="eliavbenhamo1409-sys/podtask"
REMOTE="origin"
BRANCH="test"
LIVE_URL="https://test.podtask.org"
TIMEOUT_SECS="${DEPLOY_TIMEOUT:-600}"

cd "$(git rev-parse --show-toplevel)"

push_url="$(git remote get-url --push "$REMOTE" 2>/dev/null || true)"
if [[ "$push_url" != *"github.com/$REPO.git" && "$push_url" != *"github.com/$REPO" ]]; then
  echo "✗ $REMOTE push URL is '$push_url', not $REPO; refusing" >&2
  exit 1
fi

if [[ "${1:-}" != "--wait-only" ]]; then
  if [[ "$(git rev-parse --abbrev-ref HEAD)" != "$BRANCH" ]]; then
    echo "✗ not on $BRANCH (on $(git rev-parse --abbrev-ref HEAD)); podtask2 only deploys $BRANCH" >&2
    exit 1
  fi
  if [[ -n "$(git status --porcelain)" ]]; then
    echo "✗ working tree has uncommitted changes; commit (or stash) them first:" >&2
    git status --short >&2
    exit 1
  fi

  npm run --silent check
  git push -q "$REMOTE" "refs/heads/$BRANCH:refs/heads/$BRANCH"
fi

SHA="$(git rev-parse HEAD)"
echo "▲ pushed ${SHA:0:7} to $BRANCH — waiting for Vercel…"

start=$(date +%s)
state="pending"
target=""
while true; do
  json="$(gh api "repos/$REPO/commits/$SHA/status" 2>/dev/null || echo '{}')"
  state="$(echo "$json" | jq -r '[.statuses[]? | select(.context=="Vercel")][0].state // "pending"')"
  target="$(echo "$json" | jq -r '[.statuses[]? | select(.context=="Vercel")][0].target_url // ""')"
  case "$state" in
    success) echo "✓ deployed: $LIVE_URL"; echo "  vercel: $target"; exit 0 ;;
    failure|error) echo "✗ deploy $state: $target" >&2; exit 1 ;;
  esac
  if (( $(date +%s) - start > TIMEOUT_SECS )); then
    echo "✗ timed out after ${TIMEOUT_SECS}s (state=$state)" >&2; exit 1
  fi
  sleep 10
done
