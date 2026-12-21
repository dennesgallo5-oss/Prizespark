import { formatCommissionPercent } from "@/lib/commission";

export function SellerCommissionNotice({
  commissionBps,
  locked = false,
}: {
  commissionBps: number;
  locked?: boolean;
}) {
  const rate = formatCommissionPercent(commissionBps);

  return (
    <div className="rounded-2xl border border-electric-400/50 bg-electric-500/10 px-4 py-3 text-sm leading-6">
      <p className="font-semibold text-paper">
        {locked
          ? `Platform seller commission: ${rate} — locked for this auction, charged only if the auction sells.`
          : `Platform seller commission: ${rate} — locked when you publish, charged only if the auction sells.`}
      </p>
      <p className="mt-1 text-mist">
        Buyers pay $0 in PrizeSpark platform fees. Commission comes out of the seller’s side of a
        completed sale only. These are simulated dollars. No real payment is taken.
      </p>
    </div>
  );
}
