#!/usr/bin/env bash
# Puts dist/ on a branch of its own. main → "dist" plus a build-<version> tag. develop → "preview".
# Usage: tools/package.sh main|develop
set -euo pipefail
cd "$(dirname "$0")/.."
from="${1:?main or develop}"; version="$(node -p "require('./dist/build.json').version" 2>/dev/null || node -e "console.log(JSON.parse(require('fs').readFileSync('dist/build.json')).version)")"
case "$from" in main) to=dist;; develop) to=preview;; *) echo "Only main and develop are packaged."; exit 0;; esac
if [ "$to" = dist ] && git ls-remote --exit-code --tags origin "refs/tags/build-$version" >/dev/null; then
  echo "::notice::Version $version is already packaged. To release these changes, raise the version in package.json and add it to CHANGELOG.md."; exit 0; fi
work="$(mktemp -d)"; trap 'git worktree remove --force "$work" 2>/dev/null || true' EXIT
if git fetch -q --depth 1 origin "$to" 2>/dev/null; then git worktree add -q --detach "$work" FETCH_HEAD; else git worktree add -q --detach "$work"; git -C "$work" checkout -q --orphan "$to-new"; fi
git -C "$work" rm -rqf . 2>/dev/null || true
cp -R dist/. "$work/"; touch "$work/.nojekyll"
git -C "$work" add -A
git -C "$work" -c user.name="Nola Drift" -c user.email="SammiBabe666@users.noreply.github.com" commit -qm "Package $version" || { echo "Nothing changed."; exit 0; }
git -C "$work" push -q origin "HEAD:refs/heads/$to"
if [ "$to" = dist ]; then git -C "$work" tag "build-$version" && git -C "$work" push -q origin "build-$version"; fi
echo "Packaged $version on the $to branch."
