import { registerHooks } from "node:module";

// Vite bundles component stylesheet and static image imports. Under Node they
// have nothing to execute, so stub CSS as empty modules and images as path URLs.
registerHooks({
  load(url, context, nextLoad) {
    const { pathname } = new URL(url);
    if (pathname.endsWith(".css")) {
      return { format: "module", source: "", shortCircuit: true };
    }
    if (pathname.endsWith(".png") || pathname.endsWith(".webp")) {
      return {
        format: "module",
        source: `export default ${JSON.stringify(pathname)};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
