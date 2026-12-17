import { Suspense } from "react";
import Link from "next/link";
import { ApplicationDecisionForm } from "@/components/application-decision-form";
import { BrandDecisionForm } from "@/components/brand-decision-form";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import type { ApplicationStatus } from "@/lib/types";
import { listProfiles } from "@/server/data/admin";
import { listSellerApplications } from "@/server/data/applications";
import { listBrandApplications, signBrandLogo } from "@/server/data/brands";
import { requireRole } from "@/server/auth/session";

export const metadata = {
  title: "Applications",
};

const statusRank: Record<ApplicationStatus, number> = {
  pending: 0,
  more_info: 1,
  approved: 2,
  rejected: 3,
};

export default function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Applications" />}>
      <ApplicationsScreen searchParams={searchParams} />
    </Suspense>
  );
}

async function ApplicationsScreen({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const params = await searchParams;
  const tab = params.tab === "brands" ? "brands" : "sellers";
  const session = await requireRole("admin");
  const [applications, profiles] = await Promise.all([
    listSellerApplications(),
    listProfiles(),
  ]);
  const emails = new Map(profiles.map((profile) => [profile.id, profile.email]));
  const ordered = [...applications].sort(
    (a, b) => statusRank[a.status] - statusRank[b.status] || a.created_at.localeCompare(b.created_at),
  );

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/admin" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Admin
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">Applications</h1>
      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Application queues">
        <Link
          href="/admin/applications"
          className={`rounded-full px-4 py-2 text-sm font-semibold ${
            tab === "sellers" ? "bg-electric-500 text-navy-950" : "border border-white/15 text-paper"
          }`}
          aria-current={tab === "sellers" ? "page" : undefined}
        >
          Sellers
        </Link>
        <Link
          href="/admin/applications?tab=brands"
          className={`rounded-full px-4 py-2 text-sm font-semibold ${
            tab === "brands" ? "bg-electric-500 text-navy-950" : "border border-white/15 text-paper"
          }`}
          aria-current={tab === "brands" ? "page" : undefined}
        >
          Brands
        </Link>
      </div>
      {tab === "brands" ? (
        <BrandQueue userId={session.userId} emails={emails} />
      ) : (
        <>
      <p className="mt-6 text-mist">
        Approve, reject, or ask for more information. Approval makes that person a
        seller. You cannot review your own application. Every decision is written to
        the activity log.
      </p>

      {ordered.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No applications yet.
        </p>
      ) : (
        <ul className="mt-8 space-y-4">
          {ordered.map((application) => {
            const own = application.user_id === session.userId;
            return (
              <li key={application.id} className="rounded-3xl border border-white/10 bg-navy-900 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold text-paper">{application.business_name}</h2>
                  <StatusPill status={application.status} />
                </div>
                <p className="mt-2 text-sm text-mist">
                  {emails.get(application.user_id) ?? "Account email unavailable"}
                </p>
                <p className="mt-3 text-sm text-paper">{application.contact_info}</p>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-mist">
                  {application.description}
                </p>
                {application.decision_reason ? (
                  <p className="mt-4 text-sm text-mist">
                    <span className="font-semibold text-paper">Last note: </span>
                    {application.decision_reason}
                  </p>
                ) : null}
                {application.status === "pending" && own ? (
                  <p className="mt-4 text-sm text-orange-300">
                    You cannot review your own application.
                  </p>
                ) : null}
                {application.status === "pending" && !own ? (
                  <ApplicationDecisionForm applicationId={application.id} />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
        </>
      )}
    </div>
  );
}

async function BrandQueue({
  userId,
  emails,
}: {
  userId: string;
  emails: Map<string, string>;
}) {
  const applications = await listBrandApplications();
  const ordered = [...applications].sort(
    (a, b) => statusRank[a.status] - statusRank[b.status] || a.created_at.localeCompare(b.created_at),
  );
  const logos = await Promise.all(ordered.map((application) => signBrandLogo(application.logo_path)));

  return (
    <>
      <p className="mt-6 text-mist">
        Approve, reject, or ask for more information. Approval makes that person a brand and
        lets them host sponsored giveaways. A logo is required before approval. You cannot review
        your own application. Every decision is written to the activity log.
      </p>
      {ordered.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No brand applications yet.
        </p>
      ) : (
        <ul className="mt-8 space-y-4">
          {ordered.map((application, index) => {
            const own = application.user_id === userId;
            const logoUrl = logos[index];
            return (
              <li key={application.id} className="rounded-3xl border border-white/10 bg-navy-900 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold text-paper">{application.company_name}</h2>
                  <StatusPill status={application.status} />
                </div>
                <p className="mt-2 text-sm text-mist">{emails.get(application.user_id) ?? "Account email unavailable"}</p>
                <p className="mt-3 text-sm text-paper">{application.website}</p>
                <div className="mt-3">
                  {logoUrl ? (
                    // Signed storage URLs expire and are not a fixed image host.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoUrl} alt="" className="h-16 w-16 rounded-full border border-white/15 object-cover" />
                  ) : (
                    <p className="text-sm text-orange-300">No logo yet. Approval will be refused until a logo is saved.</p>
                  )}
                </div>
                {application.decision_reason ? (
                  <p className="mt-4 text-sm text-mist">
                    <span className="font-semibold text-paper">Last note: </span>
                    {application.decision_reason}
                  </p>
                ) : null}
                {application.status === "pending" && own ? (
                  <p className="mt-4 text-sm text-orange-300">You cannot review your own application.</p>
                ) : null}
                {application.status === "pending" && !own ? (
                  <BrandDecisionForm applicationId={application.id} />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
