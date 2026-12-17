import { Suspense } from "react";
import Link from "next/link";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { PageFallback } from "@/components/page-fallback";
import { SponsoredBy } from "@/components/sponsored-by";
import { StatusPill } from "@/components/status-pill";
import { giveawayPhase } from "@/lib/giveaway";
import { requireRole } from "@/server/auth/session";
import { listAdminGiveaways } from "@/server/data/giveaways";

export const metadata = {
  title: "Giveaways",
};

export default function AdminGiveawaysPage() {
  return (
    <Suspense fallback={<PageFallback title="Giveaways" />}>
      <AdminGiveaways />
    </Suspense>
  );
}

async function AdminGiveaways() {
  await requireRole("admin");
  const giveaways = await listAdminGiveaways();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link href="/admin" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Admin
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">Giveaways</h1>
      <p className="mt-2 max-w-3xl text-mist">
        This view is read-only. You can open a giveaway to run the draw after it ends, or to
        cancel it with a reason. You cannot change winners, entries, or published rules.
      </p>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-white/10">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-navy-900 text-mist-dim">
            <tr>
              <th className="px-4 py-3 font-medium">Title</th>
              <th className="px-4 py-3 font-medium">Host</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Entries</th>
            </tr>
          </thead>
          <tbody>
            {giveaways.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-mist" colSpan={4}>
                  No giveaways yet.
                </td>
              </tr>
            ) : (
              giveaways.map((giveaway) => (
                <tr key={giveaway.id} className="border-t border-white/10">
                  <td className="px-4 py-4">
                    <Link href={`/admin/giveaways/${giveaway.id}`} className="font-semibold text-electric-300 hover:text-electric-400">
                      {giveaway.title}
                    </Link>
                    {giveaway.sponsor ? <SponsoredBy sponsor={giveaway.sponsor} compact /> : null}
                  </td>
                  <td className="px-4 py-4 text-mist">
                    {giveaway.host?.displayName ?? "Unknown"}
                    {giveaway.host?.verified ? " · Verified host" : ""}
                  </td>
                  <td className="px-4 py-4">
                    <StatusPill status={giveawayPhase(giveaway)} />
                  </td>
                  <td className="px-4 py-4 text-mist">{giveaway.entryCount}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
