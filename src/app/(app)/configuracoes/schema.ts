import { z } from "zod";

import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth/password-policy";

/**
 * Server-side validation for the change-password form. Mirrors the
 * SetPasswordSchema policy (src/lib/auth/set-password-schema.ts;
 * single source: password-policy.ts — NIST length-over-composition, byte-measured
 * max because bcrypt truncates at 72 bytes), plus the current
 * password (verified against the stored hash in the action) and a
 * different-from-current rule.
 */
export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Informe sua senha atual."),
    password: z
      .string()
      .min(
        MIN_PASSWORD_LENGTH,
        `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
      )
      .refine(
        (s) => Buffer.byteLength(s, "utf8") <= MAX_PASSWORD_BYTES,
        "Senha muito longa. Caracteres especiais ocupam mais espaço.",
      ),
    confirmation: z.string(),
  })
  .refine((data) => data.password === data.confirmation, {
    message: "As senhas não coincidem.",
    path: ["confirmation"],
  })
  .refine((data) => data.password !== data.currentPassword, {
    message: "A nova senha precisa ser diferente da atual.",
    path: ["password"],
  });

export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>;
