#!/usr/bin/env bash
# Re-runs the failed osv-scanner check of each open pull request against main, after the
# OSV Scanner run on main passes again. The check merges the current main before it scans
# (see osv-scanner.yml), so a re-run picks up the fix without a change to the branch.
# A re-run uses the workflow file of the first run, so a check from before osv-scanner.yml
# had the merge step needs a new pull_request run instead.
# Usage: osv-recheck.sh <run-id-on-main>
# Environment: GITHUB_REPOSITORY, GH_TOKEN for gh, and optionally WAIT_SECONDS and
# POLL_SECONDS for the wait on checks that are still running.
set -euo pipefail

RUN_ID="$1"
REPO="$GITHUB_REPOSITORY"
WAIT_SECONDS="${WAIT_SECONDS:-1800}"
POLL_SECONDS="${POLL_SECONDS:-60}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"
WORKFLOW="repos/$REPO/actions/workflows/osv-scanner.yml/runs"

# Only act when main goes from failing to passing. While main passes, a failed check is
# for the pull request's own change. Fork pull requests can also call their branch main,
# so look only at the events that scan main itself.
CREATED=$(gh api "repos/$REPO/actions/runs/$RUN_ID" --jq .created_at)
PREVIOUS=$(for EVENT in push schedule workflow_dispatch; do
  gh api "$WORKFLOW?branch=main&event=$EVENT&status=completed&created=<$CREATED&per_page=1" \
    --jq '.workflow_runs[0] | select(.) | "\(.created_at) \(.conclusion)"'
done | sort -r | head -n 1 | cut -d' ' -f2)
if [ "$PREVIOUS" != "failure" ]; then
  echo "The previous OSV Scanner run on main did not fail (${PREVIOUS:-none}). Nothing to re-check." | tee -a "$SUMMARY"
  exit 0
fi

# Prints "<run id> <status> <conclusion>" of the latest check for a head commit.
latest_check() {
  gh api "$WORKFLOW?event=pull_request&head_sha=$1&per_page=1" \
    --jq '.workflow_runs[0] | select(.) | "\(.id) \(.status) \(.conclusion // "none")"'
}

rerun() {
  if gh api -X POST "repos/$REPO/actions/runs/$2/rerun-failed-jobs" --silent; then
    echo "Re-ran the osv-scanner check of #$1." | tee -a "$SUMMARY"
  else
    echo "::warning::Could not re-run the osv-scanner check of #$1 (run $2)."
  fi
}

# Stacked pull requests merge their own base branch, which this fix has not reached yet.
PENDING=()
while read -r NUMBER SHA; do
  read -r ID STATUS CONCLUSION < <(latest_check "$SHA") || continue
  if [ "$STATUS" != "completed" ]; then
    # It can have fetched main before the fix. This is the only sweep, so wait for it.
    PENDING+=("$NUMBER $SHA $ID")
  elif [ "$CONCLUSION" = "failure" ]; then
    rerun "$NUMBER" "$ID"
  fi
done < <(gh api --paginate "repos/$REPO/pulls?state=open&base=main&per_page=100" --jq '.[] | "\(.number) \(.head.sha)"')

DEADLINE=$((SECONDS + WAIT_SECONDS))
while [ "${#PENDING[@]}" -gt 0 ] && [ "$SECONDS" -lt "$DEADLINE" ]; do
  sleep "$POLL_SECONDS"
  STILL=()
  for ENTRY in "${PENDING[@]}"; do
    read -r NUMBER SHA ID <<< "$ENTRY"
    read -r LATEST STATUS CONCLUSION < <(latest_check "$SHA") || continue
    # A newer run for the same commit started after this sweep and has the fix.
    if [ "$LATEST" != "$ID" ]; then
      continue
    elif [ "$STATUS" != "completed" ]; then
      STILL+=("$ENTRY")
    elif [ "$CONCLUSION" = "failure" ]; then
      rerun "$NUMBER" "$ID"
    fi
  done
  PENDING=(${STILL[@]+"${STILL[@]}"})
done
for ENTRY in ${PENDING[@]+"${PENDING[@]}"}; do
  echo "::warning::The osv-scanner check of #${ENTRY%% *} did not finish in time. Re-run it by hand if it fails."
done
