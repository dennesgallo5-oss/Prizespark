import { BuyerFeeNote } from "@/components/buyer-fee-note";
import { CommissionRecordsTable } from "@/components/commission-records-table";
import { CommissionTotals } from "@/components/commission-totals";
import type { CommissionRecordView, CommissionSummary } from "@/lib/types";

export function SellerEarnings({
  summary,
  rows,
}: {
  summary: CommissionSummary;
  rows: CommissionRecordView[];
}) {
  return (
    <section className="mt-8">
      <p className="max-w-3xl text-sm leading-6 text-mist">
        These are simulated dollars from completed sample auctions. PrizeSpark has not taken a
        payment or sent a payout. Commission is recorded only when an auction sells. Giveaways, and
        auctions that end with no bids or with the reserve not met, are not listed.
      </p>
      <div className="mt-4">
        <BuyerFeeNote />
      </div>
      <div className="mt-6">
        <CommissionTotals summary={summary} />
      </div>
      <h2 className="mt-10 text-xl font-semibold text-paper">Completed sales</h2>
      <p className="mt-1 max-w-3xl text-sm text-mist-dim">
        Gross bid, locked commission, platform commission, and seller net payout are simulated
        dollars. The locked percentage is the rate from when the auction was created.
      </p>
      <div className="mt-4">
        <CommissionRecordsTable
          rows={rows}
          emptyLabel="No completed sales yet. A simulated commission is recorded only when an auction sells."
        />
      </div>
    </section>
  );
}
