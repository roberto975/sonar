import { z } from "zod";

import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth/password-policy";

/**
 * Server-side validation for setting a password via an e-mailed token
 * (onboarding or password reset; src/lib/auth/password-token.ts). The client mirrors these checks for UX (counter, inline
 * errors), but THIS is the source of truth — the action re-parses.
 *
 * Policy lives in hash.ts (single source). NIST SP 800-63B (2024):
 * length over composition — no forced upper/lower/digit/symbol mix.
 * Max is in BYTES (bcrypt truncates at 72) — Buffer.byteLength, not
 * String.length. Token is the 64-hex-char shape that
 * generateOnboardingToken produces (32 bytes → hex).
 */
export const SetPasswordSchema = z
  .object({
    token: z.string().regex(/^[0-9a-f]{64}$/, "Token inválido."),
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
  });

export type SetPasswordInput = z.infer<typeof SetPasswordSchema>;
