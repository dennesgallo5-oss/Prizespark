export function PageFallback({ title }: { title: string }) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">{title}</h1>
      <p className="mt-3 text-sm text-mist-dim">Loading…</p>
    </div>
  );
}
