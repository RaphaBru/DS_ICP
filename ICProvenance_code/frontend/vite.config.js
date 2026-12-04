import { defineConfig } from "vite";
import { icpBindgen } from "@icp-sdk/bindgen/plugins/vite";
import { execSync } from "child_process";

// Canisters the frontend talks to. Each gets generated bindings in src/bindings
// and, in dev mode, a PUBLIC_CANISTER_ID entry in the ic_env cookie.
const CANISTERS = ["backend", "auction"];

export default defineConfig(({ command }) => {
  const plugins = CANISTERS.map((name) =>
    icpBindgen({
      didFile: `../${name}/${name}.did`,
      outDir: "./src/bindings",
    })
  );

  const build = {
    // Modern browsers only: class fields and other ES2022 syntax ship as-is
    // instead of being rewritten into larger helper code.
    target: "es2022",
    rollupOptions: {
      output: {
        // Libraries in their own file: they change far less often than the app,
        // so after an app update browsers keep the (much larger) cached vendor file.
        manualChunks(id) {
          if (id.includes("node_modules") && !id.endsWith(".css")) return "vendor";
        },
      },
    },
  };

  // If we're only building this is enough: in production the asset canister
  // sets the ic_env cookie itself.
  if (command !== "serve") {
    return { plugins, build };
  }

  // If we're running the local npm dev server, we're going to look up the
  // local network's root key and the relevant canister ids.
  const environment = process.env.ICP_ENVIRONMENT || "local";

  const networkStatus = JSON.parse(
    execSync(`icp network status -e ${environment} --json`, {
      encoding: "utf-8",
    })
  );
  const rootKey = networkStatus.root_key;
  const proxyTarget = networkStatus.api_url;

  // The canisters must be deployed before starting the dev server
  const ids = CANISTERS.map((name) => {
    try {
      const id = execSync(`icp canister status ${name} -e ${environment} -i`, {
        encoding: "utf-8",
      }).trim();
      return `PUBLIC_CANISTER_ID:${name}=${id}`;
    } catch {
      console.error(`
     Canister "${name}" not found in environment "${environment}"

     Before running the dev server, deploy the canisters:

       icp deploy -e ${environment}
    `);
      process.exit(1);
    }
  });

  const server = {
    headers: {
      "Set-Cookie": `ic_env=${encodeURIComponent(
        `${ids.join("&")}&ic_root_key=${rootKey}`
      )}; SameSite=Lax;`,
    },
    proxy: {
      "/api": {
        target: proxyTarget,
        changeOrigin: true,
      },
    },
  };

  return {
    plugins,
    server,
  };
});
