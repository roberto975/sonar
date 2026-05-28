/**
 * Skeleton rendered while an admin route's RSC payload is in flight.
 *
 * Mirrors the shape every admin page wraps itself in
 * (`max-w-5xl px-6 py-12` → title → toolbar → list), so the header
 * area and sidebar stay put and only the content region shows
 * placeholders. Pairs with `<TopProgressBar />` mounted in the admin
 * layout: the bar communicates "navigation in flight" globally; this
 * file gives the content area something concrete to sit on instead
 * of going blank.
 *
 * Kept structural, not pixel-perfect to any one page — exact shapes
 * would diverge from the real pages and look worse than approximate
 * ones. Tailwind's `animate-pulse` provides the breathing effect;
 * surface-shallow tokens keep it theme-aware.
 */
export default function AdminLoading() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-12" aria-busy="true">
      <div className="animate-pulse">
        {/* Title row */}
        <div className="h-7 w-48 rounded bg-surface-shallow" />
        <div className="mt-3 h-4 w-72 rounded bg-surface-shallow opacity-70" />

        {/* Toolbar (new button + filter) */}
        <div className="mt-8 flex items-center justify-between gap-3">
          <div className="h-10 w-32 rounded-md bg-surface-shallow" />
          <div className="h-10 w-64 rounded-md bg-surface-shallow opacity-80" />
        </div>

        {/* List rows */}
        <div className="mt-6 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-14 rounded-md bg-surface-shallow"
              style={{ opacity: 1 - i * 0.08 }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
