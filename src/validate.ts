import { loadRegistryFile, RegistryValidationError } from "./registry.ts";

const registryPath = process.env.REGISTRY_PATH ?? new URL("../registry.yaml", import.meta.url);

try {
  const registry = loadRegistryFile(registryPath);
  const packageCount = registry.entries.reduce((total, entry) => total + entry.packages.length, 0);
  console.log(
    `registry OK: ${registry.entries.length} prefix(es), ${packageCount} package(s) under ${registry.baseDomain}`,
  );
} catch (error) {
  if (error instanceof RegistryValidationError) {
    console.error(error.message);
  } else {
    console.error(error);
  }
  process.exit(1);
}
