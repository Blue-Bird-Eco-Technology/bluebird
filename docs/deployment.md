# Deployment

The app is served at **https://auto.bluebird.name** from our Hetzner server (`2.29.22.149`).
GitHub Pages and Firebase are no longer used.

## How a change goes live

1. Merge or push to `main`.
2. Within about a minute the server picks it up by itself. You don't need to do anything else.

Under the hood:

- `auto-deploy.timer` runs [`deploy/auto-deploy.sh`](../deploy/auto-deploy.sh) every minute as the
  unprivileged `autodeploy` user (no SSH access, no sudo).
- The script fetches `main` from GitHub. If the commit changed, it exports that commit into
  `/srv/autodeploy/releases/<sha>` and atomically switches the `/srv/autodeploy/current` symlink.
  Caddy serves the site from `current`.
- Not deployed to the website: `.github`, `docs`, `deploy`, `pocketbase`, dotfiles.
- New or changed files in `pocketbase/pb_migrations/` are copied to `/srv/autodeploy/pb_migrations`.
  `pocketbase-migrations.path` then restarts PocketBase, which applies them on start.
  **Migrations are never deleted.** To undo a schema change, add a new migration.
- Nothing from the repository is executed by the deploy script. Only migrations run, inside PocketBase.
- Caddy sends `Cache-Control: no-cache`, so browsers pick up new CSS/JS right after a deploy.

The repository copies in `deploy/` are for reference. The live files are
`/usr/local/bin/auto-deploy.sh` and `/etc/systemd/system/{auto-deploy.service,auto-deploy.timer,pocketbase-migrations.path,pocketbase-restart.service}`.

## Useful commands (on the server)

```bash
# What is live and the recent deploy log
readlink /srv/autodeploy/current
journalctl -u auto-deploy.service -n 30 --no-pager

# Deploy right now instead of waiting for the timer
systemctl start auto-deploy.service

# Roll back to a previous release (the last 5 are kept)
ls -t /srv/autodeploy/releases
sudo -u autodeploy ln -sfn /srv/autodeploy/releases/<sha> /srv/autodeploy/current
# Note: the next commit pushed to main will deploy again. Revert the bad commit in git.

# Pause automatic deploys
systemctl stop auto-deploy.timer      # resume: systemctl start auto-deploy.timer
```

## Backend

- PocketBase runs as `pocketbase.service` on `127.0.0.1:8090`. Caddy proxies `/api/*`, and `/_/` (admin) is blocked from outside.
- Admin UI: `ssh -L 8090:127.0.0.1:8090 <server>`, then open http://127.0.0.1:8090/_/.
- Data: `/var/lib/pocketbase/pb_data`. A built-in backup runs daily at 03:30 UTC, and the last 7 are kept.

## Local development

PocketBase can serve the static files and the API on the same origin:

```bash
pocketbase serve --dir=./pb_data --migrationsDir=./pocketbase/pb_migrations --publicDir=.
# open http://127.0.0.1:8090/
```

The SDK uses the same origin (`new PocketBase("/")`), so no config change is needed between local and production.
