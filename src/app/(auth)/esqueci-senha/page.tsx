import { redirect } from "next/navigation";

import { auth } from "@/auth";

import { ForgotPasswordForm } from "./ForgotPasswordForm";

/**
 * Sonar — /esqueci-senha (board request 07/12/2026). Public page in the
 * (auth) group, so it inherits the split-screen shell of /login. A
 * logged-in user is sent to their area: they change the password in
 * /configuracoes instead.
 */
export default async function ForgotPasswordPage() {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "member" ? "/dashboard" : "/admin");
  }
  return <ForgotPasswordForm />;
}
