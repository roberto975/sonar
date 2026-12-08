import { defineConfig } from "drizzle-kit";
import { config as loadEnv } from "dotenv";

// scripts/db-dev.mjs sets SONAR_DB_ENV_FILE to point migrations at the Neon
// dev branch; every other run reads .env.local.
loadEnv({ path: process.env.SONAR_DB_ENV_FILE ?? ".env.local" });

const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) {
  throw new Error(
    "DATABASE_URL_UNPOOLED is not set. Migrations require a direct (non-pooled) connection.",
  );
}

export default defineConfig({
  schema: "./src/db/schema/*.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: { url },
  verbose: true,
  strict: true,
});
