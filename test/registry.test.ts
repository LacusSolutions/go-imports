import { describe, expect, test } from "bun:test";
import {
  loadRegistryFile,
  parseRegistryYaml,
  RegistryValidationError,
  validateRegistry,
} from "../src/registry.ts";

const shippedRegistryPath = new URL("../registry.yaml", import.meta.url);

function baseEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    prefix: "go.lacus.solutions",
    repo: "https://github.com/LacusSolutions/br-utils-go",
    ...overrides,
  };
}

function issuesOf(raw: unknown): string[] {
  try {
    validateRegistry(raw);
  } catch (error) {
    if (error instanceof RegistryValidationError) return error.issues;
    throw error;
  }
  throw new Error("expected validation to fail");
}

describe("shipped registry.yaml", () => {
  const registry = loadRegistryFile(shippedRegistryPath);

  test("loads with the base domain and both seeded repositories", () => {
    expect(registry.baseDomain).toBe("go.lacus.solutions");
    expect(registry.entries.map((entry) => entry.prefix)).toEqual([
      "go.lacus.solutions",
      "go.lacus.solutions/example-tool",
    ]);
    expect(registry.entries[0]!.repo).toBe("https://github.com/LacusSolutions/br-utils-go");
    expect(registry.entries[1]!.repo).toBe("https://github.com/LacusSolutions/example-tool");
  });

  test("lists the 12 br-utils-go packages at version 0.0.1 without a leading v", () => {
    const packages = registry.entries[0]!.packages;
    expect(packages.map((pkg) => pkg.name)).toEqual([
      "br-utils-commons",
      "br-utils",
      "cpf-dv",
      "cpf-fmt",
      "cpf-gen",
      "cpf-val",
      "cpf-utils",
      "cnpj-dv",
      "cnpj-fmt",
      "cnpj-gen",
      "cnpj-val",
      "cnpj-utils",
    ]);
    for (const pkg of packages) {
      expect(pkg.version).toBe("0.0.1");
      expect(pkg.version.startsWith("v")).toBe(false);
    }
  });

  test("configures go-source templates for both repositories", () => {
    for (const entry of registry.entries) {
      expect(entry.source?.tree).toContain("/tree/HEAD/{dir}");
      expect(entry.source?.blob).toContain("/blob/HEAD/{dir}/{file}#L{line}");
    }
  });
});

describe("validateRegistry", () => {
  test("applies defaults for optional fields", () => {
    const registry = validateRegistry([baseEntry()]);
    expect(registry.entries[0]).toEqual({
      prefix: "go.lacus.solutions",
      vcs: "git",
      repo: "https://github.com/LacusSolutions/br-utils-go",
      packages: [],
    });
  });

  test("accepts prerelease and build metadata versions without a leading v", () => {
    const registry = validateRegistry([
      baseEntry({
        packages: [
          { name: "a", version: "1.2.3" },
          { name: "b", version: "2.0.0-rc.1" },
          { name: "c", version: "1.0.0+build.5" },
        ],
      }),
    ]);
    expect(registry.entries[0]!.packages.map((pkg) => pkg.version)).toEqual([
      "1.2.3",
      "2.0.0-rc.1",
      "1.0.0+build.5",
    ]);
  });

  test("rejects a version value that starts with v", () => {
    const issues = issuesOf([
      baseEntry({ packages: [{ name: "cnpj-dv", version: "v0.0.1" }] }),
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('must not start with "v"');
  });

  test("rejects non-semver and non-string versions", () => {
    const issues = issuesOf([
      baseEntry({
        packages: [
          { name: "a", version: "latest" },
          { name: "b", version: 1.5 },
          { name: "c" },
        ],
      }),
    ]);
    expect(issues).toHaveLength(3);
    expect(issues[1]).toContain('must be a string without a leading "v"');
  });

  test("rejects duplicate prefixes", () => {
    const issues = issuesOf([
      baseEntry(),
      baseEntry({ repo: "https://github.com/LacusSolutions/other" }),
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('duplicate prefix "go.lacus.solutions"');
  });

  test("rejects non-HTTPS repo URLs", () => {
    for (const repo of [
      "http://github.com/LacusSolutions/br-utils-go",
      "git://github.com/LacusSolutions/br-utils-go.git",
      "ssh://git@github.com/LacusSolutions/br-utils-go.git",
      "github.com/LacusSolutions/br-utils-go",
    ]) {
      const issues = issuesOf([baseEntry({ repo })]);
      expect(issues).toHaveLength(1);
      expect(issues[0]).toContain("must be an HTTPS URL");
    }
  });

  test("rejects repo URLs with embedded credentials", () => {
    const issues = issuesOf([baseEntry({ repo: "https://user:pass@github.com/org/repo" })]);
    expect(issues[0]).toContain("must not contain credentials");
  });

  test("rejects missing required fields", () => {
    const issues = issuesOf([{ description: "nothing here" }]);
    expect(issues.some((issue) => issue.includes('"prefix" is required'))).toBe(true);
    expect(issues.some((issue) => issue.includes('"repo" is required'))).toBe(true);
  });

  test("rejects invalid prefixes", () => {
    for (const prefix of [
      "go.lacus.solutions/",
      "https://go.lacus.solutions",
      "Go.Lacus.Solutions",
      "go.lacus.solutions//x",
    ]) {
      const issues = issuesOf([baseEntry({ prefix })]);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues[0]).toContain("prefix");
    }
  });

  test("rejects prefixes from different domains", () => {
    const issues = issuesOf([
      baseEntry(),
      baseEntry({ prefix: "go.example.com/tool", repo: "https://github.com/LacusSolutions/tool" }),
    ]);
    expect(issues[0]).toContain('must be under "go.lacus.solutions"');
  });

  test("rejects invalid vcs, unknown fields and bad source templates", () => {
    const issues = issuesOf([
      baseEntry({
        vcs: "cvs",
        typo: true,
        source: { tree: "http://github.com/x/tree/{dir}", blob: "https://github.com/x/blob/{file}" },
      }),
    ]);
    expect(issues.some((issue) => issue.includes('"vcs" must be one of'))).toBe(true);
    expect(issues.some((issue) => issue.includes('unknown field "typo"'))).toBe(true);
    expect(issues.some((issue) => issue.includes("source.tree must be an HTTPS URL template"))).toBe(
      true,
    );
  });

  test("rejects duplicate package names and unknown package fields", () => {
    const issues = issuesOf([
      baseEntry({
        packages: [
          { name: "cnpj-dv", version: "0.0.1" },
          { name: "cnpj-dv", version: "0.0.2", extra: true },
        ],
      }),
    ]);
    expect(issues.some((issue) => issue.includes('duplicate package name "cnpj-dv"'))).toBe(true);
    expect(issues.some((issue) => issue.includes('unknown package field "extra"'))).toBe(true);
  });

  test("rejects an empty or non-list registry", () => {
    expect(issuesOf([])[0]).toContain("at least one entry");
    expect(issuesOf({ entries: [baseEntry()] })[0]).toContain("must be a list");
  });

  test("parseRegistryYaml wraps invalid YAML in RegistryValidationError", () => {
    expect(() => parseRegistryYaml("foo: [unclosed")).toThrow(RegistryValidationError);
  });
});
