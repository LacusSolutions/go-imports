import { createNodeHandler } from "../src/node-adapter.ts";

// Vercel rewrite: / -> /api. Always serves the root index page.
export default createNodeHandler("/");
