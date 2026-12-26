# Infrastructure Architecture

Overview of the runtime infrastructure required to host and operate a Newsdify website.

## Service Topology

```mermaid
flowchart LR
  Client["Client / Browser"] -->|HTTPS| Proxy["Reverse Proxy / TLS\n(Nginx, Caddy, or LB)"]
  Proxy -->|HTTP + X-Forwarded-*| App["Newsdify Site Process\n(Node.js 22+)"]
  Supervisor["Hosting Supervisor\n(systemd / Docker / PM2)"] -.->|"manage, /health, /ready, SIGTERM"| App
  App -->|SQL| DB[("PostgreSQL\n(1 DB per site)")]
  App -->|Read / Write| Storage["Site Storage\n(<site-dir>)"]
  Platform["Shared Core\n(read-only packages/*)"] -.->|load| App
```

## Core Components

- **Application Process (Node.js 22+):** One process per website (`newsdify start`), managed by a hosting supervisor (e.g. systemd, Docker/container orchestrator, or PM2).
- **Reverse Proxy / TLS Termination:** Nginx, Caddy, or a cloud load balancer forwarding HTTPS traffic to the site process, passing `X-Forwarded-For` / `X-Forwarded-Proto`.
- **Database (PostgreSQL):** Single PostgreSQL database per website (configured via `host`, `port`, `username`, `password`, `database` — see [data-architecture.md](data-architecture.md)). Schema migrations run via `newsdify db migrate`.
- **File Storage:** Persistent filesystem directory per site (`--site <dir>`, default `./site`; any folder such as `/home/<user>/site` on shared hosting) storing:
  - `newsdify.config.json` (site configuration)
  - `plugins/` (pre-bundled single-file ESM plugin bundles)
  - `themes/` (pre-bundled Vue 3 SSR themes)
  - `public/` (root-level static files such as `robots.txt`, `favicon.ico`)
  - `uploads/` (user-uploaded media files)

## Health Checks & Graceful Reload

- **Liveness:** `GET /health`
- **Readiness:** `GET /ready`
- **Plugin / Theme Updates:** No hot module replacement (HMR). Deploy updates by starting the new process, waiting for `/ready` to pass, switching traffic at the reverse proxy, and sending `SIGTERM` to drain the old process cleanly.

## Host-Level Isolation

- Run each website under its own OS user or container with filesystem access scoped strictly to its `<site-dir>` (e.g. `/home/<user>/site`).
- Share the platform runtime read-only across sites on multi-site hosts.
- Never run `npm install` on hosting servers — plugins and themes must be pre-bundled before deployment.
- See [technical-architecture.md](technical-architecture.md) for the multi-tenant model, environment variables, and `NEWSDIFY_SECRET_*` secret-stripping rules.

## Docker Hosting

Each website can run as a container paired with a PostgreSQL container and a persistent volume for its site directory:

```yaml
services:
  postgres:
    image: postgres:17-alpine
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U newsdify"]
      interval: 5s
      timeout: 5s
      retries: 5

  site:
    build: .
    command: node packages/cli/dist/bin.js start --site /srv/site
    ports:
      - "3000:3000"
    volumes:
      - ./site:/srv/site
    depends_on:
      postgres:
        condition: service_healthy
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://localhost:3000/ready || exit 1"]
      interval: 10s
      timeout: 5s
      retries: 3

volumes:
  pgdata:
```

- Run migrations before switching traffic: `docker compose exec site node packages/cli/dist/bin.js db migrate`.
- For multi-site hosts, run one `site` service per website with its own mounted site directory and isolated PostgreSQL database.
