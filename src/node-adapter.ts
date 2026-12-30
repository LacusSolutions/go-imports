import { existsSync } from "node:fs";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHandler } from "./handler.ts";
import { loadRegistryFile, type Registry } from "./registry.ts";

export type NodeRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
};

function registryPath(): string | URL {
  if (process.env.REGISTRY_PATH) return process.env.REGISTRY_PATH;
  const fromCwd = join(process.cwd(), "registry.yaml");
  if (existsSync(fromCwd)) return fromCwd;
  return new URL("../registry.yaml", import.meta.url);
}

let cachedHandler: ((request: Request) => Response) | null = null;

function getHandler(): (request: Request) => Response {
  if (cachedHandler === null) {
    let registry: Registry;
    try {
      registry = loadRegistryFile(registryPath());
    } catch (error) {
      // In a serverless environment a bad registry should fail loudly at
      // request time rather than crash the module import.
      console.error("Failed to load registry:", error);
      throw error;
    }
    cachedHandler = createHandler(registry);
  }
  return cachedHandler;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function queryValue(value: string | string[] | null | undefined): string | undefined {
  if (Array.isArray(value)) return value.join("/");
  return value ?? undefined;
}

/**
 * Reconstruct the public request path.
 *
 * Vercel rewrites every non-root path to /api?__path=<path>, so the original
 * path arrives in the __path query parameter (req.query or the raw URL).
 * Other callers and direct /api/<path> requests fall back to the raw URL.
 */
function requestPath(req: NodeRequest, rawUrl: URL): string {
  const forwarded =
    queryValue(req.query?.__path) ?? queryValue(rawUrl.searchParams.get("__path"));
  if (forwarded !== undefined && forwarded.length > 0) return `/${forwarded}`;

  const pathParam = req.query?.path;
  if (Array.isArray(pathParam)) return `/${pathParam.join("/")}`;
  if (typeof pathParam === "string" && pathParam.length > 0) return `/${pathParam}`;

  let pathname = rawUrl.pathname;
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    pathname = pathname.slice(4) || "/";
  }
  return pathname;
}

/**
 * Build a Node.js (req, res) handler around the shared Fetch-style handler.
 * `pathOverride` pins the request path (used by the root function).
 */
export function createNodeHandler(
  pathOverride?: string,
): (req: NodeRequest, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    const rawUrl = new URL(req.url ?? "/", "https://placeholder.invalid");
    const host =
      firstHeader(req.headers["x-forwarded-host"]) ??
      firstHeader(req.headers.host) ??
      "go.lacus.solutions";
    const proto = firstHeader(req.headers["x-forwarded-proto"]) ?? "https";

    const url = new URL(`${proto}://${host}/`);
    url.pathname = pathOverride ?? requestPath(req, rawUrl);
    url.search = rawUrl.search;

    const response = getHandler()(new Request(url, { method: req.method ?? "GET" }));

    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const body = Buffer.from(await response.arrayBuffer());
    res.end(body);
  };
}
