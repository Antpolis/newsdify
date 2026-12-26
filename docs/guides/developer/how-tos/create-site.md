# How to Create a New Site

Each website lives in its own isolated directory (any path on disk, e.g. `./site` or `/home/alice/my-site`) with its own PostgreSQL database.

## 1. Create the Site Directory

```bash
mkdir -p my-site/{plugins,themes,public,uploads}
```

## 2. Add `newsdify.config.json`

Create `my-site/newsdify.config.json` with your site metadata, active theme, and database settings (or configure DB credentials via environment variables).

## 3. Run Database Migrations

```bash
pnpm newsdify db migrate --db-host localhost --db-port 5432 --db-user newsdify --db-password <pass> --db-name my_site
```

## 4. Install a Theme (and Optional Plugins)

```bash
pnpm newsdify theme build themes/default --out my-site/themes/default
pnpm newsdify plugin build plugins/<id> --out my-site/plugins/<id>
```

## 5. Start the Site

```bash
pnpm newsdify dev --site ./my-site --port 3000
```

For production, use `newsdify start --site /path/to/my-site` managed by your hosting supervisor or Docker (see [infrastructure-architecture.md](../../../architecture/infrastructure-architecture.md)).
