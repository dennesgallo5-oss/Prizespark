import { Suspense } from "react";
import Link from "next/link";
import { PageFallback } from "@/components/page-fallback";
import { RewardRulesForm } from "@/components/reward-rules-form";
import { SimulatedSpkNotice } from "@/components/simulated-spk-notice";
import { formatUtc } from "@/lib/giveaway";
import { formatSpk, ledgerReason } from "@/lib/spk";
import { requireRole } from "@/server/auth/session";
import { listRecentLedger, listRewardRules, readSpkSupply } from "@/server/data/spk";

export const metadata = {
  title: "Rewards and supply",
};

export default function AdminRewardsPage() {
  return (
    <Suspense fallback={<PageFallback title="Rewards and supply" />}>
      <AdminRewards />
    </Suspense>
  );
}

async function AdminRewards() {
  await requireRole("admin");
  const [supply, rules, entries] = await Promise.all([
    readSpkSupply(),
    listRewardRules(),
    listRecentLedger(),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link href="/admin" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Admin
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">Rewards and supply</h1>
      <p className="mt-2 max-w-3xl text-mist">
        This is the simulated Spark test supply. You can change how much the next reward pays, or
        turn a reward off. You cannot edit or delete a ledger row.
      </p>
      <div className="mt-4">
        <SimulatedSpkNotice supply />
      </div>
      <TestContractNote />

      <section className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-mist-dim">Issued</p>
        <p className="mt-2 text-3xl font-semibold tracking-tight text-paper sm:text-4xl">
          {formatSpk(supply.issued)}{" "}
          <span className="text-xl text-mist sm:text-2xl">of {formatSpk(supply.cap)} SPK</span>
        </p>
        <p className="mt-2 text-sm text-mist-dim">
          The cap is the proposed maximum for this test supply. It is not an approved token supply.
        </p>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold text-paper">Reward rules</h2>
        <p className="mt-1 max-w-3xl text-sm text-mist-dim">
          These four rewards are the ones approved for the preview. Amounts are whole simulated SPK.
        </p>
        <div className="mt-4">
          <RewardRulesForm rules={rules} />
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold text-paper">Recent ledger</h2>
        <p className="mt-1 text-sm text-mist-dim">
          Read only. Showing the latest {entries.length} row{entries.length === 1 ? "" : "s"}. These
          rows cannot be edited or deleted.
        </p>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-navy-900 text-mist-dim">
              <tr>
                <th className="px-4 py-3 font-medium">When (UTC)</th>
                <th className="px-4 py-3 font-medium">Person</th>
                <th className="px-4 py-3 font-medium">Reason</th>
                <th className="px-4 py-3 font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Related</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-mist" colSpan={5}>
                    No simulated SPK has been issued yet.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id} className="border-t border-white/10 align-top">
                    <td className="px-4 py-3 whitespace-nowrap text-mist">{formatUtc(entry.created_at)}</td>
                    <td className="px-4 py-3 text-paper">
                      {entry.personName}
                      {entry.personEmail ? (
                        <span className="mt-1 block text-xs text-mist-dim">{entry.personEmail}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-mist">{ledgerReason(entry.action_type)}</td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold text-electric-300">
                      +{formatSpk(entry.amount)} SPK
                    </td>
                    <td className="px-4 py-3">
                      {entry.giveaway_id ? (
                        <Link
                          href={`/giveaways/${entry.giveaway_id}`}
                          className="font-semibold text-electric-300 hover:text-electric-400"
                        >
                          View giveaway
                        </Link>
                      ) : entry.auction_id ? (
                        <Link
                          href={`/auctions/${entry.auction_id}`}
                          className="font-semibold text-electric-300 hover:text-electric-400"
                        >
                          View auction
                        </Link>
                      ) : (
                        <span className="text-mist-dim">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function TestContractNote() {
  const address = process.env.NEXT_PUBLIC_SPK_TEST_CONTRACT_ADDRESS?.trim();
  if (!address) {
    return null;
  }

  return (
    <p className="mt-4 rounded-xl border border-white/10 bg-navy-900 px-4 py-3 text-sm text-mist">
      Amoy test contract (read only, not connected to this simulated ledger, no cash value):{" "}
      <span className="break-all font-mono text-paper">{address}</span>
    </p>
  );
}
