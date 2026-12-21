import { formatSimulatedMoney } from "@/lib/money";
import type { CommissionSummary } from "@/lib/types";

const labels = [
  ["grossCents", "Total simulated gross sales"],
  ["commissionCents", "Total platform commission"],
  ["sellerNetCents", "Total simulated net payout"],
] as const;

export function CommissionTotals({ summary }: { summary: CommissionSummary }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {labels.map(([key, label]) => (
        <div key={key} className="min-w-0 rounded-3xl border border-white/10 bg-navy-900 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-mist-dim">{label}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-paper">
            {formatSimulatedMoney(summary[key])}
          </p>
        </div>
      ))}
    </div>
  );
}
