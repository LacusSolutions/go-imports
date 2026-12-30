import type { Registry, RegistryEntry, RegistryPackage } from "./registry.ts";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function packageModulePath(prefix: string, pkg: RegistryPackage): string {
  return `${prefix}/${pkg.name}`;
}

function packageUrl(prefix: string, pkg: RegistryPackage): string {
  return `https://pkg.go.dev/${packageModulePath(prefix, pkg)}`;
}

function goGetCommand(prefix: string, pkg: RegistryPackage): string {
  // Go requires the leading "v" in the version after "@".
  return `go get ${packageModulePath(prefix, pkg)}@v${pkg.version}`;
}

function metaTags(entry: RegistryEntry): string {
  const lines = [
    `  <meta name="go-import" content="${escapeHtml(`${entry.prefix} ${entry.vcs} ${entry.repo}`)}">`,
  ];
  if (entry.source !== undefined) {
    const content = `${entry.prefix} ${entry.repo} ${entry.source.tree} ${entry.source.blob}`;
    lines.push(`  <meta name="go-source" content="${escapeHtml(content)}">`);
  }
  return lines.join("\n");
}

const BASE_STYLES = `
  :root {
    color-scheme: light dark;
    --bg: #ffffff;
    --fg: #1c1e21;
    --muted: #5b6470;
    --card: #f5f7fa;
    --border: #d9dee5;
    --accent: #0b5fff;
    --code-bg: #eef1f5;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #121417;
      --fg: #e8eaed;
      --muted: #9aa3ad;
      --card: #1a1e23;
      --border: #2c3239;
      --accent: #6ea8ff;
      --code-bg: #23282e;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--fg);
    font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  main { max-width: 780px; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
  h1 { font-size: 1.75rem; margin: 0 0 0.25rem; word-break: break-word; }
  h2 { font-size: 1.15rem; margin: 2rem 0 0.75rem; }
  p { margin: 0.5rem 0; }
  a { color: var(--accent); }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.92em; }
  .muted { color: var(--muted); }
  .packages { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.75rem; }
  .package {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.85rem 1rem;
  }
  .package-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.6rem; }
  .package-name { font-weight: 600; word-break: break-word; }
  .version {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.8rem;
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .command {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.5rem;
    flex-wrap: wrap;
  }
  .command code {
    background: var(--code-bg);
    padding: 0.3rem 0.55rem;
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  button.copy {
    font: inherit;
    font-size: 0.8rem;
    padding: 0.25rem 0.6rem;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--fg);
    cursor: pointer;
  }
  button.copy:hover { border-color: var(--accent); }
  .repos { padding-left: 1.1rem; }
  .repos li { margin-bottom: 0.75rem; }
  footer { margin-top: 2.5rem; color: var(--muted); font-size: 0.85rem; }
`;

function copyScript(): string {
  return `<script>
document.addEventListener("click", function (event) {
  var target = event.target;
  var button = target && target.closest ? target.closest("[data-copy]") : null;
  if (!button) return;
  var text = button.getAttribute("data-copy") || "";
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () {
      var label = button.textContent;
      button.textContent = "Copied";
      setTimeout(function () { button.textContent = label; }, 1200);
    }, function () {});
  }
});
</script>`;
}

function packageCard(prefix: string, pkg: RegistryPackage): string {
  const modulePath = packageModulePath(prefix, pkg);
  const command = goGetCommand(prefix, pkg);
  return `      <li class="package">
        <div class="package-head">
          <a class="package-name" href="${escapeHtml(packageUrl(prefix, pkg))}">${escapeHtml(modulePath)}</a>
          <span class="version" title="Latest version">${escapeHtml(pkg.version)}</span>
        </div>
        <div class="command">
          <code>${escapeHtml(command)}</code>
          <button class="copy" type="button" data-copy="${escapeHtml(command)}">Copy</button>
        </div>
      </li>`;
}

function documentShell(options: {
  title: string;
  head?: string;
  body: string;
  script?: boolean;
  styles?: boolean;
}): string {
  const headLines = [
    `  <meta charset="utf-8">`,
    `  <meta name="viewport" content="width=device-width, initial-scale=1">`,
    `  <title>${escapeHtml(options.title)}</title>`,
  ];
  if (options.head) headLines.push(options.head);
  if (options.styles !== false) headLines.push(`  <style>${BASE_STYLES}</style>`);
  return `<!doctype html>
<html lang="en">
<head>
${headLines.join("\n")}
</head>
<body>
${options.body}
${options.script ? copyScript() : ""}
</body>
</html>
`;
}

/**
 * Minimal document returned for ?go-get=1 requests: only the go-import and
 * (when configured) go-source meta tags matter to the Go toolchain.
 */
export function renderGoGetDocument(entry: RegistryEntry): string {
  const modulePath = entry.prefix;
  return documentShell({
    title: `${modulePath} — Go module`,
    head: metaTags(entry),
    // Go only reads the meta tags; keep the go-get response minimal.
    styles: false,
    body: `<main>
  <h1>${escapeHtml(modulePath)}</h1>
  <p>Go vanity import metadata for <code>${escapeHtml(modulePath)}</code>.</p>
</main>`,
  });
}

export function renderIndexDocument(registry: Registry): string {
  const rootEntry = registry.entries.find(
    (entry) => entry.prefix === registry.baseDomain && entry.packages.length === 0,
  );

  const packageSections: string[] = [];
  for (const entry of registry.entries) {
    if (entry.packages.length === 0) continue;
    packageSections.push(`    <h3>${escapeHtml(entry.prefix)}</h3>
    <ul class="packages">
${entry.packages.map((pkg) => packageCard(entry.prefix, pkg)).join("\n")}
    </ul>`);
  }

  const packagesHtml =
    packageSections.length > 0
      ? packageSections.join("\n")
      : `    <p class="muted">No packages registered yet.</p>`;

  const packageEntries = registry.entries.flatMap((entry) =>
    entry.packages.map((pkg) => ({ entry, pkg })),
  );
  const firstCommand =
    packageEntries.length > 0
      ? goGetCommand(packageEntries[0]!.entry.prefix, packageEntries[0]!.pkg)
      : "go get go.lacus.solutions/<package>";

  const repos = registry.entries
    .map((entry) => {
      const relativePath = entry.prefix === registry.baseDomain ? "/" : `/${entry.prefix.slice(registry.baseDomain.length + 1)}`;
      const description = entry.description
        ? `<br><span class="muted">${escapeHtml(entry.description)}</span>`
        : "";
      return `      <li>
        <a href="${escapeHtml(relativePath)}"><code>${escapeHtml(entry.prefix)}</code></a> &rarr;
        <a href="${escapeHtml(entry.repo)}">${escapeHtml(entry.repo)}</a>
        <span class="muted">(${escapeHtml(entry.vcs)}, ${entry.packages.length} package${entry.packages.length === 1 ? "" : "s"})</span>${description}
      </li>`;
    })
    .join("\n");

  const body = `<main>
  <header>
    <h1>${escapeHtml(registry.baseDomain)}</h1>
    <p class="muted">Go vanity import paths for Lacus Solutions repositories. Add a repository by registering its prefix in <code>registry.yaml</code>.</p>
  </header>

  <section>
    <h2>Packages</h2>
${packagesHtml}
  </section>

  <section>
    <h2>Usage</h2>
    <div class="command">
      <code>${escapeHtml(firstCommand)}</code>
      <button class="copy" type="button" data-copy="${escapeHtml(firstCommand)}">Copy</button>
    </div>
    <p class="muted">The Go toolchain asks <code>https://${escapeHtml(registry.baseDomain)}/&lt;module&gt;?go-get=1</code> for the repository location, then fetches the module from its repository. Usable module versions come from <code>go list -m -versions ${escapeHtml(packageEntries.length > 0 ? packageModulePath(packageEntries[0]!.entry.prefix, packageEntries[0]!.pkg) : `${registry.baseDomain}/<package>`)}</code> and depend on the repository tags.</p>
  </section>

  <section>
    <h2>Repositories</h2>
    <ul class="repos">
${repos}
    </ul>
  </section>

  <footer>
    <p>Registry data: <a href="/registry.json"><code>/registry.json</code></a>. Versions shown without the leading <code>v</code>; Go commands, git tags and <code>go.mod</code> keep it.</p>
  </footer>
</main>`;

  return documentShell({
    title: `${registry.baseDomain} — Go vanity import paths`,
    head: rootEntry ? metaTags(rootEntry) : undefined,
    body,
    script: true,
  });
}

export function renderModuleDocument(
  entry: RegistryEntry,
  modulePath: string,
  remainder: string,
): string {
  const directory = remainder === "" ? "." : remainder;
  const description = entry.description
    ? `\n  <p>${escapeHtml(entry.description)}</p>`
    : "";
  const packagesBlock =
    entry.packages.length > 0
      ? `\n  <section>
    <h2>Packages in this repository</h2>
    <ul class="packages">
${entry.packages.map((pkg) => packageCard(entry.prefix, pkg)).join("\n")}
    </ul>
  </section>`
      : "";

  const body = `<main>
  <header>
    <h1>${escapeHtml(modulePath)}</h1>
    <p class="muted">Resolved by prefix <code>${escapeHtml(entry.prefix)}</code> &rarr; directory <code>${escapeHtml(directory)}</code> in the repository.</p>${description}
  </header>

  <section>
    <h2>Repository</h2>
    <p>
      <a href="${escapeHtml(entry.repo)}">${escapeHtml(entry.repo)}</a>
      <span class="muted">(${escapeHtml(entry.vcs)})</span>
    </p>
  </section>${packagesBlock}

  <footer>
    <p><a href="/">&larr; All packages</a></p>
  </footer>
</main>`;

  return documentShell({
    title: `${modulePath} — Go module`,
    head: metaTags(entry),
    body,
    script: entry.packages.length > 0,
  });
}

export function renderNotFoundDocument(pathname: string): string {
  const body = `<main>
  <header>
    <h1>Not found</h1>
    <p>No Go module is registered for <code>${escapeHtml(pathname)}</code>.</p>
  </header>
  <p>See the <a href="/">package index</a> for available modules and repositories.</p>
</main>`;
  return documentShell({
    title: "Not found — Go vanity import paths",
    body,
  });
}

export function renderRegistryJson(registry: Registry): string {
  const entries = registry.entries.map((entry) => {
    const out: Record<string, unknown> = {
      prefix: entry.prefix,
      vcs: entry.vcs,
      repo: entry.repo,
    };
    if (entry.description !== undefined) out.description = entry.description;
    if (entry.source !== undefined) out.source = { tree: entry.source.tree, blob: entry.source.blob };
    out.packages = entry.packages.map((pkg) => ({ name: pkg.name, version: pkg.version }));
    return out;
  });
  return `${JSON.stringify({ baseDomain: registry.baseDomain, entries }, null, 2)}\n`;
}
