#!/usr/bin/env bash
# Opens one issue per new upstream T3 nightly, assigned to the fork owner so GitHub actually
# notifies them, and lists the upstream commits most likely to matter to the fork.
# Runs inside a full checkout of the fork's default branch. DRY_RUN=1 prints instead of writing.
set -euo pipefail

: "${UPSTREAM_REPO:?}" "${GITHUB_REPOSITORY:?}" "${ASSIGNEE:?}"
# Subjects of upstream commits that touch what the fork customizes.
RELEVANT_PATTERN=${RELEVANT_PATTERN:-'antigravity|\bagy\b|gemini|quota|usage|transcri|video'}
# Fork-modified files that change too often upstream to be worth listing.
IGNORED_PATHS=${IGNORED_PATHS:-'^\.github/|/i18n/|/translations/|\.test\.[cm]?[jt]sx?$'}
MAX_LINES=40

title_prefix="T3 Nightly "
title_suffix=" disponibile"

tag=$(gh release list --repo "$UPSTREAM_REPO" --limit 50 \
  --json tagName,publishedAt,isPrerelease,isDraft \
  --jq '[.[] | select(.isPrerelease and (.isDraft | not) and (.tagName | test("^v[0-9]+\\.[0-9]+\\.[0-9]+-nightly\\.[0-9]{8}\\.[0-9]+$")))] | max_by(.tagName | split(".") | .[-1] | tonumber) | .tagName // empty')
if [[ -z "$tag" ]]; then
  echo "No published nightly found among the 50 most recent releases."
  exit 0
fi

git fetch --quiet --no-tags --filter=blob:none "https://github.com/$UPSTREAM_REPO.git" \
  "+refs/tags/$tag:refs/tags/$tag"
if [[ $(git rev-list --count "HEAD..$tag") == 0 ]]; then
  echo "$tag is already included in the default branch."
  exit 0
fi

title="$title_prefix$tag$title_suffix"
issues=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues?state=all&per_page=100" \
  --jq '.[] | select(has("pull_request") | not) | [.number, .state, .title] | @tsv')
if cut -f3 <<< "$issues" | grep -Fxq -- "$title"; then
  echo "An issue already exists for $tag."
  exit 0
fi

base=$(git merge-base HEAD "$tag")
# One markdown line per commit; GitHub links `owner/repo@sha` to the commit.
format="- $UPSTREAM_REPO@%h %s"
list() {
  local lines count
  lines=$(cat)
  count=$(grep -c . <<< "$lines" || true)
  if [[ $count == 0 ]]; then
    echo "_Nessuno._"
  else
    head -n "$MAX_LINES" <<< "$lines"
    if ((count > MAX_LINES)); then echo "- …e altri $((count - MAX_LINES))"; fi
  fi
}

total=$(git rev-list --count --no-merges "$base..$tag")
relevant=$(git log --no-merges --format="$format" "$base..$tag" | grep -iE -- "$RELEVANT_PATTERN" || true)

mapfile -t fork_files < <(git diff --name-only "$base" HEAD | grep -vE -- "$IGNORED_PATHS" || true)
overlapping=""
if ((${#fork_files[@]} > 0)); then
  overlapping=$(git log --no-merges --format="$format" "$base..$tag" -- "${fork_files[@]}" |
    grep -vxF -f <(printf '%s\n' "$relevant") || true)
fi

default_branch=$(gh api "repos/$GITHUB_REPOSITORY" --jq .default_branch)
comparison="$default_branch...${UPSTREAM_REPO%%/*}:$tag"
body=$(
  cat << EOF
@$ASSIGNEE T3 Code ha pubblicato la nightly \`$tag\`. Il branch \`$default_branch\` non la include ancora: $total commit upstream da integrare.

- [Release ufficiale](https://github.com/$UPSTREAM_REPO/releases/tag/$tag)
- [Confronto con il fork](https://github.com/$GITHUB_REPOSITORY/compare/$comparison)

### Rilevanti per il fork
Commit il cui titolo cita \`$RELEVANT_PATTERN\`: possono sostituire o migliorare quello che il fork fa da sé.

$(list <<< "$relevant")

### Toccano file modificati dal fork
Probabili conflitti al merge.

$(list <<< "$overlapping")
EOF
)

if [[ ${DRY_RUN:-} == 1 ]]; then
  printf 'Would open "%s" assigned to %s:\n\n%s\n' "$title" "$ASSIGNEE" "$body"
  exit 0
fi

number=$(gh api --method POST "repos/$GITHUB_REPOSITORY/issues" \
  -f title="$title" -f body="$body" -f "assignees[]=$ASSIGNEE" --jq .number)
echo "Opened https://github.com/$GITHUB_REPOSITORY/issues/$number"

# Older nightly issues are superseded: the new one covers every commit they listed.
while IFS=$'\t' read -r old state old_title; do
  [[ $state == open && $old != "$number" && $old_title == "$title_prefix"*"$title_suffix" ]] || continue
  gh api --method POST "repos/$GITHUB_REPOSITORY/issues/$old/comments" \
    -f body="Superata da #$number." --silent
  gh api --method PATCH "repos/$GITHUB_REPOSITORY/issues/$old" \
    -f state=closed -f state_reason=not_planned --silent
  echo "Closed #$old"
done <<< "$issues"
