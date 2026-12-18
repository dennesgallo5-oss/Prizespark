import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PlaceBidForm, SettleAuctionForm } from "@/components/auction-actions";
import { AuctionCountdown } from "@/components/auction-countdown";
import { AuctionTerms } from "@/components/auction-terms";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { VerifiedHost } from "@/components/verified-host";
import { auctionPhase, minimumNextBidCents } from "@/lib/auction";
import { formatUtc } from "@/lib/giveaway";
import { formatSimulatedMoney } from "@/lib/money";
import { getSessionProfile } from "@/server/auth/session";
import { getAuction, getOwnReserveCents, listAuctionBids } from "@/server/data/auctions";
import { getPublishedListing } from "@/server/data/listings";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Auction",
};

export default function AuctionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Auction" />}>
      <AuctionDetail params={params} />
    </Suspense>
  );
}

async function AuctionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const auction = await getAuction(id);
  if (!auction) {
    notFound();
  }

  const session = await getSessionProfile();
  const [bids, listing] = await Promise.all([
    listAuctionBids(auction.id),
    getPublishedListing(auction.listing_id),
  ]);
  const phase = auctionPhase(auction);
  const isSeller = session?.userId === auction.seller_id;
  const reserveCents = isSeller ? await getOwnReserveCents(auction.id) : null;
  const title = listing?.title ?? auction.listing_title;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/auctions" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        All auctions
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold text-paper">{title}</h1>
        <StatusPill status={phase} />
      </div>
      {auction.seller ? (
        <VerifiedHost name={auction.seller.displayName} verified={auction.seller.verified} label="Seller" />
      ) : (
        <p className="mt-2 text-sm text-mist">Seller name unavailable.</p>
      )}
      <p className="mt-3 text-sm leading-6 text-orange-300">
        Simulated bids only. This is not a real sale and it is not a legally approved auction.
      </p>
      <div className="mt-3">
        <AuctionCountdown
          endsAt={auction.ends_at}
          endsLabel={formatUtc(auction.ends_at)}
          ended={phase !== "bidding"}
        />
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {!listing || listing.photos.length === 0 ? (
          <div className="flex aspect-[4/3] items-center justify-center rounded-2xl border border-white/10 bg-navy-900 text-sm text-mist-dim sm:col-span-2">
            No photo
          </div>
        ) : (
          listing.photos.map((photo) =>
            photo.url ? (
              // Signed storage URLs expire and are not a fixed image host.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={photo.id}
                src={photo.url}
                alt=""
                className="aspect-[4/3] w-full rounded-2xl border border-white/10 object-cover"
              />
            ) : (
              <div
                key={photo.id}
                className="flex aspect-[4/3] items-center justify-center rounded-2xl border border-white/10 bg-navy-900 text-sm text-mist-dim"
              >
                Photo unavailable
              </div>
            ),
          )
        )}
      </div>
      {listing ? (
        <p className="mt-6 whitespace-pre-wrap text-base leading-7 text-mist">{listing.description}</p>
      ) : (
        <p className="mt-6 text-sm text-mist">The listing is not public right now.</p>
      )}

      <div className="mt-8">
        <AuctionTerms auction={auction} reserveCents={isSeller ? reserveCents : undefined} />
      </div>

      <Result auction={auction} />

      <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <h2 className="text-lg font-semibold text-paper">Bid</h2>
        <div className="mt-3">
          <BidArea
            auctionId={auction.id}
            phase={phase}
            signedIn={Boolean(session)}
            isSeller={isSeller}
            minimumCents={minimumNextBidCents(auction)}
          />
        </div>
      </section>

      {phase === "awaiting_settlement" && session ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">Settlement</h2>
          <div className="mt-3">
            <SettleAuctionForm auctionId={auction.id} />
          </div>
        </section>
      ) : null}

      <section className="mt-6">
        <h2 className="text-lg font-semibold text-paper">Bid history</h2>
        <p className="mt-1 text-sm text-mist">Names are the display name used when the bid was placed.</p>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-navy-900 text-mist-dim">
              <tr>
                <th className="px-4 py-3 font-medium">When (UTC)</th>
                <th className="px-4 py-3 font-medium">Bidder</th>
                <th className="px-4 py-3 font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {bids.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-mist" colSpan={3}>
                    No bids yet.
                  </td>
                </tr>
              ) : (
                bids.map((bid) => (
                  <tr key={bid.id} className="border-t border-white/10">
                    <td className="px-4 py-3 whitespace-nowrap text-mist">{formatUtc(bid.created_at)}</td>
                    <td className="px-4 py-3 text-paper">{bid.bidder_name}</td>
                    <td className="px-4 py-3 text-paper">{formatSimulatedMoney(bid.amount_cents)}</td>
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

function Result({
  auction,
}: {
  auction: {
    status: string;
    outcome: string | null;
    winner_name: string | null;
    high_bid_cents: number | null;
    has_reserve: boolean;
  };
}) {
  if (auction.status !== "settled") {
    return null;
  }

  let body = "This auction is settled.";
  if (auction.outcome === "won" && auction.winner_name && auction.high_bid_cents !== null) {
    body = `${auction.winner_name} won with ${formatSimulatedMoney(auction.high_bid_cents)}. The result is marked won. Buyers pay $0 in PrizeSpark platform fees. A simulated seller commission is recorded from the rate locked when the auction was created. No real payment was taken.`;
  } else if (auction.outcome === "reserve_not_met") {
    const high =
      auction.high_bid_cents === null
        ? "There were no bids."
        : `The highest bid was ${formatSimulatedMoney(auction.high_bid_cents)}.`;
    body = `Reserve not met. There is no winner. ${high} The reserve amount stays hidden. No commission is recorded.`;
  } else if (auction.outcome === "no_bids") {
    body = "No bids. There is no winner. No commission is recorded.";
  }

  return (
    <section className="mt-6 rounded-3xl border border-electric-400/40 bg-electric-500/10 p-6">
      <h2 className="text-lg font-semibold text-paper">Result</h2>
      <p className="mt-2 text-sm leading-6 text-mist">{body}</p>
    </section>
  );
}

function BidArea({
  auctionId,
  phase,
  signedIn,
  isSeller,
  minimumCents,
}: {
  auctionId: string;
  phase: string;
  signedIn: boolean;
  isSeller: boolean;
  minimumCents: number | null;
}) {
  if (phase === "won" || phase === "reserve_not_met" || phase === "no_bids") {
    return <p className="text-sm text-mist">Bidding is closed. The result is posted above.</p>;
  }
  if (phase === "awaiting_settlement") {
    return <p className="text-sm text-mist">Bidding is closed. A signed-in person can settle it.</p>;
  }
  if (isSeller) {
    return <p className="text-sm text-mist">Sellers cannot bid on their own auction.</p>;
  }
  if (!signedIn) {
    return (
      <Link
        href={`/login?next=/auctions/${auctionId}`}
        className="text-sm font-semibold text-electric-300 hover:text-electric-400"
      >
        Sign in to bid
      </Link>
    );
  }
  return <PlaceBidForm auctionId={auctionId} minimumCents={minimumCents} />;
}
