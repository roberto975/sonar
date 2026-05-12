-- Migration 0000 — companies (tenant root) + set_updated_at() helper
--
-- Context: docs/ANONYMITY.md §3.8 (multi-tenancy isolation),
-- docs/PRODUCT.md §3.8 (suspension granular) and §3.9 (max_users enforcement).
--
-- This table has no privacy-critical content of its own — it is the anchor
-- every tenant-scoped table will reference via company_id. RLS policies on
-- dependent tables are what actually isolate tenants; this migration only
-- creates the anchor itself.
--
-- This migration also creates the reusable set_updated_at() trigger
-- function, used by every subsequent table that has an updated_at
-- column. Future migrations just attach `CREATE TRIGGER ... EXECUTE
-- FUNCTION set_updated_at()` per table; the function itself is created
-- once, here.

-- Generic BEFORE UPDATE trigger function. Attached per-table by this
-- and subsequent migrations so updated_at is never trusted to be set
-- by application code. Auditability requires an honest updated_at.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
	NEW.updated_at = now();
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION set_updated_at() IS
	'Generic BEFORE UPDATE trigger that refreshes updated_at = now(). Attached per table by every migration that introduces an updated_at column. Application code MUST NOT set updated_at manually.';

CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"max_users" integer NOT NULL,
	"price_per_user_brl" numeric(10, 2) DEFAULT '9.99' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_max_users_positive" CHECK ("companies"."max_users" > 0),
	CONSTRAINT "companies_price_per_user_non_negative" CHECK ("companies"."price_per_user_brl" >= 0)
);

CREATE TRIGGER companies_set_updated_at
BEFORE UPDATE ON "companies"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Persistent table/column comments — surface design intent in pg_description
-- so anyone inspecting the production DB (psql \d+, pgAdmin, etc.) sees the
-- same rationale that lives in the markdown docs.

COMMENT ON TABLE "companies" IS
	'Sonar — tenant root. Multi-tenant isolation is enforced via company_id + RLS on dependent tables. See docs/ANONYMITY.md §3.8. IMPORTANT: changes to max_users, price_per_user_brl, or is_active MUST be logged to company_changes by the application layer (changed_by is not derivable from a DB trigger). See docs/PRODUCT.md §3.9.';

COMMENT ON COLUMN "companies"."max_users" IS
	'Contracted user cap. Enforced in two layers: assertCanAddUser() at the application + BEFORE INSERT trigger on users (super_admin bypasses both). See docs/PRODUCT.md §3.9.';

COMMENT ON COLUMN "companies"."is_active" IS
	'When false, admin login is blocked but members keep access to in-flight cycles. super_admin always passes. See docs/PRODUCT.md §3.8.';

COMMENT ON COLUMN "companies"."price_per_user_brl" IS
	'BRL price per user per month. Default R$ 9,99, may be overridden by super_admin per company at activation (pilot/courtesy periods may legitimately use 0). See docs/PRODUCT.md §1 (modelo de cobrança).';
