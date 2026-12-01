import { Suspense } from "react";
import Link from "next/link";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { auctionPhase, reserveLabel } from "@/lib/auction";
import { formatUtc } from "@/lib/giveaway";
import { formatSimulatedMoney } from "@/lib/money";
import { requireSession } from "@/server/auth/session";
import { listMyBids } from "@/server/data/auctions";

export const metadata = {
  title: "My bids",
};

export default function MyBidsPage() {
  return (
    <Suspense fallback={<PageFallback title="My bids" />}>
      <MyBids />
    </Suspense>
  );
}

async function MyBids() {
  const session = await requireSession();
  const bids = await listMyBids(session.userId);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">My bids</h1>
      <p className="mt-2 max-w-3xl text-mist">
        These are simulated bids. They cannot be taken back, and they do not spend real money.
      </p>
      {bids.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          You have not bid yet.{" "}
          <Link href="/auctions" className="font-semibold text-electric-300 hover:text-electric-400">
            Browse auctions
          </Link>
        </p>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-2xl border border-white/10">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-navy-900 text-mist-dim">
              <tr>
                <th className="px-4 py-3 font-medium">Auction</th>
                <th className="px-4 py-3 font-medium">Your bid</th>
                <th className="px-4 py-3 font-medium">When (UTC)</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {bids.map((bid) => {
                const leading =
                  bid.auction?.high_bidder_id === session.userId &&
                  bid.amount_cents === bid.auction.high_bid_cents;
                return (
                  <tr key={bid.id} className="border-t border-white/10 align-top">
                    <td className="px-4 py-4">
                      <Link
                        href={`/auctions/${bid.auction_id}`}
                        className="font-semibold text-electric-300 hover:text-electric-400"
                      >
                        {bid.auction?.listing_title ?? "Auction"}
                      </Link>
                    </td>
                    <td className="px-4 py-4 text-paper">{formatSimulatedMoney(bid.amount_cents)}</td>
                    <td className="px-4 py-4 whitespace-nowrap text-mist">{formatUtc(bid.created_at)}</td>
                    <td className="px-4 py-4">
                      {bid.auction ? (
                        <div className="space-y-1">
                          <StatusPill status={auctionPhase(bid.auction)} />
                          <p className="text-xs text-mist-dim">
                            {reserveLabel(bid.auction)}
                            {leading ? " · You are the high bidder" : ""}
                          </p>
                        </div>
                      ) : (
                        <span className="text-mist">Unavailable</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
