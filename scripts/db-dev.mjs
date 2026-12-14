/**
 * Runs the migrations or db:check against the Neon `dev` branch without
 * touching .env.local (CLAUDE.md §7, "Banco / Drizzle": every migration
 * lands on `dev` first, then production).
 *
 *   npm run db:migrate:dev   drizzle-kit migrate on the dev branch
 *   npm run db:check:dev     scripts/check-db.mjs on the dev branch
 *
 * The dev branch's connection strings live in .env.dev.local, which the
 * `.env*` rule in .gitignore keeps out of git. Roberto creates it with the
 * same two keys as .env.example (DATABASE_URL as sonar_app,
 * DATABASE_URL_UNPOOLED as neondb_owner), both copied from the dev branch.
 *
 * Guards, checked before anything connects:
 *   - both keys must be set in .env.dev.local: nothing falls back to
 *     .env.local, so a missing key stops the run instead of reaching
 *     production;
 *   - the two URLs must use different roles (app role vs owner role);
 *   - neither dev URL may point at a Neon endpoint that .env.local uses,
 *     which catches production pasted into the dev file.
 * The script never prints a connection string or a host, only which guard
 * failed.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { parse } from "dotenv";

const DEV_ENV_FILE = ".env.dev.local";
const MAIN_ENV_FILE = ".env.local";
const URL_KEYS = ["DATABASE_URL", "DATABASE_URL_UNPOOLED"];

const COMMANDS = {
  migrate: [path.join("node_modules", "drizzle-kit", "bin.cjs"), "migrate"],
  check: [path.join("scripts", "check-db.mjs")],
};

function fail(message) {
  console.error(`db-dev: ${message}`);
  process.exit(1);
}

function readEnvFile(file) {
  return parse(readFileSync(file, "utf8"));
}

/** The Neon endpoint behind a URL: the pooled and direct hosts of the same
 *  branch differ only by the "-pooler" suffix, so both map to one value. */
function neonEndpoint(url) {
  try {
    return new URL(url).hostname.replace("-pooler.", ".");
  } catch {
    return null;
  }
}

function loadDevTarget() {
  if (!existsSync(DEV_ENV_FILE)) {
    fail(
      `${DEV_ENV_FILE} not found. Create it with DATABASE_URL and DATABASE_URL_UNPOOLED from the Neon dev branch (same keys as .env.example).`,
    );
  }
  const devVars = readEnvFile(DEV_ENV_FILE);
  const missing = URL_KEYS.filter((key) => !devVars[key]);
  if (missing.length > 0) {
    fail(`${DEV_ENV_FILE} is missing ${missing.join(" and ")}.`);
  }
  const devEndpoints = URL_KEYS.map((key) => neonEndpoint(devVars[key]));
  if (devEndpoints.includes(null)) {
    fail(`a URL in ${DEV_ENV_FILE} could not be parsed.`);
  }
  // DATABASE_URL must be the app role (sonar_app, no BYPASSRLS): with the
  // owner role there, every RLS test in db:check would read past the policies.
  const [appRole, ownerRole] = URL_KEYS.map(
    (key) => new URL(devVars[key]).username,
  );
  if (appRole === ownerRole) {
    fail(
      `DATABASE_URL and DATABASE_URL_UNPOOLED in ${DEV_ENV_FILE} use the same role. DATABASE_URL must connect as the app role (sonar_app) and DATABASE_URL_UNPOOLED as the owner role (neondb_owner).`,
    );
  }

  if (existsSync(MAIN_ENV_FILE)) {
    const mainVars = readEnvFile(MAIN_ENV_FILE);
    const mainEndpoints = new Set(
      URL_KEYS.map((key) => mainVars[key] && neonEndpoint(mainVars[key])),
    );
    if (devEndpoints.some((endpoint) => mainEndpoints.has(endpoint))) {
      fail(
        `${DEV_ENV_FILE} points at the same Neon endpoint as ${MAIN_ENV_FILE}. Use the dev branch's connection strings.`,
      );
    }
  }
  return Object.fromEntries(URL_KEYS.map((key) => [key, devVars[key]]));
}

const command = process.argv[2];
if (!(command in COMMANDS)) {
  fail(`usage: node scripts/db-dev.mjs <${Object.keys(COMMANDS).join("|")}>`);
}

const devUrls = loadDevTarget();
console.log(
  `db-dev: running "${command}" on the Neon dev branch (${DEV_ENV_FILE}; endpoints differ from ${MAIN_ENV_FILE}).`,
);

// SONAR_DB_ENV_FILE makes drizzle.config.ts read the dev file instead of
// .env.local, so the config never sees production URLs on this path.
const result = spawnSync(process.execPath, COMMANDS[command], {
  stdio: "inherit",
  env: { ...process.env, ...devUrls, SONAR_DB_ENV_FILE: DEV_ENV_FILE },
});
process.exit(result.status ?? 1);
