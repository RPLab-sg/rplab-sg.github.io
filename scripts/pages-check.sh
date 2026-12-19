#!/usr/bin/env bash
set -euo pipefail

content_only() {
  local changes modes path runs previous
  [[ ${BEFORE:-} =~ ^[0-9a-f]{40}$ ]] || return 1
  git cat-file -e "$BEFORE^{commit}" 2>/dev/null ||
    git fetch --no-tags --depth=1 origin "$BEFORE" >&2 || return 1
  changes=$(git diff --raw --no-renames "$BEFORE" HEAD --) || return 1
  while IFS=$'\t' read -r modes path; do
    [[ $modes =~ ^:(100644|000000)[[:space:]](100644|000000)[[:space:]] ]] || return 1
    [[ $path =~ ^app/content/(members|news|outputs|schools|departments|settings)/[a-z0-9-]+\.json$ ||
       $path =~ ^public/images/([a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.(webp|png|jpe?g)$ ]] || return 1
  done <<< "$changes"
  runs="repos/$GITHUB_REPOSITORY/actions/workflows/deploy.yml/runs"
  previous=$(gh api "$runs?branch=main&event=push&head_sha=$BEFORE&status=success&per_page=1" \
    --jq '.workflow_runs[0].head_sha') || return 1
  [[ $previous == "$BEFORE" ]]
}

if content_only; then
  echo content_only=true
else
  echo content_only=false
fi
