import { Suspense } from "react";
import { AuctionCard } from "@/components/auction-card";
import { PageFallback } from "@/components/page-fallback";
import { listAuctions } from "@/server/data/auctions";

export const metadata = {
  title: "Auctions",
};

export default function AuctionsPage() {
  return (
    <Suspense fallback={<PageFallback title="Auctions" />}>
      <AuctionsScreen />
    </Suspense>
  );
}

async function AuctionsScreen() {
  const auctions = await listAuctions();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Auctions</h1>
      <p className="mt-2 max-w-3xl text-mist">
        Sample auctions use simulated bids. A hidden reserve can end an auction with no winner.
        Nothing here is a real sale, and this is not a legally approved auction.
      </p>
      {auctions.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No auctions yet.
        </p>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {auctions.map((auction) => (
            <AuctionCard key={auction.id} auction={auction} />
          ))}
        </div>
      )}
    </div>
  );
}
