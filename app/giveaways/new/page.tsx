import { Suspense } from "react";
import Link from "next/link";
import { GiveawayForm } from "@/components/giveaway-form";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { PageFallback } from "@/components/page-fallback";
import { requireGiveawayHost } from "@/server/auth/session";
import { getBrandForUser } from "@/server/data/brands";

export const metadata = {
  title: "New giveaway",
};

export default function NewGiveawayPage() {
  return (
    <Suspense fallback={<PageFallback title="New giveaway" />}>
      <NewGiveawayScreen />
    </Suspense>
  );
}

async function NewGiveawayScreen() {
  const session = await requireGiveawayHost();
  const brand = session.profile?.role === "brand" ? await getBrandForUser(session.userId) : null;
  const sponsorNote = brand
    ? `This giveaway will be labeled Sponsored by ${brand.company_name}. The label is added for you and cannot be removed.`
    : undefined;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/host" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Your giveaways
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">New giveaway</h1>
      <p className="mt-2 text-mist">
        Save a draft first, add prize photos, then publish. Publishing locks the rules.
        Times are UTC.
      </p>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      <div className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <GiveawayForm sponsorNote={sponsorNote} />
      </div>
    </div>
  );
}
