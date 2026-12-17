import { Suspense } from "react";
import Link from "next/link";
import { PageFallback } from "@/components/page-fallback";
import { SimulatedSpkNotice } from "@/components/simulated-spk-notice";
import { formatUtc } from "@/lib/giveaway";
import { formatSpk, ledgerReason } from "@/lib/spk";
import { requireSession } from "@/server/auth/session";
import { listMyLedger, readMySpkBalance } from "@/server/data/spk";
import type { SpkLedgerEntry } from "@/lib/types";

export const metadata = {
  title: "My wallet",
};

export default function WalletPage() {
  return (
    <Suspense fallback={<PageFallback title="My wallet" />}>
      <WalletScreen />
    </Suspense>
  );
}

async function WalletScreen() {
  const session = await requireSession();
  const [balance, entries] = await Promise.all([
    readMySpkBalance(),
    listMyLedger(session.userId),
  ]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">My wallet</h1>
      <p className="mt-2 text-mist">
        This is your simulated Spark balance. It is the total of the rows below. You can earn it
        and view it here. You cannot send it, sell it, or cash it out.
      </p>
      <div className="mt-4">
        <SimulatedSpkNotice />
      </div>

      <section className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-mist-dim">Balance</p>
        <p className="mt-2 text-4xl font-semibold tracking-tight text-paper">
          {formatSpk(balance)} <span className="text-2xl text-electric-300">SPK</span>
        </p>
        <p className="mt-2 text-sm text-mist-dim">
          This number is the sum of every ledger row on your account
          {entries.length === 200 ? ". The list below shows the latest 200." : "."} Simulated test
          tokens only.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-paper">Ledger</h2>
        {entries.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
            You have not earned any simulated SPK yet. Enter a giveaway, or get verified as a seller
            or a brand, to see a row here.
          </p>
        ) : (
          <>
            <ul className="mt-4 space-y-3 sm:hidden">
              {entries.map((entry) => (
                <li key={entry.id} className="rounded-2xl border border-white/10 bg-navy-900 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-paper">{ledgerReason(entry.action_type)}</p>
                      <p className="mt-1 text-sm text-mist">{formatUtc(entry.created_at)}</p>
                    </div>
                    <p className="shrink-0 font-semibold text-electric-300">+{formatSpk(entry.amount)} SPK</p>
                  </div>
                  <div className="mt-3">
                    <RelatedLink entry={entry} />
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-4 hidden overflow-x-auto rounded-2xl border border-white/10 sm:block">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-navy-900 text-mist-dim">
                  <tr>
                    <th className="px-4 py-3 font-medium">When (UTC)</th>
                    <th className="px-4 py-3 font-medium">Reason</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Related</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <LedgerRow key={entry.id} entry={entry} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function LedgerRow({ entry }: { entry: SpkLedgerEntry }) {
  return (
    <tr className="border-t border-white/10 align-top">
      <td className="px-4 py-3 whitespace-nowrap text-mist">{formatUtc(entry.created_at)}</td>
      <td className="px-4 py-3 text-paper">{ledgerReason(entry.action_type)}</td>
      <td className="px-4 py-3 whitespace-nowrap font-semibold text-electric-300">
        +{formatSpk(entry.amount)} SPK
      </td>
      <td className="px-4 py-3">
        <RelatedLink entry={entry} />
      </td>
    </tr>
  );
}

function RelatedLink({ entry }: { entry: SpkLedgerEntry }) {
  if (entry.giveaway_id) {
    return (
      <Link
        href={`/giveaways/${entry.giveaway_id}`}
        className="font-semibold text-electric-300 hover:text-electric-400"
      >
        View giveaway
      </Link>
    );
  }
  if (entry.auction_id) {
    return (
      <Link
        href={`/auctions/${entry.auction_id}`}
        className="font-semibold text-electric-300 hover:text-electric-400"
      >
        View auction
      </Link>
    );
  }
  return <span className="text-mist-dim">—</span>;
}
