import Link from "next/link";
import { Logo } from "@/components/logo";

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
      <section className="grid items-center gap-10 lg:grid-cols-[auto,1fr]">
        <Logo priority className="h-40 w-40 sm:h-52 sm:w-52" />
        <div className="max-w-2xl space-y-5">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-electric-300">
            Development preview
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-paper sm:text-5xl">
            A marketplace foundation, still in development.
          </h1>
          <p className="text-lg leading-8 text-mist">
            PrizeSpark is being built as a marketplace. This preview lets you
            create an account, browse published listings, place a simulated bid
            in a sample auction, and — after an administrator approves you —
            publish listings, host sample giveaways, or host a sponsored giveaway
            as a verified brand. Signed-in accounts can also earn simulated Spark
            (SPK) and view it in My Wallet. Nothing on this site is
            live or legally approved, and it cannot move real money or award
            real prizes.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/auctions"
              className="inline-flex h-11 items-center rounded-full bg-electric-500 px-5 text-sm font-semibold text-navy-950 hover:bg-electric-400"
            >
              Browse auctions
            </Link>
            <Link
              href="/giveaways"
              className="inline-flex h-11 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-paper hover:border-electric-400"
            >
            Browse giveaways
          </Link>
          <Link
            href="/brands"
            className="inline-flex h-11 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-paper hover:border-electric-400"
          >
            Browse brands
          </Link>
            <Link
              href="/listings"
              className="inline-flex h-11 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-paper hover:border-electric-400"
            >
              Browse listings
            </Link>
            <Link
              href="/signup"
              className="inline-flex h-11 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-paper hover:border-electric-400"
            >
              Create account
            </Link>
          </div>
        </div>
      </section>

      <section className="mt-16 grid gap-4 md:grid-cols-2" aria-label="What this preview includes">
        <Card
          title="Auctions"
          body="A verified seller can start a sample auction on a published listing. Bids are simulated. A hidden reserve can end it with no winner."
        />
        <Card
          title="Giveaways"
          body="A verified seller can publish a sample giveaway. A verified brand hosts its own sponsored giveaway, with a Sponsored by label that stays on the page. The rules lock on publish. Entry is free, and the draw can be rechecked from a revealed seed."
        />
        <Card
          title="Brands"
          body="A brand is a separate account. An administrator approves the company name, website, and logo. Only that verified brand can publish a sponsored giveaway, and only one it hosts itself."
        />
        <Card
          title="Listings"
          body="Published listings are visible to everyone. A seller can attach a sample auction. Drafts stay private."
        />
        <Card
          title="Seller applications"
          body="A buyer can apply to sell. An administrator approves, rejects, or asks for more information before that person can publish or host."
        />
        <Card
          title="Simulated Spark"
          body="Entering a giveaway, winning one, winning an auction when the reserve is met, or getting verified can add simulated SPK to My Wallet. It has no cash value, it is not a real cryptocurrency, and it is pending legal and tokenomics approval."
        />
        <Card
          title="Activity log"
          body="Sign-ups, seller decisions, listings, bids, auction settlements, giveaway entries, draws, cancellations, simulated SPK rewards, and reward-rule changes are recorded. The log cannot be edited or deleted from the app."
        />
      </section>
    </div>
  );
}

function Card({ title, body }: { title: string; body: string }) {
  return (
    <article className="rounded-2xl border border-white/10 bg-navy-900 p-6">
      <h2 className="text-lg font-semibold text-paper">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-mist">{body}</p>
    </article>
  );
}
