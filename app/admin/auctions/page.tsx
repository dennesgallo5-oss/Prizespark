import { Suspense } from "react";
import Link from "next/link";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { auctionPhase, reserveLabel } from "@/lib/auction";
import { formatSimulatedMoney } from "@/lib/money";
import { requireRole } from "@/server/auth/session";
import { listAuctions } from "@/server/data/auctions";

export const metadata = {
  title: "Auctions",
};

export default function AdminAuctionsPage() {
  return (
    <Suspense fallback={<PageFallback title="Auctions" />}>
      <AdminAuctions />
    </Suspense>
  );
}

async function AdminAuctions() {
  await requireRole("admin");
  const auctions = await listAuctions();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link href="/admin" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Admin
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">Auctions</h1>
      <p className="mt-2 max-w-3xl text-mist">
        This view is read-only. You can open an auction to see its bids and result. You cannot
        change a bid, reveal a reserve amount, or pick a winner.
      </p>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-white/10">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-navy-900 text-mist-dim">
            <tr>
              <th className="px-4 py-3 font-medium">Listing</th>
              <th className="px-4 py-3 font-medium">Seller</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">High bid</th>
              <th className="px-4 py-3 font-medium">Reserve</th>
            </tr>
          </thead>
          <tbody>
            {auctions.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-mist" colSpan={5}>
                  No auctions yet.
                </td>
              </tr>
            ) : (
              auctions.map((auction) => (
                <tr key={auction.id} className="border-t border-white/10">
                  <td className="px-4 py-4">
                    <Link
                      href={`/auctions/${auction.id}`}
                      className="font-semibold text-electric-300 hover:text-electric-400"
                    >
                      {auction.listing_title}
                    </Link>
                  </td>
                  <td className="px-4 py-4 text-mist">
                    {auction.seller?.displayName ?? "Unknown"}
                    {auction.seller?.verified ? " · Verified seller" : ""}
                  </td>
                  <td className="px-4 py-4">
                    <StatusPill status={auctionPhase(auction)} />
                  </td>
                  <td className="px-4 py-4 text-mist">
                    {auction.high_bid_cents === null ? "No bids" : formatSimulatedMoney(auction.high_bid_cents)}
                  </td>
                  <td className="px-4 py-4 text-mist">{reserveLabel(auction)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
