import { createNodeHandler } from "../src/node-adapter.ts";

// Vercel rewrite destination for every path: "/" -> /api and /<path> ->
// /api?__path=<path>. The adapter reads __path to rebuild the public path.
export default createNodeHandler();
