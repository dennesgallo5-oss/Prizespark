# PrizeSpark — development preview

PrizeSpark is being built as a marketplace where sellers and brands will eventually list products, run auctions, and run promotions. **This repository is a development preview.** It does not sell anything, run an auction, give a prize, take a payment, or create a cryptocurrency.

The orange bar on every page says the same thing: simulated data, no real money or prizes.

## What you can do in this preview

- Create an account with an email and a password
- Sign in and sign out
- Browse published listings without an account
- As a buyer: apply to sell, see the status, and update the application when an administrator asks for more information
- As an administrator: review applications, approve them, reject them with a reason, or ask for more information. You cannot review your own application. Approval makes that person a seller, and the decision is written to the activity log
- As a seller: create a listing, save it as a draft, add photos, publish it, and take it down again
- If you are an administrator: see the list of people, change someone’s role, and read the activity log

A person cannot change their own role. The database rejects that, even if someone tampers with the page. An administrator changes roles through the website, and that change is written to the activity log in the same step. Publishing is also rejected by the database unless the account’s role is seller.

The activity log records sign-ups, role changes, application decisions, and listing publish or unpublish. Rows can be added. They cannot be edited or deleted, including by an administrator. Each row stores a fingerprint of the previous row (a hash chain) so a quiet edit can be spotted. The admin page says whether that chain is intact.

Listings have a title, description, category, condition, and photos. They do not have a price.

## What is not built

These later ideas are **not** in this preview, and the site does not claim they are live or legally approved:

- Auctions
- Prize campaigns and brand campaigns
- A Spark (SPK) wallet or any token. A planning note mentions Polygon and a maximum of 10,000,000,000 SPK. That token does not exist here.
- Admin settings for a seller commission
- SparkPool
- A test network token
- A real identity check. Seller approval is a person reading the text that was typed into the form. Do not upload identity documents.

## What was tested

These checks were run on a local Supabase stack (Postgres, Auth, Storage, and the API) and the Next.js production build. All of them passed:

- **29 automated tests, 0 failures.** They cover the phase 1 checks (sign-up, sign-in, a wrong password, sign-out, and the original database rules) and the new ones: an unverified buyer cannot create or publish a listing; a seller who is changed back to a buyer cannot publish; a seller cannot edit another seller’s listing; only an administrator can approve or reject; a reason is required to reject or to ask for more information; a direct edit cannot approve an application; a person cannot approve their own application; an applicant can update and resubmit only after more information was requested; approval sets the role to seller and that person can then publish; anonymous visitors and buyers see only published listings; text files, PDFs, and photos over 5 MB are rejected; a seller cannot upload into another seller’s folder; draft photos are not visible to visitors; every decision and publish or unpublish is in the activity log; and the hash chain stays intact.
- **Lint** (`npm run lint`) passed.
- **Typecheck** (`npm run typecheck`) passed.
- **Production build** (`npm run build`) passed.
- **In the browser**, against the running production site and the fake local accounts: the home page shows the orange preview notice and the logo. The listings page shows the navy desk lamp and the orange tote, and does not show the draft board game. There is no price and no buy button. The lamp page says the item is not for sale, and the sample photos show as flat color blocks. At a 390-pixel-wide window the two listings stack, the preview bar wraps, and the titles stay visible. Ada submitted an application and saw “Pending review,” with no way to edit it. Casey saw Ada and Riley in the review queue, asked Riley for more information, and left Ada pending. Riley saw that note, updated the description, and resubmitted; the status returned to pending. Ben’s page shows two published listings and the draft board game. The draft edit page has Save draft, Publish, and a photos section. The draft was not published.

The four route checks are skipped if the website is not already running. Start it, then run `BASE_URL=http://127.0.0.1:3000 npm test` to include them. That is how the 29 passing tests above were counted. Without the site running, 25 tests pass and 4 are skipped.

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

Sign in as Casey to open the Admin page. Sign in as Ben to edit listings. These are not real people. The sample listings are not for sale.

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
3. Storage is created by the second file (a private `listing-photos` bucket, images only, 5 MB each).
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
- A verified seller is an account whose role is seller. Approving an application sets that role. The local seed script still creates Ben as a seller directly, the same way it creates the administrator. An administrator can also change a role from the people list. That older control is still there.
- One application per person. A rejected application cannot be sent again. The person can edit and resubmit only when an administrator asked for more information.
- Contact information is one text box (an email, a phone number, or both). No identity documents are collected.
- Categories are Electronics, Home, Fashion, Sports, Collectibles, and Other. Condition is New, Like new, Good, Fair, or Poor.
- Photos are JPEG, PNG, WEBP, or GIF, up to 5 MB each, and up to 4 per listing. Save the listing first, then add photos. A seller can remove a photo while editing. They cannot delete the whole listing; they unpublish it.
- The public listing page does not show the seller’s name or email. Buyers cannot read other people’s accounts, and this preview does not add a public seller profile.
- Visitors and buyers see published listings only. Drafts, including their photos, stay private.
- Editing the words on a published listing does not add an activity-log row. Publishing and unpublishing do.
- If an administrator later changes a seller back to a buyer, listings that were already published stay published, but that person cannot edit or publish.
- Approving an application does not turn an administrator into a seller. Rejecting one still can be recorded.
- Administrators do not apply to sell. They review applications.
- Deleting an account removes the listing rows. The photo file in storage is removed when someone uses Remove on the listing page. It is not erased by deleting the account. The file is no longer linked to a public page.
- Local email confirmation is off. A hosted project should turn it on.
- The activity log keeps rows even if an account is later deleted. The history is not rewritten.
- An administrator cannot remove the last administrator, so the admin page cannot be locked with nobody left who can open it.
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
- Listing photos are limited to image types and 5 MB. That is a file check, not a malware scan.

## How the code is organized

- `app/` — pages (home, listings, sign in, create account, your account, apply to sell, seller listings, admin)
- `components/` — shared pieces such as the header, footer, forms, and listing cards
- `server/` — sign-in actions, listing actions, and the reads. These run on the server.
- `lib/supabase/` — the connection to Supabase. The browser never receives the service role key.
- `supabase/migrations/` — the database tables, role rules, activity log, and photo storage rules
- `scripts/seed.mjs` — fake local accounts, one pending application, and sample listings
- `tests/` — automated checks for sign-in, database rules, listings, photos, and the public pages
