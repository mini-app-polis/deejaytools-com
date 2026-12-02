import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const rootDir = dirname(fileURLToPath(import.meta.url));

// Read the repo-root package.json so we can stamp the bundle with the
// version semantic-release bumps on each release. Surfaces in the browser
// via `import.meta.env.VITE_APP_VERSION` and is passed to Sentry as the
// release tag — without it, every error is associated with `unknown@*`.
const rootPkg = JSON.parse(
  readFileSync(resolve(rootDir, "package.json"), "utf8")
) as { version: string };

// Short commit sha for the build, shown in the nav on non-production hosts so a
// dev build can be traced back to an exact commit (the semver version is only
// bumped on release, so it is useless for that). Read from git, in the
// pipeline's checkout and locally alike. Falls back to an empty string, which
// makes the nav fall back to the version.
function commitSha(): string {
  try {
    return execSync("git rev-parse --short=7 HEAD", {
      cwd: rootDir,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

export default defineConfig(({ mode }) => {
  // Sentry DSN keys are named for their Sentry project (ecosystem-standards
  // CD-002), so this one is SENTRY_DSN_DEEJAYTOOLS, not VITE_-prefixed. It is
  // mapped into the bundle here, by name, rather than by widening envPrefix,
  // which would expose every SENTRY_DSN_* in the build environment. Read from
  // process env (the pipeline's build, or Doppler locally) or a local .env file.
  const sentryDsn = loadEnv(mode, rootDir, "SENTRY_DSN_").SENTRY_DSN_DEEJAYTOOLS ?? "";
  // The environment the build is for, named as the API names its own:
  // DEEJAYTOOLS_ENVIRONMENT, which the pipeline's build sets to production on
  // main and to development on every other branch (ci.yml, site-build-env).
  // Anything else, a local run included, is local. Vite's mode is
  // "production" for any build, so it cannot tell the dev site from the
  // real one.
  const environment = process.env.DEEJAYTOOLS_ENVIRONMENT;
  const isProduction = environment === "production";
  // The API base URL, by its Doppler names: DEEJAYTOOLS_API for production
  // builds, DEEJAYTOOLS_API_DEV for every other build and for local runs.
  // Unset locally means same-origin, through the dev-server proxy below.
  const apiEnv = loadEnv(mode, rootDir, "DEEJAYTOOLS_API");
  // Without a trailing slash: callers append "/v1/…", and a doubled slash
  // ("//v1/…") is refused by the API's edge rules.
  const apiUrl = (isProduction ? apiEnv.DEEJAYTOOLS_API : apiEnv.DEEJAYTOOLS_API_DEV)?.replace(/\/+$/, "");
  // The Sentry environment: the build's environment, or local.
  const sentryEnvironment = isProduction ? "production" : environment === "development" ? "development" : "local";
  const proxyTarget =apiEnv.DEEJAYTOOLS_API_DEV || "http://localhost:3001";

  // Like the Sentry DSN, the Clerk publishable key keeps its Doppler name,
  // DEEJAYTOOLS_CLERK_PUBLISHABLE_KEY, and is mapped in by name. Widening
  // envPrefix to DEEJAYTOOLS_ would also bundle DEEJAYTOOLS_CLERK_SECRET_KEY
  // if it were ever in the build environment.
  const clerkPublishableKey =
    loadEnv(mode, rootDir, "DEEJAYTOOLS_CLERK_PUBLISHABLE_KEY").DEEJAYTOOLS_CLERK_PUBLISHABLE_KEY ?? "";

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(rootPkg.version),
      "import.meta.env.VITE_COMMIT_SHA": JSON.stringify(commitSha()),
      "import.meta.env.VITE_SENTRY_DSN": JSON.stringify(sentryDsn),
      "import.meta.env.VITE_SENTRY_ENVIRONMENT": JSON.stringify(sentryEnvironment),
      "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify(clerkPublishableKey),
      "import.meta.env.VITE_API_URL": JSON.stringify(apiUrl ?? ""),
    },
    build: {
      rolldownOptions: {
        output: {
          // Libraries in their own chunks, so no chunk the public pages load
          // passes Vite's 500 kB warning, and a release that changes only app
          // code leaves the library chunks cached. A library that only the
          // lazy admin/manager/staff pages use lands in `vendor` too and so
          // loads up front; give it its own group if that ever grows large.
          // Check sizes with a Clerk key set: without one the build drops the
          // app (docs/ARCHITECTURE.md §2).
          codeSplitting: {
            groups: [
              { name: "react", test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/, priority: 3 },
              { name: "clerk", test: /node_modules[\\/](@clerk|swr)[\\/]/, priority: 3 },
              { name: "sentry", test: /node_modules[\\/]@sentry[\\/]/, priority: 3 },
              { name: "vendor", test: /node_modules[\\/]/, priority: 1 },
            ],
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/v1": {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
