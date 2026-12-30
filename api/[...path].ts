import { createNodeHandler } from "../src/node-adapter.ts";

// Vercel rewrite: /(.*) -> /api/$1. Handles every path except "/".
export default createNodeHandler();
