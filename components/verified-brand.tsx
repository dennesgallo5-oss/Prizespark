export function VerifiedBrandBadge({ verified }: { verified: boolean }) {
  if (!verified) {
    return null;
  }

  return (
    <span className="inline-flex items-center rounded-full border border-electric-400/50 bg-electric-500/10 px-2.5 py-0.5 text-xs font-semibold text-electric-300">
      Verified brand
    </span>
  );
}
