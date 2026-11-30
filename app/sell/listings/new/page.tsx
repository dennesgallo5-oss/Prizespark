import { Suspense } from "react";
import Link from "next/link";
import { ListingForm } from "@/components/listing-form";
import { PageFallback } from "@/components/page-fallback";
import { requireSeller } from "@/server/auth/session";

export const metadata = {
  title: "New listing",
};

export default function NewListingPage() {
  return (
    <Suspense fallback={<PageFallback title="New listing" />}>
      <NewListingScreen />
    </Suspense>
  );
}

async function NewListingScreen() {
  await requireSeller();

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/sell" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Your listings
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">New listing</h1>
      <p className="mt-2 text-mist">
        Save a draft or publish it. You can add photos after it is saved. There is no
        price field.
      </p>
      <div className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <ListingForm />
      </div>
    </div>
  );
}
