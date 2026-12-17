import { Suspense } from "react";
import Link from "next/link";
import { DisplayNameForm } from "@/components/display-name-form";
import { RoleBadge, roleLabel } from "@/components/role-badge";
import { requireSession } from "@/server/auth/session";

export const metadata = {
  title: "Your account",
};

export default function AccountPage() {
  return (
    <Suspense fallback={<PageFallback title="Your account" />}>
      <AccountScreen />
    </Suspense>
  );
}

async function AccountScreen() {
  const session = await requireSession();
  const profile = session.profile;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Your account</h1>
      <p className="mt-2 text-mist">
        This page shows the access level stored for your account. It does not
        take payment or award a prize.
      </p>

      <section className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-mist-dim">Email</dt>
            <dd className="mt-1 text-paper">{profile?.email || session.email}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-mist-dim">Role</dt>
            <dd className="mt-1">
              {profile ? <RoleBadge role={profile.role} /> : "Not available"}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-sm leading-6 text-mist">{roleExplanation(profile?.role)}</p>
        <div className="mt-4 flex flex-col gap-2">
          {profile?.role === "admin" ? (
            <>
              <Link
                href="/admin"
                className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
              >
                Open the admin page
              </Link>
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
            </>
          ) : null}
          {profile?.role === "seller" ? (
            <Link
              href="/sell"
              className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
            >
              Open your listings
            </Link>
          ) : null}
          {profile?.role === "seller" || profile?.role === "brand" ? (
            <Link
              href="/host"
              className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
            >
              Open your giveaways
            </Link>
          ) : null}
          {profile?.role === "brand" ? (
            <Link
              href="/brand"
              className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
            >
              Open your brand page
            </Link>
          ) : null}
          <Link
            href="/bids"
            className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
          >
            My bids
          </Link>
          <Link
            href="/entries"
            className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
          >
            My entries
          </Link>
          <Link
            href="/wallet"
            className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
          >
            My wallet
          </Link>
          {profile?.role === "buyer" ? (
            <Link
              href="/sell/apply"
              className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
            >
              Apply to sell
            </Link>
          ) : null}
          {profile?.role === "buyer" ? (
            <Link
              href="/brand/apply"
              className="inline-flex text-sm font-semibold text-electric-300 hover:text-electric-400"
            >
              Apply as a brand
            </Link>
          ) : null}
        </div>
      </section>

      {profile ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">Display name</h2>
          <p className="mt-1 text-sm text-mist">
            You can change your name. You cannot change your role.
          </p>
          <div className="mt-4">
            <DisplayNameForm currentName={profile.display_name} />
          </div>
        </section>
      ) : (
        <p className="mt-6 text-sm text-orange-300">
          Your sign-in worked, but the profile row is missing. Ask an administrator to check the database.
        </p>
      )}
    </div>
  );
}

function roleExplanation(role: string | undefined): string {
  if (role === "admin") {
    return "You are an administrator. You can review seller and brand applications, and remove seller or brand status. Those changes are written to the activity log. You cannot pick giveaway winners or auction winners.";
  }
  if (role === "seller") {
    return "You are a verified seller. You can publish listings, start sample auctions, and host sample giveaways. You still cannot take payment or award a real prize.";
  }
  if (role === "brand") {
    return "You are a verified brand. You can host sponsored giveaways. The Sponsored by label uses your company name and logo, and you cannot remove it. You still cannot take payment or award a real prize.";
  }
  if (role === "buyer") {
    return `${roleLabel("buyer")} is the starting role. Apply to sell, or apply as a brand, if you want an administrator to review a test application. One account cannot be both.`;
  }
  return "Your role could not be read.";
}

function PageFallback({ title }: { title: string }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">{title}</h1>
      <p className="mt-3 text-sm text-mist-dim">Loading…</p>
    </div>
  );
}
