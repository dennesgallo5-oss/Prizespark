import { BuyerFeeNote } from "@/components/buyer-fee-note";
import { auctionPhase, minimumNextBidCents, reserveLabel } from "@/lib/auction";
import { formatUtc } from "@/lib/giveaway";
import { formatSimulatedMoney } from "@/lib/money";
import type { Auction } from "@/lib/types";

export function AuctionTerms({
  auction,
  reserveCents,
}: {
  auction: Auction;
  reserveCents?: number | null;
}) {
  const nextBid = minimumNextBidCents(auction);
  const bidding = auctionPhase(auction) === "bidding";
  const current =
    auction.high_bid_cents === null ? "No bids yet" : formatSimulatedMoney(auction.high_bid_cents);

  return (
    <div className="rounded-3xl border border-white/10 bg-navy-900 p-6">
      <h2 className="text-lg font-semibold text-paper">Auction terms</h2>
      <div className="mt-3">
        <BuyerFeeNote />
      </div>
      <p className="mt-3 text-sm leading-6 text-mist">
        These are simulated bids. Nothing here is a real sale, and this is not a legally approved
        auction. A bid cannot be taken back. Terms lock after the first bid.
      </p>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <Term label="Starting bid" value={formatSimulatedMoney(auction.starting_bid_cents)} />
        <Term label="Minimum raise" value={formatSimulatedMoney(auction.min_increment_cents)} />
        <Term label="End (UTC)" value={formatUtc(auction.ends_at)} />
        <Term label="Current high bid" value={current} />
        <Term
          label={bidding ? "Next bid must be at least" : "Next bid"}
          value={
            bidding
              ? nextBid === null
                ? "The preview maximum has been reached"
                : formatSimulatedMoney(nextBid)
              : "Bidding is closed."
          }
        />
        <Term label="Reserve" value={reserveLabel(auction)} />
        {typeof reserveCents === "number" ? (
          <Term label="Your hidden reserve" value={formatSimulatedMoney(reserveCents)} />
        ) : null}
      </dl>
      <p className="mt-4 text-sm leading-6 text-mist">
        {auction.has_reserve
          ? "A reserve is set. Buyers can see that it exists and whether it has been met. They cannot see the amount."
          : "There is no reserve. The highest bid at the end wins."}
        {auction.terms_locked ? " These terms are locked." : " These terms can still change, until the first bid."}
      </p>
    </div>
  );
}

function Term({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-mist-dim">{label}</dt>
      <dd className="mt-1 text-paper">{value}</dd>
    </div>
  );
}
