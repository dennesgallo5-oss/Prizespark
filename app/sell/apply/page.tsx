import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApplicationForm } from "@/components/application-form";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill, statusLabel } from "@/components/status-pill";
import { getSellerApplicationForUser } from "@/server/data/applications";
import { requireSession } from "@/server/auth/session";

export const metadata = {
  title: "Apply to sell",
};

export default function ApplyPage() {
  return (
    <Suspense fallback={<PageFallback title="Apply to sell" />}>
      <ApplyScreen />
    </Suspense>
  );
}

async function ApplyScreen() {
  const session = await requireSession();
  const role = session.profile?.role;

  if (role === "seller") {
    redirect("/sell");
  }
  if (role === "admin") {
    redirect("/admin/applications");
  }

  const application = await getSellerApplicationForUser(session.userId);
  const canEdit = !application || application.status === "more_info";

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Apply to sell</h1>
      <p className="mt-2 text-mist">
        An administrator reviews what you type here. Do not upload identity documents.
        This is not a background check, and it does not approve a real business.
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
              <dt className="text-mist-dim">Business name</dt>
              <dd className="mt-1 text-paper">{application.business_name}</dd>
            </div>
            <div>
              <dt className="text-mist-dim">Contact information</dt>
              <dd className="mt-1 text-paper">{application.contact_info}</dd>
            </div>
            <div>
              <dt className="text-mist-dim">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap text-paper">{application.description}</dd>
            </div>
          </dl>
          {application.status === "approved" ? (
            <Link
              href="/sell"
              className="mt-5 inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
            >
              Go to your listings
            </Link>
          ) : null}
          <p className="sr-only">{statusLabel(application.status)}</p>
        </section>
      ) : null}

      {canEdit ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">
            {application ? "Update your application" : "Your details"}
          </h2>
          <div className="mt-4">
            <ApplicationForm application={application ?? undefined} />
          </div>
        </section>
      ) : null}
    </div>
  );
}

function statusCopy(status: string): string {
  if (status === "pending") {
    return "Your application is waiting for review. You cannot edit it until an administrator asks for more information.";
  }
  if (status === "approved") {
    return "You are approved to sell. Open your listings to save a draft or publish an item.";
  }
  if (status === "rejected") {
    return "This application was rejected. You cannot send another one from this preview.";
  }
  if (status === "more_info") {
    return "An administrator needs more information. Update the details below and resubmit.";
  }
  return "Your application status could not be read.";
}
