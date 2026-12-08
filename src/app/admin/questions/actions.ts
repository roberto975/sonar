"use server";

import { and, asc, desc, eq, gt, lt } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { withTenant } from "@/db";
import { questions } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";

import { CreateQuestionSchema, UpdateQuestionSchema } from "./schema";
import { nextQuestionDisplayOrder, type ActionResult } from "./queries";

/**
 * Perguntas — mutations. All called from the client (the modal forms
 * and the inline row buttons) and all refresh via revalidatePath
 * WITHOUT navigating. That's deliberate: a redirect/navigation would
 * reset the client-side collapse state and snap expanded sections shut
 * on every reorder/toggle. revalidatePath re-renders the server tree
 * in place, so the expanded/collapsed layout is preserved and only the
 * data changes.
 *   - create/update return an ActionResult (the modal reads ok/errors).
 *   - toggle/reorder return void (the visible row change is the
 *     feedback) and swallow+log failures.
 *
 * questions has no company_id; RLS scopes via section_id → sections.
 * company_id. Reorder swaps display_order WITHIN one section (D7); the
 * section is never changed by the arrows. Moving a question BETWEEN
 * sections is the edit modal's job (D11) and re-homes it at the end of
 * the new section.
 */

const LIST_PATH = "/admin/questions";

async function requireManager(): Promise<CompanyContext> {
  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    throw new Error("forbidden: member cannot manage perguntas");
  }
  return ctx;
}

function mapDbError(err: unknown): string {
  const e = (err ?? {}) as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = e.code ?? e.cause?.code;
  const constraint = e.constraint ?? e.cause?.constraint;
  if (code === "23514" && constraint === "questions_description_length") {
    return "A interpretação deve ter até 1000 caracteres.";
  }
  if (code === "23514") {
    return "O texto deve ter entre 1 e 400 caracteres.";
  }
  console.error("perguntas action — unexpected DB error:", err);
  return "Erro ao salvar a pergunta. Tente novamente em alguns instantes.";
}

function fieldErrorsFrom(
  issues: { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "_");
    out[key] ??= issue.message;
  }
  return out;
}

export async function createQuestion(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = CreateQuestionSchema.safeParse({
    text: formData.get("text"),
    description: formData.get("description"),
    sectionId: formData.get("sectionId"),
    supportsComment: formData.get("supportsComment"),
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const displayOrder = await nextQuestionDisplayOrder(ctx, parsed.data.sectionId);

  try {
    await withTenant(ctx, (tx) =>
      tx.insert(questions).values({
        sectionId: parsed.data.sectionId,
        text: parsed.data.text,
        description: parsed.data.description,
        supportsComment: parsed.data.supportsComment,
        displayOrder,
        isActive: true,
      }),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Update text + description + supports_comment + section. Moving to a different
 * section (D11) re-homes the question at the end of the new section
 * (display_order = max+100 there); staying put keeps its order.
 */
export async function updateQuestion(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = UpdateQuestionSchema.safeParse({
    id: formData.get("id"),
    text: formData.get("text"),
    description: formData.get("description"),
    sectionId: formData.get("sectionId"),
    supportsComment: formData.get("supportsComment"),
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const existing = await withTenant(ctx, (tx) =>
    tx
      .select({ sectionId: questions.sectionId })
      .from(questions)
      .where(eq(questions.id, parsed.data.id))
      .limit(1),
  );
  if (!existing[0]) {
    return { ok: false, error: "Pergunta não encontrada." };
  }

  const movedSection = existing[0].sectionId !== parsed.data.sectionId;
  const patch: {
    text: string;
    description: string | null;
    supportsComment: boolean;
    sectionId: string;
    updatedAt: Date;
    displayOrder?: number;
  } = {
    text: parsed.data.text,
    description: parsed.data.description,
    supportsComment: parsed.data.supportsComment,
    sectionId: parsed.data.sectionId,
    updatedAt: new Date(),
  };
  if (movedSection) {
    patch.displayOrder = await nextQuestionDisplayOrder(
      ctx,
      parsed.data.sectionId,
    );
  }

  try {
    const updated = await withTenant(ctx, (tx) =>
      tx
        .update(questions)
        .set(patch)
        .where(eq(questions.id, parsed.data.id))
        .returning({ id: questions.id }),
    );
    if (!updated[0]) {
      return { ok: false, error: "Pergunta não encontrada." };
    }
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

export async function toggleQuestionActive(id: string): Promise<void> {
  const ctx = await requireManager();
  if (typeof id !== "string" || id.length === 0) return;

  try {
    const existing = await withTenant(ctx, (tx) =>
      tx
        .select({ isActive: questions.isActive })
        .from(questions)
        .where(eq(questions.id, id))
        .limit(1),
    );
    const current = existing[0];
    if (!current) return;
    await withTenant(ctx, (tx) =>
      tx
        .update(questions)
        .set({ isActive: !current.isActive, updatedAt: new Date() })
        .where(eq(questions.id, id)),
    );
  } catch (err) {
    console.error("toggleQuestionActive failed:", err);
    return;
  }

  revalidatePath(LIST_PATH);
}

/**
 * Reorder ↑/↓ within the same section — swap display_order with the
 * adjacent question (by display_order) in the SAME section_id. No-op at
 * the section's extreme. Two updates in one withTenant transaction.
 */
async function moveQuestion(
  id: string,
  direction: "up" | "down",
): Promise<void> {
  const ctx = await requireManager();
  if (typeof id !== "string" || id.length === 0) return;

  try {
    const selfRows = await withTenant(ctx, (tx) =>
      tx
        .select({
          id: questions.id,
          sectionId: questions.sectionId,
          displayOrder: questions.displayOrder,
        })
        .from(questions)
        .where(eq(questions.id, id))
        .limit(1),
    );
    const self = selfRows[0];
    if (!self) return;

    const neighbor = await withTenant(ctx, (tx) => {
      const base = tx
        .select({ id: questions.id, displayOrder: questions.displayOrder })
        .from(questions);
      return direction === "up"
        ? base
            .where(
              and(
                eq(questions.sectionId, self.sectionId),
                lt(questions.displayOrder, self.displayOrder),
              ),
            )
            .orderBy(desc(questions.displayOrder))
            .limit(1)
        : base
            .where(
              and(
                eq(questions.sectionId, self.sectionId),
                gt(questions.displayOrder, self.displayOrder),
              ),
            )
            .orderBy(asc(questions.displayOrder))
            .limit(1);
    });

    const neighborRow = neighbor[0];
    if (!neighborRow) return; // already first/last in the section

    await withTenant(ctx, async (tx) => {
      await tx
        .update(questions)
        .set({ displayOrder: neighborRow.displayOrder, updatedAt: new Date() })
        .where(eq(questions.id, self.id));
      await tx
        .update(questions)
        .set({ displayOrder: self.displayOrder, updatedAt: new Date() })
        .where(eq(questions.id, neighborRow.id));
    });
  } catch (err) {
    console.error("moveQuestion failed:", err);
    return;
  }

  revalidatePath(LIST_PATH);
}

export async function moveQuestionUp(id: string): Promise<void> {
  return moveQuestion(id, "up");
}

export async function moveQuestionDown(id: string): Promise<void> {
  return moveQuestion(id, "down");
}
