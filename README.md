# lacus-go-imports

Tiny Go vanity import path server for **`go.lacus.solutions`**. It maps module
paths such as `go.lacus.solutions/cnpj-dv` to their source repositories using
the standard `<meta name="go-import">` protocol, so anyone can run:

```sh
go get go.lacus.solutions/cnpj-dv@v0.0.1
```

It is a directory of Go modules and their repositories, driven by a single
version-controlled file — [`registry.yaml`](./registry.yaml). Adding a new
repository or package means editing that file; no code changes are needed.

No database, no admin UI, no module proxy, no auth, no analytics. TypeScript on
Bun, deployable to Vercel (or served directly with `bun run start`).

## How Go vanity paths work

When you run `go get go.lacus.solutions/cnpj-dv@v0.0.1`, the Go toolchain
requests `https://go.lacus.solutions/cnpj-dv?go-get=1` and reads:

```html
<meta name="go-import" content="PREFIX VCS REPO_URL">
```

Go strips `PREFIX` from the module path and uses the remainder as the directory
inside `REPO_URL`. For `br-utils-go` the module lives in `cnpj-dv/`, so the
response is:

```html
<meta name="go-import" content="go.lacus.solutions git https://github.com/LacusSolutions/br-utils-go">
```

and the corresponding git tag is `cnpj-dv/v0.0.1`.

An optional `<meta name="go-source" ...>` adds source links for pkg.go.dev:

```html
<meta name="go-source" content="PREFIX REPO_URL TREE_TEMPLATE BLOB_TEMPLATE">
```

For GitHub, the templates are
`https://github.com/OWNER/REPO/tree/HEAD/{dir}` and
`https://github.com/OWNER/REPO/blob/HEAD/{dir}/{file}#L{line}`.

### Version naming convention

In all human-facing output (HTML index, headings, labels, descriptions, API
fields, README prose, release titles) versions are written **without** the
leading `v`: `0.0.1`, `1.2.3`, `2.0.0-rc.1`. The registry stores them the same
way (`version: "0.0.1"`).

The `v` is kept only where the Go toolchain parses the version and requires it:

- git tags for subdirectory modules: `cnpj-dv/v0.0.1`
- `go get` commands: `go get go.lacus.solutions/cnpj-dv@v0.0.1`
- `go.mod` requirements: `require go.lacus.solutions/cnpj-dv v0.0.1`
- output produced by Go itself, e.g. `go list -m -versions` returning `v0.0.1`

Never strip or rewrite the `v` in tags, Go commands or Go output: Go ignores
tags without it and rejects versions like `@0.0.1`. On the HTML index, the
human version `0.0.1` is shown next to the package, while the copyable command
keeps the valid Go syntax `@v0.0.1`.

## Endpoints

One catch-all handler serves every path:

| Request | Response |
| --- | --- |
| `GET /cnpj-dv?go-get=1` | `200` HTML with `go-import` (and `go-source`) meta tags in `<head>` |
| `GET /cnpj-dv` | `200` HTML with the same meta tags plus a small human page |
| `GET /example-tool/sub?go-get=1` | `200` with the `go.lacus.solutions/example-tool` prefix |
| `GET /` | `200` HTML index: prefixes, repositories, packages with human versions, `https://pkg.go.dev/...` links and copyable `go get ...@v0.0.1` commands |
| `GET /registry.json` | `200` JSON of the parsed registry (versions stay `v`-less) |
| `GET /unknown?go-get=1` | `404` HTML explanation |

Behavior details:

- Trailing slashes are normalized (`/cnpj-dv/` behaves like `/cnpj-dv`). The
  server never redirects, so `?go-get=1` is never dropped.
- All registry values are HTML-escaped before rendering.
- Only `GET` and `HEAD` are served; other methods get `405`.
- **Resolution rule:** the longest registered prefix matching on a path-segment
  boundary wins. `go.lacus.solutions` matches `go.lacus.solutions/cnpj-dv` but
  not `go.lacus.solutions-evil.test` or `go.lacus.solutions/example-toolbox`.
  Entries with a `packages` list only resolve their listed packages (and
  subpackages); any other path under that prefix — e.g. `/unknown` — returns
  `404`. Entries without a `packages` list cover their whole subtree.

## Local development

Requires [Bun](https://bun.sh) (1.2+).

```sh
bun install
bun run dev        # http://localhost:3000, reloads on change
bun test           # unit + handler tests
bun run typecheck  # tsc --noEmit
bun run validate   # validate registry.yaml
```

Try it locally:

```sh
curl -s 'http://localhost:3000/cnpj-dv?go-get=1'
curl -s 'http://localhost:3000/example-tool/sub?go-get=1'
curl -s 'http://localhost:3000/' | grep 'go get'
curl -s 'http://localhost:3000/registry.json'
```

`PORT` (default `3000`), `HOST` (default `0.0.0.0`) and `REGISTRY_PATH`
(default `./registry.yaml`) can be set via environment variables.

For a plain long-running server (VPS, container, systemd) use
`bun run start` — it is the `Bun.serve` alternative to Vercel and has no extra
dependencies.

## Registry: adding a repository or package

[`registry.yaml`](./registry.yaml) is a list of entries:

```yaml
- prefix: go.lacus.solutions          # required, unique, lowercase
  vcs: git                            # optional, defaults to git
  repo: https://github.com/LacusSolutions/br-utils-go  # required, HTTPS
  description: Short human description.                 # optional
  source:                             # optional, go-source templates
    tree: https://github.com/LacusSolutions/br-utils-go/tree/HEAD/{dir}
    blob: https://github.com/LacusSolutions/br-utils-go/blob/HEAD/{dir}/{file}#L{line}
  packages:                           # optional, display + path resolution
    - name: cnpj-dv
      version: 0.0.1                  # no leading "v"
```

The registry is validated at startup (`bun run start` / Vercel) and in tests
(`bun run validate`, `bun test`). Validation rejects: duplicate prefixes,
missing `prefix`/`repo`, non-HTTPS repo URLs, credentials in URLs, prefixes with
trailing slashes or upper case, prefixes from more than one domain, unknown
fields, invalid `source` templates, and package versions that start with `v`
or are not semantic versions.

### Multi-module repository (subdirectories)

Register the full module path prefix (here the domain root) and list each
package directory under `packages`:

```yaml
- prefix: go.lacus.solutions
  repo: https://github.com/LacusSolutions/br-utils-go
  packages:
    - name: cnpj-dv
      version: 0.0.1
```

`go.lacus.solutions/cnpj-dv` resolves to directory `cnpj-dv/` of the
repository, and its tag is `cnpj-dv/v0.0.1`. Only listed packages (and their
subpackages) resolve; everything else under the prefix is `404`.

To publish a new package in that repository, add an entry under `packages`
with its version (no `v`) and push a tag such as `new-pkg/v0.0.1`.

### Single-module repository at its root

Register the full module path as the prefix. No `packages` list is needed; the
prefix covers its whole subtree:

```yaml
- prefix: go.lacus.solutions/mytool
  repo: https://github.com/LacusSolutions/mytool
```

Tags are plain `v0.0.1`. See the seeded `go.lacus.solutions/example-tool`
entry.

### Namespaced multi-module repository

Use `<domain>/<repo-name>` as the prefix so `go.lacus.solutions/<repo>/<module>`
maps to directory `<module>/` in that repository, with tags
`<module>/v0.0.1`:

```yaml
- prefix: go.lacus.solutions/another-repo
  repo: https://github.com/LacusSolutions/another-repo
  packages:
    - name: widget
      version: 0.0.1
```

Then `go.lacus.solutions/another-repo/widget` emits the prefix
`go.lacus.solutions/another-repo` and resolves to directory `widget/`. Packages
listed under the prefix are also gated like above; omit `packages` to let the
whole subtree resolve.

Commit the change, push, and the deployment picks it up. Run `bun test` and
`bun run validate` before pushing.

## Deployment on Vercel

The project ships ready for Vercel:

- `api/index.ts` is a Node-runtime function built on `src/node-adapter.ts`,
  which adapts Vercel's Node request to the same handler used by `Bun.serve`.
- `vercel.json` rewrites `/` to `/api` and every other path `/(.*)` to
  `/api?__path=$1`, so the single function serves the entire domain. (Vercel's
  `/api/<path>` dynamic routes only matched one segment, so nested paths such
  as `/example-tool/sub` are forwarded through the `__path` query parameter
  instead. The adapter removes no user query parameters — `?go-get=1` passes
  through untouched.)
- `vercel.json` bundles `registry.yaml` into both functions (`includeFiles`),
  so the registry is read at runtime from the function bundle.
- `.vercelignore` keeps tests and logs out of the upload.
- There is no build step (`framework` is `null`); Vercel detects Bun from
  `bun.lock` and installs dependencies automatically.

### Option A — deploy with the Vercel CLI (no Git remote needed)

```sh
# from the project root
npm install -g vercel      # or: bun install -g vercel
vercel login
vercel                     # first run: link/create the project (preview deploy)
vercel --prod              # production deploy
```

Answer the first-run prompts with the defaults (project name `lacus-go-imports`,
no framework preset, no build command). `vercel dev` also works locally, and
reads `registry.yaml` directly.

### Option B — deploy from Git (automatic deploys on push)

1. Create an empty repository, e.g. `LacusSolutions/lacus-go-imports`, then
   push this project to it:

   ```sh
   git remote add origin git@github.com:LacusSolutions/lacus-go-imports.git
   git push -u origin main
   ```

2. In the Vercel dashboard, **Add New → Project** and import that repository.
   Leave Framework Preset as **Other**, Build Command empty, Output Directory
   empty, and Install Command at the default (`bun install`, detected from
   `bun.lock`).
3. Deploy. Every push to `main` then deploys production; other branches get
   preview URLs.

### Attach the custom domain `go.lacus.solutions`

1. In the Vercel project, open **Settings → Domains** and add
   `go.lacus.solutions`.
2. At your DNS provider, create the record Vercel shows for the domain:
   - subdomain: `CNAME` `go` → `cname.vercel-dns.com`
   - apex domain: `A` `@` → `76.76.21.21` (or the value Vercel displays)
   - if the domain's nameservers are delegated to Vercel, no manual DNS record
     is needed.
   Vercel verifies ownership (TXT or nameserver delegation) and issues a TLS
   certificate automatically.
3. Wait until the domain shows as valid, then confirm HTTPS works:

   ```sh
   curl -sI 'https://go.lacus.solutions/cnpj-dv?go-get=1'
   ```

Go requires HTTPS for vanity import paths, so the domain must be served behind
a valid certificate; Vercel provisions and renews it automatically.

To redeploy after editing `registry.yaml`, commit and push (or run
`vercel --prod`).

## Manual verification

Once deployed (or against a tunnel in front of `bun run dev`):

```sh
# 1. The go-import meta tag (no redirect, query preserved)
curl -s 'https://go.lacus.solutions/cnpj-dv?go-get=1'

# 2. Versions as Go sees them. Versions appear once the repository has tags
#    like cnpj-dv/v0.0.1 (the leading "v" after the slash is required).
GOPROXY=direct go list -m -versions go.lacus.solutions/cnpj-dv

# 3. Actual download in a scratch module
mkdir /tmp/vanity-check && cd /tmp/vanity-check && go mod init example.com/check
go get go.lacus.solutions/cnpj-dv@v0.0.1
```

Expected: step 1 prints an HTML page whose `<head>` contains
`<meta name="go-import" content="go.lacus.solutions git https://github.com/LacusSolutions/br-utils-go">`;
step 2 lists `v0.0.1` (and later versions) from the `cnpj-dv/v...` tags; step 3
adds `go.lacus.solutions/cnpj-dv v0.0.1` to `go.mod`.

## Project layout

```
registry.yaml          Source of truth: prefixes, repos, packages, versions
src/registry.ts        Types, YAML parsing, validation
src/resolve.ts         Path normalization and longest-prefix resolution
src/render.ts          HTML escaping and page rendering (index, go-get, 404)
src/handler.ts         Catch-all Fetch-style handler
src/node-adapter.ts    Node (req, res) adapter used by Vercel functions
src/server.ts          Bun.serve entry point (local dev / plain server)
src/validate.ts        CLI registry check (bun run validate)
api/index.ts           Vercel function serving every path (rewritten to /api)
test/                  bun test suites (resolve, registry, handler)
vercel.json            Catch-all rewrites + registry.yaml bundling
.vercelignore          Files excluded from the Vercel upload
```
