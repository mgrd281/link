/** Title + lead of an auth step: one short line each, like "Sign up for free" / "Ready to be linkyo?". */
export function AuthHeading({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="grid grid-cols-1 gap-1">
      <h1 id="auth-title" tabIndex={-1} className="text-h2 tracking-display text-balance outline-none md:text-display-sm">
        {title}
      </h1>
      <p id="auth-lead" className="text-body text-pretty text-fg-secondary md:text-body-lg">
        {lead}
      </p>
    </div>
  );
}
