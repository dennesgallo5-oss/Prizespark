import Link from "next/link";
import { formatCommissionPercent } from "@/lib/commission";
import { formatUtc } from "@/lib/giveaway";
import { formatSimulatedMoney } from "@/lib/money";
import type { CommissionRecordView } from "@/lib/types";

export function CommissionRecordsTable({
  rows,
  showParties = false,
  emptyLabel,
}: {
  rows: CommissionRecordView[];
  showParties?: boolean;
  emptyLabel: string;
}) {
  const columnCount = showParties ? 9 : 6;

  return (
    <div>
      <div className="space-y-3 sm:hidden">
        {rows.length === 0 ? (
          <p className="rounded-2xl border border-white/10 px-4 py-6 text-sm text-mist">{emptyLabel}</p>
        ) : (
          rows.map((row) => (
            <article key={row.id} className="rounded-2xl border border-white/10 bg-navy-900 p-4">
              <p className="text-xs text-mist-dim">{formatUtc(row.createdAt)}</p>
              <Link
                href={`/auctions/${row.auctionId}`}
                className="mt-1 inline-block font-semibold text-electric-300 hover:text-electric-400"
              >
                {row.listingTitle}
              </Link>
              {showParties ? (
                <p className="mt-1 text-sm text-mist">
                  {row.sellerName ?? "Seller"} · {row.buyerName ?? "Buyer"}
                </p>
              ) : null}
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <MobileFact label="Gross bid" value={formatSimulatedMoney(row.grossAmountCents)} />
                <MobileFact label="Locked commission" value={formatCommissionPercent(row.commissionBps)} />
                <MobileFact label="Platform commission" value={formatSimulatedMoney(row.commissionAmountCents)} />
                <MobileFact label="Seller net payout" value={formatSimulatedMoney(row.sellerNetCents)} />
                {showParties ? (
                  <MobileFact label="Buyer fee" value={formatSimulatedMoney(row.buyerFeeCents)} />
                ) : null}
              </dl>
            </article>
          ))
        )}
      </div>
      <div className="hidden overflow-x-auto rounded-2xl border border-white/10 sm:block">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-navy-900 text-mist-dim">
          <tr>
            <th className="px-4 py-3 font-medium">When (UTC)</th>
            <th className="px-4 py-3 font-medium">Item</th>
            {showParties ? <th className="px-4 py-3 font-medium">Seller</th> : null}
            {showParties ? <th className="px-4 py-3 font-medium">Buyer</th> : null}
            <th className="px-4 py-3 font-medium">Gross bid</th>
            <th className="px-4 py-3 font-medium">Locked commission</th>
            <th className="px-4 py-3 font-medium">Platform commission</th>
            <th className="px-4 py-3 font-medium">Seller net payout</th>
            {showParties ? <th className="px-4 py-3 font-medium">Buyer fee</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="px-4 py-6 text-mist" colSpan={columnCount}>
                {emptyLabel}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id} className="border-t border-white/10 align-top">
                <td className="px-4 py-3 whitespace-nowrap text-mist">{formatUtc(row.createdAt)}</td>
                <td className="px-4 py-3">
                  <Link
                    href={`/auctions/${row.auctionId}`}
                    className="font-semibold text-electric-300 hover:text-electric-400"
                  >
                    {row.listingTitle}
                  </Link>
                </td>
                {showParties ? (
                  <td className="px-4 py-3 text-paper">{row.sellerName ?? "Seller"}</td>
                ) : null}
                {showParties ? (
                  <td className="px-4 py-3 text-paper">{row.buyerName ?? "Buyer"}</td>
                ) : null}
                <td className="px-4 py-3 whitespace-nowrap text-paper">
                  {formatSimulatedMoney(row.grossAmountCents)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-mist">
                  {formatCommissionPercent(row.commissionBps)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-paper">
                  {formatSimulatedMoney(row.commissionAmountCents)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap font-semibold text-paper">
                  {formatSimulatedMoney(row.sellerNetCents)}
                </td>
                {showParties ? (
                  <td className="px-4 py-3 whitespace-nowrap text-paper">
                    {formatSimulatedMoney(row.buyerFeeCents)}
                  </td>
                ) : null}
              </tr>
            ))
          )}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function MobileFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-mist-dim">{label}</dt>
      <dd className="mt-1 font-semibold text-paper">{value}</dd>
    </div>
  );
}
