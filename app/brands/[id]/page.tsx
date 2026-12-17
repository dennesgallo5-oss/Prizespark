import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GiveawayCard } from "@/components/giveaway-card";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { PageFallback } from "@/components/page-fallback";
import { VerifiedBrandBadge } from "@/components/verified-brand";
import { getPublicBrand } from "@/server/data/brands";
import { listBrandGiveaways } from "@/server/data/giveaways";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Brand",
};

export default function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageFallback title="Brand" />}>
      <BrandScreen params={params} />
    </Suspense>
  );
}

async function BrandScreen({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const brand = await getPublicBrand(id);
  if (!brand) {
    notFound();
  }

  const giveaways = await listBrandGiveaways(brand.id, false);
  const verified = brand.status === "verified";

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link href="/brands" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        All brands
      </Link>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        {brand.logoUrl ? (
          // Signed storage URLs expire and are not a fixed image host.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={brand.logoUrl}
            alt=""
            className="h-20 w-20 rounded-full border border-white/15 object-cover"
          />
        ) : (
          <span className="h-20 w-20 rounded-full border border-white/15 bg-navy-900" />
        )}
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold text-paper">{brand.company_name}</h1>
            <VerifiedBrandBadge verified={verified} />
          </div>
          <p className="mt-2 text-sm">
            <a href={brand.website} className="font-semibold text-electric-300 hover:text-electric-400">
              {brand.website}
            </a>
          </p>
          {verified ? null : (
            <p className="mt-2 text-sm text-mist">This brand is not currently verified.</p>
          )}
        </div>
      </div>

      <h2 className="mt-10 text-xl font-semibold text-paper">Sponsored giveaways</h2>
      <p className="mt-2 text-sm text-mist">
        Live and past campaigns hosted by this brand. Results stay on the giveaway page after the
        draw. These are not real prizes.
      </p>
      {giveaways.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No public sponsored giveaways yet.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {giveaways.map((giveaway) => (
            <GiveawayCard key={giveaway.id} giveaway={giveaway} />
          ))}
        </div>
      )}
    </div>
  );
}
