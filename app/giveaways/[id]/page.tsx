import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EnterGiveawayForm, RunDrawForm } from "@/components/giveaway-actions";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { GiveawayRules } from "@/components/giveaway-rules";
import { PageFallback } from "@/components/page-fallback";
import { SponsoredBy } from "@/components/sponsored-by";
import { StatusPill } from "@/components/status-pill";
import { VerifiedHost } from "@/components/verified-host";
import { VerifyDraw } from "@/components/verify-draw";
import { formatUtc, giveawayPhase } from "@/lib/giveaway";
import { getSessionProfile } from "@/server/auth/session";
import { getPublicGiveaway, userHasEntry } from "@/server/data/giveaways";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Giveaway",
};

export default function GiveawayDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Giveaway" />}>
      <GiveawayDetail params={params} />
    </Suspense>
  );
}

async function GiveawayDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const giveaway = await getPublicGiveaway(id);
  if (!giveaway) {
    notFound();
  }

  const session = await getSessionProfile();
  const phase = giveawayPhase(giveaway);
  const alreadyEntered = session ? await userHasEntry(giveaway.id, session.userId) : false;
  const isHost = session?.userId === giveaway.host_id;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/giveaways" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        All giveaways
      </Link>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold text-paper">{giveaway.title}</h1>
        <StatusPill status={phase} />
      </div>
      {giveaway.sponsor ? <SponsoredBy sponsor={giveaway.sponsor} /> : null}
      {giveaway.host ? (
        <VerifiedHost
          name={giveaway.host.displayName}
          verified={giveaway.host.verified}
          showUnverifiedNote={!giveaway.sponsor}
        />
      ) : (
        <p className="mt-2 text-sm text-mist">Host name unavailable.</p>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {giveaway.photos.length === 0 ? (
          <div className="flex aspect-[4/3] items-center justify-center rounded-2xl border border-white/10 bg-navy-900 text-sm text-mist-dim sm:col-span-2">
            No prize photo
          </div>
        ) : (
          giveaway.photos.map((photo) =>
            photo.url ? (
              // Signed storage URLs expire and are not a fixed image host.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={photo.id}
                src={photo.url}
                alt=""
                className="aspect-[4/3] w-full rounded-2xl border border-white/10 object-cover"
              />
            ) : (
              <div
                key={photo.id}
                className="flex aspect-[4/3] items-center justify-center rounded-2xl border border-white/10 bg-navy-900 text-sm text-mist-dim"
              >
                Photo unavailable
              </div>
            ),
          )
        )}
      </div>

      <div className="mt-8">
        <GiveawayRules giveaway={giveaway} entryCount={giveaway.entryCount} />
      </div>

      <section className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <h2 className="text-lg font-semibold text-paper">Enter</h2>
        <div className="mt-3">
          <EntryArea
            giveawayId={giveaway.id}
            phase={phase}
            signedIn={Boolean(session)}
            isHost={isHost}
            alreadyEntered={alreadyEntered}
            startsAt={giveaway.starts_at}
            endsAt={giveaway.ends_at}
            cancellationReason={giveaway.cancellation_reason}
          />
        </div>
      </section>

      {phase === "ended" && session ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">Draw</h2>
          <div className="mt-3">
            <RunDrawForm giveawayId={giveaway.id} />
          </div>
        </section>
      ) : null}

      {phase === "drawn" && giveaway.revealed_seed && giveaway.seed_commitment && giveaway.draw_proof ? (
        <div className="mt-6">
          <VerifyDraw
            seed={giveaway.revealed_seed}
            commitment={giveaway.seed_commitment}
            proof={giveaway.draw_proof}
          />
        </div>
      ) : null}
    </div>
  );
}

function EntryArea({
  giveawayId,
  phase,
  signedIn,
  isHost,
  alreadyEntered,
  startsAt,
  endsAt,
  cancellationReason,
}: {
  giveawayId: string;
  phase: string;
  signedIn: boolean;
  isHost: boolean;
  alreadyEntered: boolean;
  startsAt: string;
  endsAt: string;
  cancellationReason: string | null;
}) {
  if (phase === "cancelled") {
    return (
      <p className="text-sm leading-6 text-mist">
        This giveaway was cancelled. {cancellationReason ? `Reason: ${cancellationReason}` : ""}
      </p>
    );
  }
  if (phase === "drawn") {
    return <p className="text-sm text-mist">The draw has run. Entries are closed.</p>;
  }
  if (phase === "scheduled") {
    return <p className="text-sm text-mist">Entries open at {formatUtc(startsAt)}.</p>;
  }
  if (phase === "ended") {
    return <p className="text-sm text-mist">Entries closed at {formatUtc(endsAt)}.</p>;
  }
  if (isHost) {
    return <p className="text-sm text-mist">Hosts cannot enter their own giveaway.</p>;
  }
  if (!signedIn) {
    return (
      <Link href={`/login?next=/giveaways/${giveawayId}`} className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Sign in to enter
      </Link>
    );
  }
  if (alreadyEntered) {
    return <p className="text-sm text-mist">You have an entry. Each account can enter once.</p>;
  }
  return <EnterGiveawayForm giveawayId={giveawayId} />;
}
