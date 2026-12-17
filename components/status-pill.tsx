const labels: Record<string, string> = {
  pending: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
  more_info: "More information requested",
  draft: "Draft",
  published: "Published",
  scheduled: "Not open yet",
  open: "Open for entries",
  ended: "Ended",
  drawn: "Drawn",
  cancelled: "Cancelled",
  bidding: "Bidding open",
  awaiting_settlement: "Ended",
  won: "Won (simulated)",
  reserve_not_met: "Reserve not met",
  no_bids: "No bids",
  verified: "Verified",
  removed: "Removed",
};

const styles: Record<string, string> = {
  pending: "border-orange-400/60 text-orange-300",
  approved: "border-electric-400/50 text-electric-300",
  rejected: "border-orange-400/60 text-orange-300",
  more_info: "border-orange-400/60 text-orange-300",
  draft: "border-mist-dim/40 text-mist",
  published: "border-electric-400/50 text-electric-300",
  scheduled: "border-mist-dim/40 text-mist",
  open: "border-electric-400/50 text-electric-300",
  ended: "border-orange-400/60 text-orange-300",
  drawn: "border-electric-400/50 text-electric-300",
  cancelled: "border-orange-400/60 text-orange-300",
  bidding: "border-electric-400/50 text-electric-300",
  awaiting_settlement: "border-orange-400/60 text-orange-300",
  won: "border-electric-400/50 text-electric-300",
  reserve_not_met: "border-orange-400/60 text-orange-300",
  no_bids: "border-mist-dim/40 text-mist",
  verified: "border-electric-400/50 text-electric-300",
  removed: "border-mist-dim/40 text-mist",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${styles[status] ?? "border-white/15 text-mist"}`}
    >
      {labels[status] ?? status}
    </span>
  );
}

export function statusLabel(status: string): string {
  return labels[status] ?? status;
}
