import { Suspense } from "react";
import Link from "next/link";
import { RemoveBrandForm } from "@/components/remove-brand-form";
import { RemoveSellerForm } from "@/components/remove-seller-form";
import { RoleBadge } from "@/components/role-badge";
import { listAuditEvents, listProfiles, readAuditChain } from "@/server/data/admin";
import { requireRole } from "@/server/auth/session";
import type { AuditEvent } from "@/lib/types";

export const metadata = {
  title: "Admin",
};

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminFallback />}>
      <AdminScreen />
    </Suspense>
  );
}

async function AdminScreen() {
  await requireRole("admin");
  const [profiles, events, chain] = await Promise.all([
    listProfiles(),
    listAuditEvents(),
    readAuditChain(),
  ]);
  const emails = new Map(profiles.map((profile) => [profile.id, profile.email]));

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Admin</h1>
      <p className="mt-2 max-w-3xl text-mist">
        Review seller and brand applications, remove seller or brand status, or read
        the activity log. A person becomes a seller or a brand only when that
        application is approved. Removing that status is recorded. Log rows cannot
        be edited or deleted.
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:gap-4">
        <Link
          href="/admin/applications"
          className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
        >
          Review seller applications
        </Link>
        <Link
          href="/admin/applications?tab=brands"
          className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
        >
          Review brand applications
        </Link>
        <Link
          href="/admin/brands"
          className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
        >
          View brands
        </Link>
        <Link
          href="/admin/auctions"
          className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
        >
          View auctions
        </Link>
        <Link
          href="/admin/giveaways"
          className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
        >
          View giveaways
        </Link>
        <Link
          href="/admin/rewards"
          className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
        >
          Rewards and supply
        </Link>
        <Link
          href="/admin/commission"
          className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
        >
          Commission
        </Link>
      </div>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-paper">People</h2>
        <p className="mt-1 text-sm text-mist-dim">
          Showing up to 200 accounts. Seller access comes from an approved application.
        </p>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-navy-900 text-mist-dim">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Seller status</th>
                <th className="px-4 py-3 font-medium">Brand status</th>
              </tr>
            </thead>
            <tbody>
              {profiles.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-mist" colSpan={5}>
                    No accounts yet.
                  </td>
                </tr>
              ) : (
                profiles.map((profile) => (
                  <tr key={profile.id} className="border-t border-white/10 align-top">
                    <td className="px-4 py-4 text-paper">{profile.display_name}</td>
                    <td className="px-4 py-4 text-mist">{profile.email}</td>
                    <td className="px-4 py-4">
                      <RoleBadge role={profile.role} />
                    </td>
                    <td className="px-4 py-4">
                      {profile.role === "seller" ? (
                        <RemoveSellerForm userId={profile.id} />
                      ) : (
                        <span className="text-sm text-mist-dim">No seller status</span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {profile.role === "brand" ? (
                        <RemoveBrandForm userId={profile.id} />
                      ) : (
                        <span className="text-sm text-mist-dim">No brand status</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold text-paper">Activity log</h2>
        <p
          className={`mt-3 rounded-xl px-4 py-3 text-sm ${
            chain.is_valid
              ? "bg-electric-500/10 text-electric-300"
              : "bg-orange-500/15 text-orange-300"
          }`}
          role="status"
        >
          {chain.is_valid
            ? `Hash chain intact. ${chain.checked_count} event${chain.checked_count === 1 ? "" : "s"} checked.`
            : `Hash chain broken at event ${chain.first_broken_id ?? "unknown"} after checking ${chain.checked_count}.`}
        </p>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-navy-900 text-mist-dim">
              <tr>
                <th className="px-4 py-3 font-medium">When (UTC)</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Before</th>
                <th className="px-4 py-3 font-medium">After</th>
                <th className="px-4 py-3 font-medium">Hash</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-mist" colSpan={6}>
                    No activity yet.
                  </td>
                </tr>
              ) : (
                events.map((event) => (
                  <AuditRow
                    key={event.id}
                    event={event}
                    actorEmail={event.actor_id ? emails.get(event.actor_id) : undefined}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function AuditRow({
  event,
  actorEmail,
}: {
  event: AuditEvent;
  actorEmail?: string;
}) {
  const when = new Date(event.created_at)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, " UTC");

  return (
    <tr className="border-t border-white/10 align-top">
      <td className="px-4 py-3 whitespace-nowrap text-mist">{when}</td>
      <td className="px-4 py-3 text-paper" title={event.action}>
        {actionLabel(event.action)}
      </td>
      <td className="px-4 py-3 text-mist">{actorLabel(event, actorEmail)}</td>
      <td className="px-4 py-3 font-mono text-xs text-mist-dim">{formatJson(event.before_state)}</td>
      <td className="px-4 py-3 font-mono text-xs text-mist-dim">{formatJson(event.after_state)}</td>
      <td className="px-4 py-3 font-mono text-xs text-mist-dim" title={event.row_hash}>
        {event.row_hash.slice(0, 12)}…
      </td>
    </tr>
  );
}

const actionLabels: Record<string, string> = {
  "user.signup": "Signed up",
  "role.change": "Role changed",
  "application.approve": "Application approved",
  "application.reject": "Application rejected",
  "application.moreinfo": "More information requested",
  "listing.publish": "Listing published",
  "listing.unpublish": "Listing unpublished",
  "giveaway.publish": "Giveaway published",
  "giveaway.entry": "Giveaway entry",
  "giveaway.draw": "Giveaway drawn",
  "giveaway.cancel": "Giveaway cancelled",
  "auction.create": "Auction started",
  "auction.bid": "Auction bid",
  "auction.settle": "Auction settled",
  "brand.application.submit": "Brand application submitted",
  "brand.application.approve": "Brand application approved",
  "brand.application.reject": "Brand application rejected",
  "brand.application.moreinfo": "Brand application needs more information",
  "brand.application.moreinfo_cleared": "Brand more-information request cleared",
  "brand.remove": "Brand status removed",
  "giveaway.create": "Sponsored giveaway created",
  "spk.issue": "Simulated SPK issued",
  "spk.rule.update": "Reward rule changed",
  "commission.rate.update": "Seller commission rate changed",
  "commission.record": "Simulated commission recorded",
};

function actionLabel(action: string): string {
  return actionLabels[action] ?? action;
}

function actorLabel(event: AuditEvent, actorEmail?: string): string {
  if (actorEmail) {
    return actorEmail;
  }
  const via = event.after_state?.via;
  if (via === "local-seed") {
    return "Local seed script";
  }
  if (via === "sql-editor") {
    return "SQL editor";
  }
  return "No account email on this row";
}

function formatJson(value: Record<string, unknown> | null): string {
  if (!value) {
    return "—";
  }
  return JSON.stringify(value);
}

function AdminFallback() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Admin</h1>
      <p className="mt-3 text-sm text-mist-dim">Loading…</p>
    </div>
  );
}
