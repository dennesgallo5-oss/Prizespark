import { Suspense } from "react";
import Link from "next/link";
import { CommissionRateForm } from "@/components/commission-rate-form";
import { CommissionRecordsTable } from "@/components/commission-records-table";
import { CommissionTotals } from "@/components/commission-totals";
import { PageFallback } from "@/components/page-fallback";
import { formatCommissionPercent } from "@/lib/commission";
import { requireRole } from "@/server/auth/session";
import {
  listCommissionRecords,
  readCommissionSummary,
  readPlatformCommissionBps,
} from "@/server/data/commission";

export const metadata = {
  title: "Commission",
};

export default function AdminCommissionPage() {
  return (
    <Suspense fallback={<PageFallback title="Commission" />}>
      <AdminCommission />
    </Suspense>
  );
}

async function AdminCommission() {
  await requireRole("admin");
  const [commissionBps, summary, rows] = await Promise.all([
    readPlatformCommissionBps(),
    readCommissionSummary(),
    listCommissionRecords(),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link href="/admin" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Admin
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">Commission</h1>
      <p className="mt-2 max-w-3xl text-mist">
        This is the simulated seller commission. Buyers pay $0 in PrizeSpark platform fees. You can
        change the rate for auctions created from now on. You cannot edit or delete a commission
        record, and a new rate does not change auctions that already exist.
      </p>

      <section className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-mist-dim">Active rate</p>
        <p className="mt-2 text-3xl font-semibold tracking-tight text-paper">
          {formatCommissionPercent(commissionBps)}
        </p>
        <p className="mt-2 text-sm text-mist-dim">
          {commissionBps} basis points. 500 is 5.00%. The allowed range is 0% to 50%. Simulated
          dollars only. This is not a legally approved fee.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-paper">Simulated totals</h2>
        <p className="mt-1 max-w-3xl text-sm text-mist-dim">
          Total simulated gross volume is the sum of winning bids on sold auctions. Total platform
          commission is the sum recorded from those sales. No real money has been collected.
        </p>
        <div className="mt-4">
          <CommissionTotals summary={summary} />
        </div>
      </section>

      <section className="mt-10 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <h2 className="text-xl font-semibold text-paper">Change the active rate</h2>
        <p className="mt-1 max-w-3xl text-sm text-mist-dim">
          Saving writes the old rate, the new rate, and your admin account to the activity log.
        </p>
        <div className="mt-4 max-w-xl">
          <CommissionRateForm commissionBps={commissionBps} />
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold text-paper">Commission records</h2>
        <p className="mt-1 max-w-3xl text-sm text-mist-dim">
          Read only. Showing {rows.length} record{rows.length === 1 ? "" : "s"}. These rows cannot
          be edited or deleted. Buyer fee is always $0.00.
        </p>
        <div className="mt-4">
          <CommissionRecordsTable
            rows={rows}
            showParties
            emptyLabel="No simulated commission has been recorded yet."
          />
        </div>
      </section>
    </div>
  );
}
