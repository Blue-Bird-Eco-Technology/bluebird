#!/bin/bash
# Pull-based deploy for auto.bluebird.name.
# Runs every minute (systemd timer) as the unprivileged "autodeploy" user:
#   1. fetch main from GitHub (public repo, no credentials);
#   2. if main moved, export the commit into a new release directory and
#      atomically point $BASE/current (Caddy root) at it;
#   3. copy PocketBase migrations; a systemd path unit restarts PocketBase
#      (which applies them) when that directory changes.
# Only git + tar + cp run here: nothing from the repository is executed.
set -euo pipefail

REPO_URL="https://github.com/Blue-Bird-Eco-Technology/bluebird.git"
BRANCH="main"
BASE="/srv/autodeploy"
MIRROR="$BASE/bluebird.git"
RELEASES="$BASE/releases"
LIVE_LINK="$BASE/current"
MIGRATIONS_SRC="pocketbase/pb_migrations"
MIGRATIONS_DST="$BASE/pb_migrations"
KEEP=5
# Files and folders that are not part of the website.
EXCLUDE=(.git .github .gitattributes .gitignore docs deploy pocketbase README.md)

log() { echo "$*"; }

exec 9>"$BASE/.lock"
flock -n 9 || { log "another deploy is running"; exit 0; }

if [ ! -d "$MIRROR" ]; then
  git clone --quiet --bare --single-branch --branch "$BRANCH" "$REPO_URL" "$MIRROR"
fi

git -C "$MIRROR" fetch --quiet --prune origin "+refs/heads/$BRANCH:refs/heads/$BRANCH"
SHA=$(git -C "$MIRROR" rev-parse "refs/heads/$BRANCH")
SHORT=${SHA:0:12}

CURRENT=""
[ -L "$LIVE_LINK" ] && CURRENT=$(basename "$(readlink "$LIVE_LINK")")
if [ "$CURRENT" = "$SHORT" ] && [ "${1:-}" != "--force" ]; then
  exit 0
fi

log "deploying $SHORT (was: ${CURRENT:-none}): $(git -C "$MIRROR" log -1 --format='%an, %s' "$SHA")"

TARGET="$RELEASES/$SHORT"
TMP="$RELEASES/.tmp-$SHORT-$$"
rm -rf "$TMP"
mkdir -p "$TMP"
git -C "$MIRROR" archive --format=tar "$SHA" | tar -x -C "$TMP"

# Migrations: copy new/changed files only; never delete applied ones.
if [ -d "$TMP/$MIGRATIONS_SRC" ]; then
  for f in "$TMP/$MIGRATIONS_SRC"/*.js; do
    [ -e "$f" ] || continue
    dst="$MIGRATIONS_DST/$(basename "$f")"
    if ! cmp -s "$f" "$dst"; then
      install -m 0644 "$f" "$dst"
      log "migration updated: $(basename "$f")"
    fi
  done
fi

for x in "${EXCLUDE[@]}"; do rm -rf "${TMP:?}/$x"; done
[ -f "$TMP/index.html" ] || { log "ERROR: no index.html in $SHORT, aborting"; rm -rf "$TMP"; exit 1; }
find "$TMP" -type d -exec chmod 755 {} +
find "$TMP" -type f -exec chmod 644 {} +

rm -rf "$TARGET"
mv "$TMP" "$TARGET"

# Atomic switch: create the new link next to the old one, then rename over it.
ln -sfn "$TARGET" "$LIVE_LINK.new"
mv -T "$LIVE_LINK.new" "$LIVE_LINK"
log "live: $LIVE_LINK -> $TARGET"

# Keep the newest $KEEP releases (by mtime), never the live one.
ls -1dt "$RELEASES"/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  old=${old%/}
  [ "$old" = "$TARGET" ] && continue
  rm -rf "$old"
  log "removed old release $(basename "$old")"
done
