import type { DrawProof } from "@/lib/types";

export function VerifyDraw({
  seed,
  commitment,
  proof,
}: {
  seed: string;
  commitment: string;
  proof: DrawProof;
}) {
  return (
    <section className="rounded-3xl border border-white/10 bg-navy-900 p-6">
      <h2 className="text-xl font-semibold text-paper">Verify this draw</h2>
      <div className="mt-3 space-y-3 text-sm leading-6 text-mist">
        <p>
          The platform picked these winners. The host and administrators could not type a name.
          You can recheck the result from the revealed seed and the entry list.
        </p>
        <p>
          The secret seed is 32 random bytes, written as 64 lowercase hex characters. At publish,
          this page showed only the SHA-256 fingerprint of that text. Hash the revealed seed the
          same way. It must match the fingerprint below.
        </p>
        <p>
          Entries are in the order they were recorded, oldest first. If two times match, the entry
          id breaks the tie. Winners are picked one at a time, without picking the same entry twice.
          For place 1, then 2, and so on, build this message:
        </p>
        <p className="break-all rounded-xl bg-navy-950 px-3 py-2 font-mono text-xs text-electric-300">
          prizespark-draw-v1, a line break, the seed, a line break, the place number, a line break,
          then the remaining entry ids separated by commas.
        </p>
        <p>
          Take the SHA-256 of that message. Read the first 8 bytes as a single number (the first
          byte is the largest part). The remainder of that number divided by how many ids are still
          in the list is the position of the next winner, starting at 0. Remove that id and repeat.
          The number of winners is the smaller of the published winner count and the number of entries.
        </p>
        <p>
          On your computer, the script <span className="font-mono text-paper">scripts/verify-draw.mjs</span>{" "}
          does this arithmetic. Pass it the revealed seed, the entry ids in the order below, and the
          winner count.
        </p>
      </div>
      <dl className="mt-5 space-y-3 text-sm">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-mist-dim">Revealed seed</dt>
          <dd className="mt-1 break-all font-mono text-xs text-paper">{seed}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-mist-dim">Fingerprint</dt>
          <dd className="mt-1 break-all font-mono text-xs text-paper">{commitment}</dd>
        </div>
      </dl>
      <h3 className="mt-6 text-sm font-semibold text-paper">Entries, in draw order</h3>
      {proof.entry_ids.length === 0 ? (
        <p className="mt-2 text-sm text-mist">There were no entries. The draw recorded no winners.</p>
      ) : (
        <ol className="mt-2 space-y-1 font-mono text-xs text-mist">
          {proof.entry_ids.map((id, index) => (
            <li key={id} className="break-all">
              {index}. {id}
            </li>
          ))}
        </ol>
      )}
      <h3 className="mt-6 text-sm font-semibold text-paper">Winners</h3>
      {proof.winners.length === 0 ? (
        <p className="mt-2 text-sm text-mist">No winners.</p>
      ) : (
        <ol className="mt-2 space-y-2">
          {proof.winners.map((winner) => (
            <li key={winner.entry_id} className="text-sm text-mist">
              <span className="font-semibold text-paper">Place {winner.place}: </span>
              {winner.display_name}
              <span className="mt-1 block break-all font-mono text-xs text-mist-dim">
                entry {winner.entry_id}, index {winner.entry_index}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
