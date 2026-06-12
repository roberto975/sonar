import { z } from "zod";

/**
 * Landing contact form ("quero na minha empresa"). Public, pre-auth —
 * the schema is the only thing between the open internet and an
 * e-mail in Roberto's inbox, so every field is bounded.
 */
export const LandingIntentSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, "Informe o nome da empresa.")
    .max(100, "Máximo 100 caracteres."),
  employeeCount: z.coerce
    .number("Informe um número.")
    .int("Use um número inteiro.")
    .min(1, "Mínimo 1 funcionário.")
    .max(100000, "Confere esse número? Máximo 100.000."),
  responsibleName: z
    .string()
    .trim()
    .min(1, "Informe o nome do responsável.")
    .max(100, "Máximo 100 caracteres."),
  responsibleEmail: z
    .email("Informe um e-mail válido.")
    .max(200, "Máximo 200 caracteres."),
});

export type LandingIntent = z.infer<typeof LandingIntentSchema>;
