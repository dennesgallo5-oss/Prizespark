import { Suspense } from "react";
import Link from "next/link";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { giveawayPhase } from "@/lib/giveaway";
import { requireRole } from "@/server/auth/session";
import { listBrandsForAdmin } from "@/server/data/brands";
import { listBrandGiveaways } from "@/server/data/giveaways";

export const metadata = {
  title: "Brands",
};

export default function AdminBrandsPage() {
  return (
    <Suspense fallback={<PageFallback title="Brands" />}>
      <AdminBrandsScreen />
    </Suspense>
  );
}

async function AdminBrandsScreen() {
  await requireRole("admin");
  const brands = await listBrandsForAdmin();
  const campaigns = await Promise.all(brands.map((brand) => listBrandGiveaways(brand.id, true)));

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link href="/admin" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Admin
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">Brands</h1>
      <p className="mt-2 max-w-3xl text-mist">
        Read only. This list shows each brand and the sponsored giveaways it hosts. It does not
        change winners, entries, or the sponsor label. To remove brand status, use the People table
        on the Admin page.
      </p>
      {brands.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No brands yet.
        </p>
      ) : (
        <ul className="mt-8 space-y-4">
          {brands.map((brand, index) => (
            <li key={brand.id} className="rounded-3xl border border-white/10 bg-navy-900 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-paper">
                  <Link href={`/brands/${brand.id}`} className="hover:text-electric-300">
                    {brand.company_name}
                  </Link>
                </h2>
                <StatusPill status={brand.status} />
              </div>
              <p className="mt-2 text-sm text-mist">{brand.website}</p>
              {campaigns[index].length === 0 ? (
                <p className="mt-4 text-sm text-mist-dim">No sponsored giveaways.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="text-mist-dim">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Campaign</th>
                        <th className="py-2 pr-4 font-medium">Status</th>
                        <th className="py-2 font-medium">Entries</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campaigns[index].map((giveaway) => (
                        <tr key={giveaway.id} className="border-t border-white/10">
                          <td className="py-3 pr-4">
                            <Link
                              href={
                                giveaway.status === "draft"
                                  ? `/admin/giveaways/${giveaway.id}`
                                  : `/giveaways/${giveaway.id}`
                              }
                              className="font-semibold text-electric-300 hover:text-electric-400"
                            >
                              {giveaway.title}
                            </Link>
                          </td>
                          <td className="py-3 pr-4">
                            <StatusPill status={giveawayPhase(giveaway)} />
                          </td>
                          <td className="py-3 text-mist">{giveaway.entryCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
