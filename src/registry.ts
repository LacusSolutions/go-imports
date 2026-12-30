import { readFileSync } from "node:fs";
import { parse } from "yaml";

export interface SourceTemplates {
  tree: string;
  blob: string;
}

export interface RegistryPackage {
  name: string;
  version: string;
}

export interface RegistryEntry {
  prefix: string;
  vcs: string;
  repo: string;
  description?: string;
  source?: SourceTemplates;
  packages: RegistryPackage[];
}

export interface Registry {
  /** Host the server answers for, derived from the registered prefixes. */
  baseDomain: string;
  entries: RegistryEntry[];
}

export class RegistryValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid registry:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "RegistryValidationError";
  }
}

const ALLOWED_VCS = new Set(["git", "hg", "svn", "bzr", "fossil"]);

// Lowercase host labels followed by optional lowercase path segments.
const PREFIX_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?:\/[a-z0-9](?:[a-z0-9._~-]*[a-z0-9])?)*$/;

// Go module path segment (package names may contain upper case).
const SEGMENT_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._~-]*[A-Za-z0-9])?$/;

// Semver without the leading "v" (e.g. 0.0.1, 1.2.3, 2.0.0-rc.1).
const VERSION_RE =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const ENTRY_KEYS = new Set(["prefix", "vcs", "repo", "description", "source", "packages"]);
const PACKAGE_KEYS = new Set(["name", "version"]);
const SOURCE_KEYS = new Set(["tree", "blob"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isHttpsUrl(value: string): boolean {
  if (/\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

function validatePrefix(value: unknown, where: string, issues: string[]): string | null {
  if (!isNonEmptyString(value)) {
    issues.push(`${where}: "prefix" is required and must be a non-empty string`);
    return null;
  }
  if (value.endsWith("/")) {
    issues.push(`${where}: prefix "${value}" must not end with "/"`);
    return null;
  }
  if (value.includes("://")) {
    issues.push(`${where}: prefix "${value}" must not include a scheme`);
    return null;
  }
  if (!PREFIX_RE.test(value)) {
    issues.push(`${where}: prefix "${value}" must be a lowercase module path like "go.lacus.solutions" or "go.lacus.solutions/tool"`);
    return null;
  }
  return value;
}

function validateRepo(value: unknown, where: string, issues: string[]): string | null {
  if (!isNonEmptyString(value)) {
    issues.push(`${where}: "repo" is required and must be a non-empty string`);
    return null;
  }
  if (!isHttpsUrl(value)) {
    issues.push(`${where}: repo "${value}" must be an HTTPS URL`);
    return null;
  }
  const url = new URL(value);
  if (url.username || url.password) {
    issues.push(`${where}: repo "${value}" must not contain credentials`);
    return null;
  }
  return value.replace(/\/+$/, "");
}

function validateSource(value: unknown, where: string, issues: string[]): SourceTemplates | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    issues.push(`${where}: "source" must be an object with "tree" and "blob" templates`);
    return undefined;
  }
  let ok = true;
  for (const key of Object.keys(value)) {
    if (!SOURCE_KEYS.has(key)) {
      issues.push(`${where}: unknown source field "${key}"`);
      ok = false;
    }
  }
  const tree = value.tree;
  const blob = value.blob;
  if (!isNonEmptyString(tree) || !tree.startsWith("https://") || /\s/.test(tree)) {
    issues.push(`${where}: source.tree must be an HTTPS URL template`);
    ok = false;
  }
  if (!isNonEmptyString(blob) || !blob.startsWith("https://") || /\s/.test(blob)) {
    issues.push(`${where}: source.blob must be an HTTPS URL template`);
    ok = false;
  }
  return ok ? { tree: tree as string, blob: blob as string } : undefined;
}

function validatePackages(value: unknown, where: string, issues: string[]): RegistryPackage[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push(`${where}: "packages" must be a list`);
    return [];
  }
  const packages: RegistryPackage[] = [];
  const seen = new Set<string>();
  value.forEach((item, index) => {
    const itemWhere = `${where}.packages[${index}]`;
    if (!isRecord(item)) {
      issues.push(`${itemWhere}: package must be an object with "name" and "version"`);
      return;
    }
    for (const key of Object.keys(item)) {
      if (!PACKAGE_KEYS.has(key)) {
        issues.push(`${itemWhere}: unknown package field "${key}"`);
      }
    }
    const name = item.name;
    let nameOk = false;
    if (!isNonEmptyString(name)) {
      issues.push(`${itemWhere}: "name" is required and must be a non-empty string`);
    } else if (
      name.startsWith("/") ||
      name.endsWith("/") ||
      name.split("/").some((segment) => !SEGMENT_RE.test(segment))
    ) {
      issues.push(`${itemWhere}: package name "${name}" must be a relative module path like "cnpj-dv" or "group/pkg"`);
    } else if (seen.has(name)) {
      issues.push(`${itemWhere}: duplicate package name "${name}"`);
    } else {
      seen.add(name);
      nameOk = true;
    }

    const version = item.version;
    let versionOk = false;
    if (typeof version !== "string") {
      issues.push(`${itemWhere}: "version" is required and must be a string without a leading "v"`);
    } else if (version.startsWith("v") || version.startsWith("V")) {
      issues.push(`${itemWhere}: version "${version}" must not start with "v" (store "0.0.1", not "v0.0.1")`);
    } else if (!VERSION_RE.test(version)) {
      issues.push(`${itemWhere}: version "${version}" must be a semantic version without a leading "v" (e.g. "0.0.1")`);
    } else {
      versionOk = true;
    }

    if (nameOk && versionOk) {
      packages.push({ name: name as string, version: version as string });
    }
  });
  return packages;
}

/**
 * Validate a parsed registry document and return the normalized registry.
 * Throws RegistryValidationError listing every issue found.
 */
export function validateRegistry(raw: unknown): Registry {
  const issues: string[] = [];

  if (!Array.isArray(raw)) {
    issues.push("registry root must be a list of entries");
    throw new RegistryValidationError(issues);
  }
  if (raw.length === 0) {
    issues.push("registry must contain at least one entry");
    throw new RegistryValidationError(issues);
  }

  const entries: RegistryEntry[] = [];
  const seenPrefixes = new Map<string, number>();
  let baseDomain: string | null = null;

  raw.forEach((item, index) => {
    const where = `entry[${index}]`;
    if (!isRecord(item)) {
      issues.push(`${where}: entry must be an object`);
      return;
    }
    for (const key of Object.keys(item)) {
      if (!ENTRY_KEYS.has(key)) {
        issues.push(`${where}: unknown field "${key}"`);
      }
    }

    const prefix = validatePrefix(item.prefix, where, issues);
    const repo = validateRepo(item.repo, where, issues);

    let vcs = "git";
    if (item.vcs !== undefined) {
      if (!isNonEmptyString(item.vcs) || !ALLOWED_VCS.has(item.vcs)) {
        issues.push(`${where}: "vcs" must be one of ${[...ALLOWED_VCS].join(", ")}`);
      } else {
        vcs = item.vcs;
      }
    }

    let description: string | undefined;
    if (item.description !== undefined) {
      if (typeof item.description !== "string") {
        issues.push(`${where}: "description" must be a string`);
      } else {
        description = item.description;
      }
    }

    const source = validateSource(item.source, where, issues);
    const packages = validatePackages(item.packages, where, issues);

    if (prefix !== null) {
      const host = prefix.split("/")[0]!;
      if (baseDomain === null) {
        baseDomain = host;
      } else if (host !== baseDomain) {
        issues.push(`${where}: prefix "${prefix}" must be under "${baseDomain}" (all entries share one domain)`);
      }
      const previous = seenPrefixes.get(prefix);
      if (previous !== undefined) {
        issues.push(`${where}: duplicate prefix "${prefix}" (already used by entry[${previous}])`);
      } else {
        seenPrefixes.set(prefix, index);
      }
    }

    if (prefix !== null && repo !== null) {
      const entry: RegistryEntry = { prefix, vcs, repo, packages };
      if (description !== undefined) entry.description = description;
      if (source !== undefined) entry.source = source;
      entries.push(entry);
    }
  });

  if (issues.length > 0 || baseDomain === null) {
    if (issues.length === 0) issues.push("registry must contain at least one valid entry");
    throw new RegistryValidationError(issues);
  }

  return { baseDomain, entries };
}

export function parseRegistryYaml(text: string): Registry {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new RegistryValidationError([`registry is not valid YAML: ${message}`]);
  }
  return validateRegistry(doc);
}

export function loadRegistryFile(path: string | URL): Registry {
  return parseRegistryYaml(readFileSync(path, "utf8"));
}
