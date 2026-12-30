import type { Registry } from "./registry.ts";
import { normalizePath, resolveRequestPath } from "./resolve.ts";
import {
  renderGoGetDocument,
  renderIndexDocument,
  renderModuleDocument,
  renderNotFoundDocument,
  renderRegistryJson,
} from "./render.ts";

const HTML_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "public, max-age=300",
} as const;

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=300",
} as const;

function htmlResponse(html: string, status: number, method: string, extraHeaders?: Record<string, string>): Response {
  return new Response(method === "HEAD" ? null : html, {
    status,
    headers: { ...HTML_HEADERS, ...extraHeaders },
  });
}

function decodePathname(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

export function handleRequest(request: Request, registry: Registry): Response {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return htmlResponse(
      renderNotFoundDocument(request.url),
      405,
      method,
      { Allow: "GET, HEAD" },
    );
  }

  const url = new URL(request.url);
  const decodedPath = decodePathname(url.pathname);
  if (decodedPath === null) {
    return htmlResponse(renderNotFoundDocument(url.pathname), 404, method);
  }
  const pathname = normalizePath(decodedPath);
  const wantsGoGet = url.searchParams.get("go-get") === "1";

  if (pathname === "/registry.json") {
    const body = renderRegistryJson(registry);
    return new Response(method === "HEAD" ? null : body, {
      status: 200,
      headers: JSON_HEADERS,
    });
  }

  if (pathname === "/") {
    if (wantsGoGet) {
      // Only a single-module repository registered at the bare domain answers
      // go-get for the domain root itself.
      const rootEntry = registry.entries.find(
        (entry) => entry.prefix === registry.baseDomain && entry.packages.length === 0,
      );
      if (rootEntry !== undefined) {
        return htmlResponse(renderGoGetDocument(rootEntry), 200, method);
      }
    }
    return htmlResponse(renderIndexDocument(registry), 200, method);
  }

  const resolution = resolveRequestPath(registry, pathname);
  if (resolution === null) {
    return htmlResponse(renderNotFoundDocument(pathname), 404, method);
  }

  const { entry, remainder, modulePath } = resolution;
  if (wantsGoGet) {
    return htmlResponse(renderGoGetDocument(entry), 200, method);
  }
  return htmlResponse(renderModuleDocument(entry, modulePath, remainder), 200, method);
}

export function createHandler(registry: Registry): (request: Request) => Response {
  return (request) => handleRequest(request, registry);
}
