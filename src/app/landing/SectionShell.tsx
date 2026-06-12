import type { ReactNode } from "react";

import { Reveal } from "./Reveal";

/**
 * Shared scaffold for every landing section: anchor id (the nav
 * targets), revealed heading, optional lead paragraph, content. The
 * `scroll-mt` offsets the sticky glass nav so anchored scrolls don't
 * bury the heading under the bar.
 */
export function SectionShell({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 px-6 py-20">
      <div className="mx-auto flex max-w-5xl flex-col gap-10">
        <Reveal>
          <div className="flex max-w-2xl flex-col gap-3">
            <h2 className="h2 text-text-primary">{title}</h2>
            {lead && <p className="text-base text-text-secondary">{lead}</p>}
          </div>
        </Reveal>
        {children}
      </div>
    </section>
  );
}
