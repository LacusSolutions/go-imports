import { describe, expect, test } from "bun:test";
import { createHandler, handleRequest } from "../src/handler.ts";
import { loadRegistryFile, validateRegistry, type Registry } from "../src/registry.ts";

const registry: Registry = loadRegistryFile(new URL("../registry.yaml", import.meta.url));
const handler = createHandler(registry);

function get(path: string, init?: RequestInit): Response {
  return handler(new Request(`https://go.lacus.solutions${path}`, init));
}

async function text(response: Response): Promise<string> {
  return await response.text();
}

const BR_UTILS_IMPORT_TAG =
  '<meta name="go-import" content="go.lacus.solutions git https://github.com/LacusSolutions/br-utils-go">';
const EXAMPLE_TOOL_IMPORT_TAG =
  '<meta name="go-import" content="go.lacus.solutions/example-tool git https://github.com/LacusSolutions/example-tool">';

describe("go-get metadata", () => {
  test("GET /cnpj-dv?go-get=1 returns the br-utils-go go-import tag", async () => {
    const response = get("/cnpj-dv?go-get=1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await text(response);
    expect(html).toContain(BR_UTILS_IMPORT_TAG);
    expect(html).toContain(
      '<meta name="go-source" content="go.lacus.solutions https://github.com/LacusSolutions/br-utils-go https://github.com/LacusSolutions/br-utils-go/tree/HEAD/{dir} https://github.com/LacusSolutions/br-utils-go/blob/HEAD/{dir}/{file}#L{line}">',
    );
  });

  test("GET /example-tool?go-get=1 returns the example-tool tag", async () => {
    const response = get("/example-tool?go-get=1");
    expect(response.status).toBe(200);
    const html = await text(response);
    expect(html).toContain(EXAMPLE_TOOL_IMPORT_TAG);
    expect(html).toContain(
      '<meta name="go-source" content="go.lacus.solutions/example-tool https://github.com/LacusSolutions/example-tool https://github.com/LacusSolutions/example-tool/tree/HEAD/{dir} https://github.com/LacusSolutions/example-tool/blob/HEAD/{dir}/{file}#L{line}">',
    );
    expect(html).not.toContain(BR_UTILS_IMPORT_TAG);
  });

  test("GET /example-tool/sub?go-get=1 uses the same prefix", async () => {
    const response = get("/example-tool/sub?go-get=1");
    expect(response.status).toBe(200);
    const html = await text(response);
    expect(html).toContain(EXAMPLE_TOOL_IMPORT_TAG);
    expect(html).not.toContain(
      '<meta name="go-import" content="go.lacus.solutions git',
    );
  });

  test("a matched go-get response puts the meta tags in <head>", async () => {
    const html = await text(get("/cnpj-dv?go-get=1"));
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    expect(head).toContain(BR_UTILS_IMPORT_TAG);
  });

  test("trailing slashes are normalized without redirecting away from go-get", async () => {
    const slash = get("/example-tool/sub/?go-get=1");
    expect(slash.status).toBe(200);
    expect(slash.headers.get("location")).toBeNull();
    expect(await text(slash)).toContain(EXAMPLE_TOOL_IMPORT_TAG);

    const pkgSlash = get("/cnpj-dv/?go-get=1");
    expect(pkgSlash.status).toBe(200);
    expect(pkgSlash.headers.get("location")).toBeNull();
    expect(await text(pkgSlash)).toContain(BR_UTILS_IMPORT_TAG);
  });

  test("no go-get value other than 1 changes the response", async () => {
    const response = get("/example-tool?go-get=0");
    expect(response.status).toBe(200);
    const html = await text(response);
    expect(html).toContain(EXAMPLE_TOOL_IMPORT_TAG);
    expect(html).toContain('href="https://github.com/LacusSolutions/example-tool"');
  });

  test("GET /unknown?go-get=1 returns 404", async () => {
    const response = get("/unknown?go-get=1");
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await text(response);
    expect(html).not.toContain('name="go-import"');
    expect(html).toContain("Not found");
    expect(html).toContain("/unknown");
  });

  test("lookalike paths return 404", async () => {
    expect(get("/example-toolbox?go-get=1").status).toBe(404);
    expect(get("/example-toolx?go-get=1").status).toBe(404);
  });

  test("subpackages of a registered package resolve to the same prefix", async () => {
    const response = get("/cnpj-dv/internal?go-get=1");
    expect(response.status).toBe(200);
    expect(await text(response)).toContain(BR_UTILS_IMPORT_TAG);
  });
});

describe("HTML index", () => {
  test("GET / shows packages with human versions and a valid go get command", async () => {
    const response = get("/");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await text(response);

    expect(html).toContain("go.lacus.solutions/cnpj-dv");
    expect(html).toContain('href="https://pkg.go.dev/go.lacus.solutions/cnpj-dv"');
    expect(html).toContain('href="https://pkg.go.dev/go.lacus.solutions/br-utils-commons"');
    expect(html).toContain('go get go.lacus.solutions/cnpj-dv@v0.0.1');
    expect(html).toContain('data-copy="go get go.lacus.solutions/cnpj-dv@v0.0.1"');
    expect(html).toContain(">0.0.1<");

    // Every version in the index is 0.0.1; the "v" may only appear where Go
    // requires it (after "@" in go get commands).
    const packageNames = registry.entries[0]!.packages.map((pkg) => pkg.name);
    for (const name of packageNames) {
      expect(html).toContain(`go get go.lacus.solutions/${name}@v0.0.1`);
    }
    for (const match of html.matchAll(/v0\.0\.1/g)) {
      expect(html[match.index - 1]).toBe("@");
    }
  });

  test("GET / lists repositories and the example-tool prefix", async () => {
    const html = await text(get("/"));
    expect(html).toContain("https://github.com/LacusSolutions/br-utils-go");
    expect(html).toContain("https://github.com/LacusSolutions/example-tool");
    expect(html).toContain("go.lacus.solutions/example-tool");
  });

  test("GET /?go-get=1 serves the index when the root prefix is multi-module", async () => {
    const response = get("/?go-get=1");
    expect(response.status).toBe(200);
    const html = await text(response);
    expect(html).toContain("go get go.lacus.solutions/cnpj-dv@v0.0.1");
  });

  test("browser requests for a matched path render repo details plus meta tags", async () => {
    const html = await text(get("/example-tool"));
    expect(html).toContain(EXAMPLE_TOOL_IMPORT_TAG);
    expect(html).toContain("go.lacus.solutions/example-tool");
    expect(html).toContain('href="https://github.com/LacusSolutions/example-tool"');
  });
});

describe("registry.json", () => {
  test("GET /registry.json returns the parsed registry with v-less versions", async () => {
    const response = get("/registry.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    const data = JSON.parse(await text(response));
    expect(data.baseDomain).toBe("go.lacus.solutions");
    expect(data.entries).toHaveLength(2);
    expect(data.entries[0].prefix).toBe("go.lacus.solutions");
    expect(data.entries[0].packages).toHaveLength(12);
    expect(data.entries[0].packages[0]).toEqual({ name: "br-utils-commons", version: "0.0.1" });
    expect(data.entries[1].prefix).toBe("go.lacus.solutions/example-tool");
  });

  test("trailing slash on /registry.json/ is normalized", () => {
    expect(get("/registry.json/").status).toBe(200);
  });
});

describe("escaping and methods", () => {
  const hostile = validateRegistry([
    {
      prefix: "go.lacus.solutions/evil",
      repo: "https://github.com/LacusSolutions/tool?a=1&b=2",
      description: `<script>alert("x")</script> & 'quoted'`,
      source: {
        tree: "https://github.com/LacusSolutions/tool/tree/HEAD/{dir}?x=1&y=2",
        blob: "https://github.com/LacusSolutions/tool/blob/HEAD/{dir}/{file}#L{line}",
      },
      packages: [{ name: "pkg", version: "1.0.0" }],
    },
  ]);

  test("special characters in registry values are HTML-escaped", async () => {
    const response = await handleRequest(
      new Request("https://go.lacus.solutions/evil/pkg?go-get=1"),
      hostile,
    );
    const html = await response.text();
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(
      'content="go.lacus.solutions/evil git https://github.com/LacusSolutions/tool?a=1&amp;b=2"',
    );
    expect(html).toContain(
      'content="go.lacus.solutions/evil https://github.com/LacusSolutions/tool?a=1&amp;b=2 https://github.com/LacusSolutions/tool/tree/HEAD/{dir}?x=1&amp;y=2 https://github.com/LacusSolutions/tool/blob/HEAD/{dir}/{file}#L{line}"',
    );
  });

  test("escaping also applies to the index and module pages", async () => {
    const index = await text(
      await handleRequest(new Request("https://go.lacus.solutions/"), hostile),
    );
    expect(index).not.toContain("<script>alert");
    expect(index).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");

    expect(index).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;");
    expect(index).toContain('href="https://github.com/LacusSolutions/tool?a=1&amp;b=2"');

    const page = await text(
      await handleRequest(new Request("https://go.lacus.solutions/evil/pkg"), hostile),
    );
    expect(page).not.toContain("<script>alert");
    expect(page).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;");
    expect(page).toContain("go get go.lacus.solutions/evil/pkg@v1.0.0");
  });

  test("404 page escapes the requested path", async () => {
    const response = get("/%3Cscript%3Ealert(1)%3C%2Fscript%3E");
    expect(response.status).toBe(404);
    const html = await text(response);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  test("HEAD returns headers without a body", async () => {
    const response = get("/cnpj-dv?go-get=1", { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toBe("");
  });

  test("non-GET methods return 405", async () => {
    const response = get("/cnpj-dv", { method: "POST" });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
  });
});
