import { formatEntryLimit, formatUtc } from "@/lib/giveaway";
import type { Giveaway } from "@/lib/types";

export function GiveawayRules({
  giveaway,
  entryCount,
}: {
  giveaway: Giveaway;
  entryCount: number;
}) {
  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-lg font-semibold text-paper">Prize</h2>
        <p className="mt-2 whitespace-pre-wrap text-base leading-7 text-mist">{giveaway.prize_description}</p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-paper">Who can enter</h2>
        <p className="mt-2 whitespace-pre-wrap text-base leading-7 text-mist">{giveaway.eligibility_text}</p>
      </section>
      <dl className="grid gap-4 sm:grid-cols-2">
        <Rule label="Starts (UTC)" value={formatUtc(giveaway.starts_at)} />
        <Rule label="Ends (UTC)" value={formatUtc(giveaway.ends_at)} />
        <Rule label="Entry limit" value={formatEntryLimit(giveaway.max_entries)} />
        <Rule label="Entries so far" value={String(entryCount)} />
        <Rule label="How a winner is chosen" value="Random draw" />
        <Rule label="Number of winners" value={String(giveaway.winner_count)} />
      </dl>
      <section>
        <h2 className="text-lg font-semibold text-paper">Cancellation and failure</h2>
        <p className="mt-2 whitespace-pre-wrap text-base leading-7 text-mist">{giveaway.cancellation_rules}</p>
      </section>
      {giveaway.seed_commitment ? (
        <section>
          <h2 className="text-lg font-semibold text-paper">Seed fingerprint</h2>
          <p className="mt-2 text-sm leading-6 text-mist">
            This is the SHA-256 fingerprint of the secret seed. The seed itself stays hidden until the draw.
          </p>
          <p className="mt-2 break-all font-mono text-xs text-electric-300">{giveaway.seed_commitment}</p>
        </section>
      ) : null}
    </div>
  );
}

function Rule({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-navy-950 px-4 py-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-mist-dim">{label}</dt>
      <dd className="mt-1 text-sm text-paper">{value}</dd>
    </div>
  );
}
