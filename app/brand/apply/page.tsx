import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandApplicationForm } from "@/components/brand-application-form";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill, statusLabel } from "@/components/status-pill";
import { getBrandApplicationForUser, signBrandLogo } from "@/server/data/brands";
import { requireSession } from "@/server/auth/session";

export const metadata = {
  title: "Apply as a brand",
};

export default function BrandApplyPage() {
  return (
    <Suspense fallback={<PageFallback title="Apply as a brand" />}>
      <BrandApplyScreen />
    </Suspense>
  );
}

async function BrandApplyScreen() {
  const session = await requireSession();
  const role = session.profile?.role;

  if (role === "brand") {
    redirect("/brand");
  }
  if (role === "seller") {
    redirect("/sell");
  }
  if (role === "admin") {
    redirect("/admin/applications?tab=brands");
  }

  const application = await getBrandApplicationForUser(session.userId);
  const canEdit = !application || application.status === "more_info";
  const needsLogo = application?.status === "pending" && !application.logo_path;
  const logoUrl = application?.logo_path ? await signBrandLogo(application.logo_path) : null;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Apply as a brand</h1>
      <p className="mt-2 text-mist">
        A brand is a separate account from a seller. An administrator reviews the company name,
        website, and logo you send here. This is not a background check, and it does not approve a
        real business. Do not upload identity documents.
      </p>

      {application ? (
        <section className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold text-paper">Application status</h2>
            <StatusPill status={application.status} />
          </div>
          <p className="mt-3 text-sm leading-6 text-mist">{statusCopy(application.status)}</p>
          {application.decision_reason ? (
            <p className="mt-4 rounded-xl bg-navy-950 px-4 py-3 text-sm text-paper">
              <span className="font-semibold">Note from the administrator: </span>
              {application.decision_reason}
            </p>
          ) : null}
          <dl className="mt-5 grid gap-4 text-sm">
            <div>
              <dt className="text-mist-dim">Company name</dt>
              <dd className="mt-1 text-paper">{application.company_name}</dd>
            </div>
            <div>
              <dt className="text-mist-dim">Website</dt>
              <dd className="mt-1 text-paper">{application.website}</dd>
            </div>
            <div>
              <dt className="text-mist-dim">Logo</dt>
              <dd className="mt-2">
                {logoUrl ? (
                  // Signed storage URLs expire and are not a fixed image host.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="" className="h-16 w-16 rounded-full border border-white/15 object-cover" />
                ) : (
                  <span className="text-paper">No logo yet.</span>
                )}
              </dd>
            </div>
          </dl>
          <p className="sr-only">{statusLabel(application.status)}</p>
        </section>
      ) : null}

      {canEdit ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">
            {application ? "Update your application" : "Your company"}
          </h2>
          <div className="mt-4">
            <BrandApplicationForm application={application ?? undefined} />
          </div>
        </section>
      ) : null}

      {needsLogo ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">Add your logo</h2>
          <p className="mt-2 text-sm text-mist">
            The application is waiting for a logo. An administrator cannot approve it until the logo
            is saved.
          </p>
          <div className="mt-4">
            <BrandApplicationForm application={application ?? undefined} logoOnly />
          </div>
        </section>
      ) : null}

      <p className="mt-6 text-sm text-mist">
        Want to sell items instead?{" "}
        <Link href="/sell/apply" className="font-semibold text-electric-300 hover:text-electric-400">
          Apply to sell
        </Link>
        . One account cannot be both a seller and a brand.
      </p>
    </div>
  );
}

function statusCopy(status: string): string {
  if (status === "pending") {
    return "Your application is waiting for review. You cannot edit it until an administrator asks for more information.";
  }
  if (status === "approved") {
    return "You are a verified brand. Sponsored giveaways you host show your name and logo.";
  }
  if (status === "rejected") {
    return "This application was rejected. You cannot send another one from this preview.";
  }
  if (status === "more_info") {
    return "An administrator needs more information. Update the details below and resubmit.";
  }
  return "Your application status could not be read.";
}
