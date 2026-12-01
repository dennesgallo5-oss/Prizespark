export function VerifiedHost({
  name,
  verified,
  label = "Hosted by",
  showUnverifiedNote = true,
}: {
  name: string;
  verified: boolean;
  label?: string;
  showUnverifiedNote?: boolean;
}) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-mist">
      <span>
        {label} <span className="font-semibold text-paper">{name}</span>
      </span>
      {verified ? (
        <span className="inline-flex items-center rounded-full border border-electric-400/50 bg-electric-500/10 px-2.5 py-0.5 text-xs font-semibold text-electric-300">
          Verified host
        </span>
      ) : showUnverifiedNote ? (
        <span className="text-xs text-mist-dim">This host is not currently a verified seller.</span>
      ) : null}
    </p>
  );
}
