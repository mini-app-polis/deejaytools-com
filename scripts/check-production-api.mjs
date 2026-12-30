// Before a production build, check that the production API has everything
// this app needs: the endpoint catalog (src/api/endpoints.ts) against the
// OpenAPI document that API serves, with the comparison the unit tests run
// against the committed copy (src/contract/openapiCheck.ts).
//
// `pnpm build` runs it first. It checks only when DEEJAYTOOLS_ENVIRONMENT is
// production, which the pipeline sets on main alone, so a development build
// may be ahead of the production API. When it fails, the build fails, and
// the pipeline releases and deploys nothing.
//
// By hand:
//   DEEJAYTOOLS_ENVIRONMENT=production DEEJAYTOOLS_API=https://api.deejaytools.com pnpm openapi:check
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

function stop(title, lines) {
  // GitHub shows one annotation per ::error line; %0A is its line break.
  if (process.env.GITHUB_ACTIONS) console.log(`::error title=${title}::${lines.join("%0A")}`);
  console.error([title, ...lines].join("\n"));
  process.exit(1);
}

if (process.env.DEEJAYTOOLS_ENVIRONMENT !== "production") {
  console.log("Not a production build: the production API is not checked.");
  process.exit(0);
}
const apiUrl = process.env.DEEJAYTOOLS_API;
if (!apiUrl) stop("Production API not checked", ["DEEJAYTOOLS_API is not set."]);

const root = fileURLToPath(new URL("..", import.meta.url));
const load = async (file) =>
  (
    await runnerImport(`${root}${file}`, {
      root,
      configFile: false,
      logLevel: "error",
      resolve: { alias: { "@": `${root}src` } },
    })
  ).module;
const { allEndpoints } = await load("src/api/endpoints.ts");
const { checkCatalog } = await load("src/contract/openapiCheck.ts");
const { readLiveDocument } = await load("src/contract/liveDocument.ts");

let doc;
try {
  doc = await readLiveDocument(apiUrl);
} catch (err) {
  stop("Production API not checked", [err.message, "Re-run this run's failed jobs once the API answers."]);
}
const issues = checkCatalog(doc, allEndpoints());
if (issues.length > 0) {
  stop("The production API is missing what this app needs", [
    ...issues.map((issue) => `- ${issue}`),
    "Release the API to production, then re-run this run's failed jobs.",
  ]);
}
console.log(`${apiUrl} has everything this app needs.`);
