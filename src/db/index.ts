/**
 * Sonar — database client.
 *
 * Uses the Neon HTTP driver (drizzle-orm/neon-http) wrapping
 * @neondatabase/serverless. HTTP is stateless and fits Next.js Server
 * Components and Route Handlers, which are short-lived.
 *
 * Transactional flows (Sprint 2 "Iniciar ciclo" wizard finalization,
 * Sprint 3 shuffle worker) will require @neondatabase/serverless Pool
 * via drizzle-orm/neon-serverless. Add a `dbPool` export here when the
 * first such flow lands — do not add it speculatively.
 *
 * Runtime connection string: DATABASE_URL (pooled, via PgBouncer).
 * Migrations use DATABASE_URL_UNPOOLED (see drizzle.config.ts).
 */

import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set in the environment.");
}

const sql = neon(process.env.DATABASE_URL);

export const db = drizzle({ client: sql });
