import { describe, expect, test } from "bun:test";
import { validateRegistry } from "../src/registry.ts";
import {
  matchPrefix,
  normalizePath,
  resolveModulePath,
  resolveRequestPath,
} from "../src/resolve.ts";

const registry = validateRegistry([
  {
    prefix: "go.lacus.solutions",
    repo: "https://github.com/LacusSolutions/br-utils-go",
    packages: [
      { name: "cnpj-dv", version: "0.0.1" },
      { name: "cpf-dv", version: "0.0.1" },
    ],
  },
  {
    prefix: "go.lacus.solutions/example-tool",
    repo: "https://github.com/LacusSolutions/example-tool",
  },
  {
    prefix: "go.lacus.solutions/tree/nested",
    repo: "https://github.com/LacusSolutions/nested",
  },
]);

describe("normalizePath", () => {
  test("keeps root as /", () => {
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("")).toBe("/");
    expect(normalizePath("///")).toBe("/");
  });

  test("strips trailing slashes", () => {
    expect(normalizePath("/cnpj-dv/")).toBe("/cnpj-dv");
    expect(normalizePath("/example-tool/sub///")).toBe("/example-tool/sub");
  });

  test("adds a leading slash when missing", () => {
    expect(normalizePath("cnpj-dv")).toBe("/cnpj-dv");
  });
});

describe("matchPrefix", () => {
  test("matches a registered root prefix on a segment boundary", () => {
    const match = matchPrefix(registry, "go.lacus.solutions/cnpj-dv");
    expect(match?.entry.prefix).toBe("go.lacus.solutions");
    expect(match?.remainder).toBe("cnpj-dv");
  });

  test("longest prefix wins", () => {
    const match = matchPrefix(registry, "go.lacus.solutions/example-tool/sub");
    expect(match?.entry.prefix).toBe("go.lacus.solutions/example-tool");
    expect(match?.remainder).toBe("sub");

    const nested = matchPrefix(registry, "go.lacus.solutions/tree/nested/pkg");
    expect(nested?.entry.prefix).toBe("go.lacus.solutions/tree/nested");
    expect(nested?.remainder).toBe("pkg");
  });

  test("matches the prefix itself with an empty remainder", () => {
    const match = matchPrefix(registry, "go.lacus.solutions/example-tool");
    expect(match?.entry.prefix).toBe("go.lacus.solutions/example-tool");
    expect(match?.remainder).toBe("");
  });

  test("does not match on partial segments or lookalike hosts", () => {
    expect(matchPrefix(registry, "go.lacus.solutions-evil.test/cnpj-dv")).toBeNull();
    expect(matchPrefix(registry, "go.lacus.solutionsx/cnpj-dv")).toBeNull();
    expect(matchPrefix(registry, "go.lacus.solutions.evil.test/cnpj-dv")).toBeNull();
  });

  test("a prefix never matches half of a segment under another prefix", () => {
    // The root prefix matches the segment boundary after the host, but the
    // namespaced prefix must not match a longer sibling segment.
    const match = matchPrefix(registry, "go.lacus.solutions/example-toolbox");
    expect(match?.entry.prefix).toBe("go.lacus.solutions");
    expect(resolveModulePath(registry, "go.lacus.solutions/example-toolbox")).toBeNull();
  });

  test("ignores trailing slashes in the module path", () => {
    const match = matchPrefix(registry, "go.lacus.solutions/cnpj-dv/");
    expect(match?.entry.prefix).toBe("go.lacus.solutions");
    expect(match?.remainder).toBe("cnpj-dv");

    const tool = matchPrefix(registry, "go.lacus.solutions/example-tool/");
    expect(tool?.entry.prefix).toBe("go.lacus.solutions/example-tool");
    expect(tool?.remainder).toBe("");
  });

  test("returns null for unknown paths", () => {
    expect(matchPrefix(registry, "go.other.test/cnpj-dv")).toBeNull();
    expect(matchPrefix(registry, "lacus.solutions/cnpj-dv")).toBeNull();
  });
});

describe("resolveModulePath", () => {
  test("allows listed packages and their subpackages for entries with packages", () => {
    expect(resolveModulePath(registry, "go.lacus.solutions/cnpj-dv")?.pkg?.name).toBe("cnpj-dv");
    expect(resolveModulePath(registry, "go.lacus.solutions/cnpj-dv/internal")?.remainder).toBe(
      "cnpj-dv/internal",
    );
  });

  test("rejects unknown paths under a multi-module prefix", () => {
    expect(resolveModulePath(registry, "go.lacus.solutions/unknown")).toBeNull();
    expect(resolveModulePath(registry, "go.lacus.solutions/cnpj-dvx")).toBeNull();
  });

  test("entries without packages cover their whole subtree", () => {
    expect(resolveModulePath(registry, "go.lacus.solutions/example-tool")?.remainder).toBe("");
    expect(resolveModulePath(registry, "go.lacus.solutions/example-tool/sub")?.remainder).toBe("sub");
  });
});

describe("resolveRequestPath", () => {
  test("maps request paths relative to the base domain", () => {
    expect(resolveRequestPath(registry, "/cnpj-dv")?.entry.repo).toBe(
      "https://github.com/LacusSolutions/br-utils-go",
    );
    expect(resolveRequestPath(registry, "/example-tool/sub/")?.entry.prefix).toBe(
      "go.lacus.solutions/example-tool",
    );
  });

  test("returns null for unknown paths", () => {
    expect(resolveRequestPath(registry, "/unknown")).toBeNull();
    expect(resolveRequestPath(registry, "/example-toolbox")).toBeNull();
  });
});
