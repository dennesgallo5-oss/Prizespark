import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListingForm } from "@/components/listing-form";
import { ListingPhotoManager } from "@/components/listing-photo-form";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { requireSeller } from "@/server/auth/session";
import { getOwnListing } from "@/server/data/listings";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Edit listing",
};

export default function EditListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Edit listing" />}>
      <EditListing params={params} />
    </Suspense>
  );
}

async function EditListing({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSeller();
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const listing = await getOwnListing(id, session.userId);
  if (!listing) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/sell" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Your listings
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold text-paper">Edit listing</h1>
        <StatusPill status={listing.status} />
      </div>
      <p className="mt-2 text-mist">
        Changes to the title, description, category, or condition are saved with the
        button you choose. Publishing and unpublishing are written to the activity log.
      </p>
      {listing.status === "published" ? (
        <p className="mt-3 text-sm">
          <Link
            href={`/sell/listings/${listing.id}/auction`}
            className="font-semibold text-electric-300 hover:text-electric-400"
          >
            Auction this listing
          </Link>
        </p>
      ) : null}
      <div className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <ListingForm listing={listing} />
      </div>
      <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <h2 className="text-lg font-semibold text-paper">Photos</h2>
        <div className="mt-4">
          <ListingPhotoManager listingId={listing.id} photos={listing.photos} />
        </div>
      </section>
    </div>
  );
}
