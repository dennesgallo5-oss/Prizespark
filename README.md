# PrizeSpark — development preview

PrizeSpark is being built as a marketplace where sellers and brands will eventually list products, run auctions, and run promotions. **This repository is a development preview.** It does not sell anything, run an auction, give a prize, take a payment, or create a cryptocurrency.

The orange bar on every page says the same thing: simulated data, no real money or prizes.

## What you can do in this preview

- Create an account with an email and a password
- Sign in and sign out
- Browse published listings and published giveaways without an account
- As a buyer: apply to sell, see the status, and update the application when an administrator asks for more information. Enter a published giveaway once, for free, while it is open
- As an administrator: review applications, approve them, reject them with a reason, or ask for more information. You cannot review your own application. Approval makes that person a seller, and the decision is written to the activity log. You can also remove seller status. That removal is written to the log. You can read every giveaway, run a draw after it ends, or cancel one with a reason. You cannot pick the winner or edit entries
- As a seller: create a listing, save it as a draft, add photos, publish it, and take it down again. You can also host a sample giveaway: save a draft, add prize photos, and publish it. Publishing locks the rules

A person cannot change their own role. The database rejects that, even if someone tampers with the page. The only way to become a seller in the app is an approved application. An administrator can still set someone back to buyer, and that change is written to the activity log in the same step. Publishing a listing or a giveaway is rejected by the database unless the account’s role is seller.

The activity log records sign-ups, role changes, application decisions, listing publish or unpublish, giveaway publish, entries, draws, and cancellations. Rows can be added. They cannot be edited or deleted, including by an administrator. Each row stores a fingerprint of the previous row (a hash chain) so a quiet edit can be spotted. The admin page says whether that chain is intact.

Listings have a title, description, category, condition, and photos. They do not have a price. Giveaways have a prize description, photos, start and end times, eligibility, an optional entry limit, a winner count, and cancellation rules. Entry is free. There is no payment.

## What is not built

These later ideas are **not** in this preview, and the site does not claim they are live or legally approved:

- Auctions
- A real prize promotion. The giveaways in this preview use fake prizes and say so on the page
- A Spark (SPK) wallet or any token. A planning note mentions Polygon and a maximum of 10,000,000,000 SPK. That token does not exist here.
- Admin settings for a seller commission
- SparkPool
- A test network token
- A real identity check. Seller approval is a person reading the text that was typed into the form. Do not upload identity documents.

## What was tested

These checks were run on a local Supabase stack (Postgres, Auth, Storage, and the API) and the Next.js production build. All of them passed:

- **39 automated tests, 0 failures.** They cover the earlier sign-in, role, application, and listing checks, and the giveaway checks: only a verified seller can publish; published rules cannot be changed by the host, an administrator, or the database owner; one entry per account; no entry before the start, after the end, or over the limit; the host cannot enter; the secret seed is not readable by a visitor, a buyer, the host, an administrator, or the service key before the draw; the draw runs only after the end and only once; recomputing from the revealed seed and the entry list produces the same winners; an administrator cannot change winners or entries; a cancellation stores a reason and keeps the entries; the activity-log chain stays intact; and the old “change role” control is gone. The same run includes the public page checks.
- **Lint** (`npm run lint`) passed.
- **Typecheck** (`npm run typecheck`) passed.
- **Production build** (`npm run build`) passed.
- **In the browser**, against the running production site and the fake local accounts: the home page shows the orange preview notice, the logo, and the giveaways section, and it still says nothing on the site is live or legally approved. The giveaways page, at a 390-pixel-wide window, stacks the orange notebook and the navy mug, wraps the preview bar, and shows the extra notice that these are not real prizes and this is not a legally approved promotion. The navy mug page shows the host name, a verified-host badge, the prize photo, the full rules, the entry count, and the seed fingerprint before the enter link. Ada, already entered, sees that she has one entry and is not offered a second one. On the ended notebook, Ada pressed “Run the draw.” The page then showed the revealed seed, the same fingerprint, the entry list, and Riley as the winner, with a written explanation of how to recheck it. Ben’s edit page for the mug says the rules and photos are locked. Casey’s admin page has no role dropdown. Ben’s row has “Remove seller status,” and that button was not pressed. The admin giveaway list is a table with no control for editing winners or entries.

The five route checks are skipped if the website is not already running. Start it, then run `BASE_URL=http://127.0.0.1:3000 npm test` to include them. That is how the 39 passing tests above were counted. Without the site running, 34 tests pass and 5 are skipped.

## How to run it on your computer

You need three free tools:

1. [Node.js](https://nodejs.org) 22 or newer
2. [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine)
3. The [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)

Then, in this folder:

```bash
npm install
supabase start
npm run env:local
npm run seed
npm run dev
```

Open http://127.0.0.1:3000

If you already started this project before listings existed, stop the old stack and reset the local database so the new tables and photo storage are created. This deletes the fake local data and recreates it:

```bash
supabase stop
supabase start
supabase db reset
npm run env:local
npm run seed
```

`npm run env:local` writes `.env.local` from the local Supabase stack. That file stays on your computer. Do not commit it and do not paste it into a chat.

`npm run seed` creates four **fake** accounts that only work on your computer. The script refuses to run if the database is not on this machine. The password for every fake account is:

`LocalPreview-Only-1`

| Email | Role | Also included |
| --- | --- | --- |
| ada.buyer@example.test | Buyer | No application yet |
| ben.seller@example.test | Seller | Two published listings and one draft |
| casey.admin@example.test | Administrator | Can review applications |
| riley.applicant@example.test | Buyer | A pending seller application |

Ben also hosts two sample giveaways. One is open. One has ended and is ready for the draw. Ada and Riley each have one entry in both. Sign in as Casey to open the Admin page. Sign in as Ben to edit listings and giveaways. These are not real people. The sample listings are not for sale, and the sample giveaways are not real prizes.

To run the automated checks yourself, with the local stack already started:

```bash
npm run lint
npm run typecheck
npm run build
npm start
BASE_URL=http://127.0.0.1:3000 npm test
```

## How to use a free Supabase project on the internet

Do this only when you want the preview somewhere other than your own computer. Still do not take real money or offer real prizes.

1. Create a free project at [supabase.com](https://supabase.com).
2. In the Supabase dashboard, open the SQL editor and run these files **in order**:
   - `supabase/migrations/20251125120000_foundation.sql`
   - `supabase/migrations/20251130120000_marketplace.sql`
   - `supabase/migrations/20251130200000_giveaways.sql`
3. Storage is created by the later files (private `listing-photos` and `giveaway-photos` buckets, images only, 5 MB each).
4. In Project Settings → API, copy the project URL and the **anon** key.
5. On the computer or host that runs the website, create `.env.local` (or the host’s secret settings) using `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL` — the project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — the anon key
6. Turn **on** email confirmation (Authentication → Providers → Email) before anyone other than you creates an account. Local development leaves it off so you can sign in immediately. The site tells the person to confirm their email when that setting is on.
7. Make your own account an administrator. Sign up on the site first, then run this once in the Supabase SQL editor. Change the email to yours.

```sql
do $$
declare
  target uuid;
  target_email text := 'you@example.com';
begin
  select id into target from public.profiles where email = target_email;
  if target is null then
    raise exception 'No account found for %', target_email;
  end if;

  perform set_config('prizespark.allow_role_change', '1', true);
  update public.profiles set role = 'admin' where id = target;
  perform set_config('prizespark.allow_role_change', '0', true);

  perform public.write_audit_event(
    target,
    'role.change',
    'profile',
    target::text,
    jsonb_build_object('role', 'buyer', 'email', target_email),
    jsonb_build_object('role', 'admin', 'email', target_email, 'via', 'sql-editor')
  );
end $$;
```

The **service role** key is a master key. The website pages do not use it. The seed script uses it only for the local stack, and it will not seed a remote project. If a host needs that key later, put it in the host’s secret settings. Never put it in the browser, in git, or on a public page.

The anon key is meant to be public. It is safe only because the database rules (row level security) decide what each person can read. Do not turn row level security off.

`DATABASE_URL` is the direct database password string. It is only needed for the local seed script. Do not publish it.

## Assumptions

- Email and password are the only way to sign in.
- A new account is always a buyer. The first administrator is created by the local seed script, or by the SQL snippet above. There is no “make me an admin” button.
- A verified seller is an account whose role is seller. Approving an application is the only way the website grants that role. The local seed script still creates Ben as a seller directly, the same way it creates the administrator, because those accounts exist only on your computer. The old people-list control that could set any role is gone. An administrator can remove seller status, and that change is logged. This preview still allows only one application per person, so removing seller status does not open a new application.
- One application per person. A rejected application cannot be sent again. The person can edit and resubmit only when an administrator asked for more information.
- Contact information is one text box (an email, a phone number, or both). No identity documents are collected.
- Categories are Electronics, Home, Fashion, Sports, Collectibles, and Other. Condition is New, Like new, Good, Fair, or Poor.
- Photos are JPEG, PNG, WEBP, or GIF, up to 5 MB each, and up to 4 per listing. Save the listing first, then add photos. A seller can remove a photo while editing. They cannot delete the whole listing; they unpublish it.
- The public listing page does not show the seller’s name or email. A giveaway page does show the host’s display name and a verified-host badge when that account’s role is currently seller. It does not show the host’s email.
- Visitors and buyers see published listings only. Drafts, including their photos, stay private.
- Editing the words on a published listing does not add an activity-log row. Publishing and unpublishing do.
- If an administrator later changes a seller back to a buyer, listings that were already published stay published, but that person cannot edit or publish.
- Approving an application does not turn an administrator into a seller. Rejecting one still can be recorded.
- Administrators do not apply to sell. They review applications.
- Deleting an account removes the listing rows. The photo file in storage is removed when someone uses Remove on the listing page. It is not erased by deleting the account. The file is no longer linked to a public page.
- Local email confirmation is off. A hosted project should turn it on.
- The activity log keeps rows even if an account is later deleted. The history is not rewritten.
- An administrator cannot remove the last administrator, so the admin page cannot be locked with nobody left who can open it.
- Giveaway times are UTC. An entry is accepted from the start instant up to, but not including, the end instant. The draw can run at the end instant.
- The only winner method in this preview is a random draw. The host chooses how many winners (1 to 100) before publishing. If a maximum number of entries is set, it must be at least that winner count. Leaving the maximum blank means there is no cap.
- Publishing creates a 32-byte secret inside the database and shows only its SHA-256 fingerprint. The seed text is 64 lowercase hex characters. The fingerprint is the hash of that text, not of the raw bytes. Entries are ordered by time, oldest first, then by id. Winners are picked one place at a time from the ids still remaining. The message is `prizespark-draw-v1`, a line break, the seed, a line break, the place number, a line break, and the remaining ids separated by commas. The next winner is the position given by the first 8 bytes of the SHA-256 of that message, read as one number, remainder when divided by how many ids remain. `scripts/verify-draw.mjs` repeats that arithmetic.
- If nobody entered, the draw still reveals the seed and records no winners.
- Any signed-in person can press “Run the draw” after the end time. The database computes the result. The host and administrators cannot type a winner. The draw does not run by itself on a timer.
- A host or an administrator can cancel a published giveaway before the draw, and must type a reason. The site stores that reason. It does not try to judge whether the reason matches the free-text rules. Entries are kept.
- Prize photos use the same limits as listing photos: JPEG, PNG, WEBP, or GIF, up to 4 photos, 5 MB each. They cannot be added or removed after publish.
- The logo file at `public/brand/prizespark-logo.png` is the mark used by the header, the home page, and the browser icon.

## Security and compliance — please read

This is not legal advice.

- No lawyer has reviewed prize promotions, sweepstakes, auctions, or tokens. Do not run a real promotion, take real money, or offer a real prize with this preview.
- The Spark token is not implemented. Do not describe it to anyone as a live coin.
- Seller approval here is a person reading test text. It is not a background check and it does not verify a real business.
- The service role key bypasses normal database rules. Treat it like a password to the whole database.
- Administrators cannot edit or delete the activity log through the app. Database triggers also reject updates and deletes while those triggers are on, including for the database owner. Someone with full access to the Supabase project can still turn triggers off. Limit who has that access. The hash check shows if a row was changed anyway.
- The hash chain is a practical tamper check, not a courtroom-grade audit system.
- Fake seed passwords are for your own computer only. Do not reuse them anywhere else.
- This repository is public. Do not commit `.env.local` or any real key. `.env.example` has placeholders only.
- The site asks search engines not to list the preview. That is a request, not a lock.
- Supabase has basic rate limits. This preview does not add its own.
- Listing photos and prize photos are limited to image types and 5 MB. That is a file check, not a malware scan.
- The giveaway seed is hidden from the API until the draw. Someone who can turn off database rules on the Supabase project could still read it. Limit who has that access.

## How the code is organized

- `app/` — pages (home, listings, giveaways, sign in, create account, your account, your entries, apply to sell, seller tools, admin)
- `components/` — shared pieces such as the header, footer, forms, listing cards, and giveaway rules
- `server/` — sign-in actions, listing actions, giveaway actions, and the reads. These run on the server.
- `lib/supabase/` — the connection to Supabase. The browser never receives the service role key.
- `lib/draw-algorithm.mjs` — the same draw arithmetic the database uses, so a check can recompute the winners
- `supabase/migrations/` — the database tables, role rules, activity log, photo storage, and giveaway locks
- `scripts/seed.mjs` — fake local accounts, one pending application, sample listings, and two sample giveaways
- `scripts/verify-draw.mjs` — recomputes a draw from a revealed seed and the entry ids
- `tests/` — automated checks for sign-in, database rules, listings, photos, giveaways, and the public pages
