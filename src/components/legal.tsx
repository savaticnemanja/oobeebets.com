import { LEGAL } from "@/lib/legal";

/** The line under a legal page's title. */
export function LegalUpdated() {
  return <p className="mt-1 text-xs uppercase tracking-wider text-fg-subtle">Last updated {LEGAL.updated}</p>;
}

/** A two-column list (what → how long, purpose → basis), stacked on a phone. */
export function LegalRows({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) {
  return (
    <dl className="divide-y divide-border rounded-lg border border-border">
      {rows.map(([term, detail], i) => (
        <div key={i} className="grid gap-1 px-3 py-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4">
          <dt className="font-medium text-fg">{term}</dt>
          <dd>{detail}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A bullet list in the legal pages' rhythm. */
export function LegalList({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}

/** A mailto link in the brand colour. */
export function Mail({ to }: { to: string }) {
  return (
    <a href={`mailto:${to}`} className="text-brand hover:underline">
      {to}
    </a>
  );
}
