#!/usr/bin/env bash
# Deploy the podtask2 Next.js app to its own Vercel project.
#
# podtask2 is a separate copy of Podtask. Its Vercel project is connected to
# GitHub (eliavbenhamo1409-sys/podtask2); every push to `main` there triggers
# a build. The original product (eliavbenhamo1409-sys/podtask) is never
# touched by this script. It is deliberately narrow:
#   0. refuses to run unless `origin` is the podtask2 repo
#   1. refuses to run with uncommitted changes (commit explicitly first, so a
#      stray working-tree edit never ships by accident)
#   2. runs the local gates: typecheck + lint
#   3. pushes main to origin (podtask2)
#   4. polls the GitHub commit status that Vercel reports until it settles
#   5. prints the deployment URL
#
# Usage:
#   scripts/deploy.sh               # gate, push HEAD, wait for Vercel
#   scripts/deploy.sh --wait-only   # only poll the current HEAD
set -euo pipefail

REPO="eliavbenhamo1409-sys/podtask2"
# Fill in once the podtask2 Vercel project has its production URL.
LIVE_URL="${PODTASK2_LIVE_URL:-the podtask2 Vercel project}"
BRANCH="main"
TIMEOUT_SECS="${DEPLOY_TIMEOUT:-600}"

cd "$(git rev-parse --show-toplevel)"

origin_url="$(git remote get-url --push origin 2>/dev/null || true)"
if [[ "$origin_url" != *"/podtask2.git" && "$origin_url" != *"/podtask2" ]]; then
  echo "✗ origin push URL is '$origin_url', not the podtask2 repo; refusing to push" >&2
  exit 1
fi

if [[ "${1:-}" != "--wait-only" ]]; then
  if [[ "$(git rev-parse --abbrev-ref HEAD)" != "$BRANCH" ]]; then
    echo "✗ not on $BRANCH (on $(git rev-parse --abbrev-ref HEAD)); merge first" >&2
    exit 1
  fi
  if [[ -n "$(git status --porcelain)" ]]; then
    echo "✗ working tree has uncommitted changes; commit (or stash) them first:" >&2
    git status --short >&2
    exit 1
  fi

  npm run --silent check
  git push -q origin "$BRANCH"
fi

SHA="$(git rev-parse HEAD)"
echo "▲ pushed ${SHA:0:7} — waiting for Vercel…"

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
