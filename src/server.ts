import { loadRegistryFile } from "./registry.ts";
import { createHandler } from "./handler.ts";

const registryPath = process.env.REGISTRY_PATH ?? new URL("../registry.yaml", import.meta.url);
const registry = loadRegistryFile(registryPath);
const handler = createHandler(registry);

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";

const server = Bun.serve({ port, hostname, fetch: handler });

console.log(`lacus-go-imports serving ${registry.baseDomain} on http://localhost:${server.port}`);
console.log(`  ${registry.entries.length} registered prefix(es) from ${String(registryPath)}`);
console.log(`  try: curl -s 'http://localhost:${server.port}/cnpj-dv?go-get=1'`);
