import type { Registry, RegistryEntry } from "./registry.ts";

export interface PrefixMatch {
  entry: RegistryEntry;
  /** Path below the entry prefix, without a leading slash ("" for the prefix itself). */
  remainder: string;
}

export interface ModuleResolution extends PrefixMatch {
  /** Full module path, e.g. "go.lacus.solutions/cnpj-dv". */
  modulePath: string;
  /** Package entry from the registry when the match is gated by a packages list. */
  pkg?: { name: string; version: string };
}

/**
 * Normalize an HTTP request path: ensure a leading slash and drop trailing
 * slashes (except for the root path). Returns "/" for the root.
 */
export function normalizePath(pathname: string): string {
  let path = pathname || "/";
  if (!path.startsWith("/")) path = `/${path}`;
  path = path.replace(/\/+$/, "");
  return path === "" ? "/" : path;
}

function trimTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, "");
}

/**
 * Longest registered prefix that matches the module path on a path-segment
 * boundary. "go.lacus.solutions" matches "go.lacus.solutions/cnpj-dv" but not
 * "go.lacus.solutions-evil.test" or "go.lacus.solutionsx".
 */
export function matchPrefix(registry: Registry, modulePath: string): PrefixMatch | null {
  const path = trimTrailingSlashes(modulePath);
  let best: RegistryEntry | null = null;
  for (const entry of registry.entries) {
    if (path === entry.prefix || path.startsWith(`${entry.prefix}/`)) {
      if (best === null || entry.prefix.length > best.prefix.length) {
        best = entry;
      }
    }
  }
  if (best === null) return null;
  const remainder = path === best.prefix ? "" : path.slice(best.prefix.length + 1);
  return { entry: best, remainder };
}

/**
 * Whether a remainder is covered by an entry.
 *
 * Entries without a `packages` list cover their whole subtree. Entries with a
 * `packages` list only cover the listed packages and their subpackages, so
 * unknown paths under a multi-module prefix (e.g. /unknown) return 404.
 */
export function isRemainderAllowed(entry: RegistryEntry, remainder: string): boolean {
  if (entry.packages.length === 0) return true;
  return entry.packages.some(
    (pkg) => remainder === pkg.name || remainder.startsWith(`${pkg.name}/`),
  );
}

/**
 * Resolve a full module path (domain + path) against the registry.
 */
export function resolveModulePath(registry: Registry, modulePath: string): ModuleResolution | null {
  const match = matchPrefix(registry, modulePath);
  if (match === null) return null;
  const { entry, remainder } = match;
  if (entry.packages.length === 0) {
    return { entry, remainder, modulePath: trimTrailingSlashes(modulePath) };
  }
  const pkg = entry.packages.find(
    (candidate) => remainder === candidate.name || remainder.startsWith(`${candidate.name}/`),
  );
  if (pkg === undefined) return null;
  return { entry, remainder, modulePath: trimTrailingSlashes(modulePath), pkg };
}

/**
 * Resolve a request pathname (e.g. "/cnpj-dv/") to a registry entry. The
 * request path is relative to the server's base domain.
 */
export function resolveRequestPath(registry: Registry, pathname: string): ModuleResolution | null {
  const normalized = normalizePath(pathname);
  const modulePath = normalized === "/" ? registry.baseDomain : `${registry.baseDomain}${normalized}`;
  return resolveModulePath(registry, modulePath);
}
