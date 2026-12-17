import { Suspense } from "react";
import Link from "next/link";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { PageFallback } from "@/components/page-fallback";
import { VerifiedBrandBadge } from "@/components/verified-brand";
import { listVerifiedBrands } from "@/server/data/brands";

export const metadata = {
  title: "Brands",
};

export default function BrandsPage() {
  return (
    <Suspense fallback={<PageFallback title="Brands" />}>
      <BrandsScreen />
    </Suspense>
  );
}

async function BrandsScreen() {
  const brands = await listVerifiedBrands();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Brands</h1>
      <p className="mt-2 max-w-3xl text-mist">
        Verified brands host their own sponsored giveaways. The sample prizes are not real, and
        nothing here is legally approved.
      </p>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      {brands.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No verified brands yet.
        </p>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {brands.map((brand) => (
            <li key={brand.id}>
              <Link
                href={`/brands/${brand.id}`}
                className="flex items-center gap-4 rounded-2xl border border-white/10 bg-navy-900 p-4 hover:border-electric-400/60"
              >
                {brand.logoUrl ? (
                  // Signed storage URLs expire and are not a fixed image host.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={brand.logoUrl}
                    alt=""
                    className="h-14 w-14 shrink-0 rounded-full border border-white/15 object-cover"
                  />
                ) : (
                  <span className="h-14 w-14 shrink-0 rounded-full border border-white/15 bg-navy-950" />
                )}
                <span>
                  <span className="block font-semibold text-paper">{brand.companyName}</span>
                  <span className="mt-2 block">
                    <VerifiedBrandBadge verified />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
