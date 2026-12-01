import Link from "next/link";
import { auctionPhase, reserveLabel } from "@/lib/auction";
import { formatUtc } from "@/lib/giveaway";
import { formatSimulatedMoney } from "@/lib/money";
import type { AuctionSummary } from "@/server/data/auctions";
import { StatusPill } from "@/components/status-pill";

export function AuctionCard({ auction }: { auction: AuctionSummary }) {
  const phase = auctionPhase(auction);
  const high =
    auction.high_bid_cents === null ? "No bids yet" : formatSimulatedMoney(auction.high_bid_cents);

  return (
    <Link
      href={`/auctions/${auction.id}`}
      className="block rounded-2xl border border-white/10 bg-navy-900 p-5 hover:border-electric-400/60"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={phase} />
        <span className="text-xs font-semibold uppercase tracking-wide text-mist-dim">
          {reserveLabel(auction)}
        </span>
      </div>
      <h2 className="mt-3 text-lg font-semibold text-paper">{auction.listing_title}</h2>
      <p className="mt-2 text-sm text-mist">High bid {high}</p>
      {auction.seller ? (
        <p className="mt-1 text-sm text-mist">Seller: {auction.seller.displayName}</p>
      ) : null}
      <p className="mt-1 text-sm text-mist-dim">Ends {formatUtc(auction.ends_at)}</p>
    </Link>
  );
}
