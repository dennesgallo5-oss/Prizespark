# PrizeSpark — development preview

PrizeSpark is being built as a marketplace where sellers and brands will eventually list products, run auctions, and run promotions. **This repository is a development preview.** It does not sell anything, take a payment, give a prize, or create a cryptocurrency. The auctions in this preview use simulated bids only.

The orange bar on every page says the same thing: simulated data, no real money or prizes.

## What you can do in this preview

- Create an account with an email and a password
- Sign in and sign out
- Browse published listings and published giveaways without an account
- As a buyer: apply to sell, or apply as a brand. See the status. A seller application can be updated when an administrator asks for more information. A brand application cannot be edited after it is sent. Enter a published giveaway once, for free, while it is open. Place a simulated bid on an auction that is still open
- As an administrator: review seller applications and brand applications. For a seller application you can approve, reject with a reason, or ask for more information. For a brand application you can only approve, or reject with a reason. You cannot review your own application. Approval makes that person a seller or a brand, and the decision is written to the activity log. You can also remove seller status or brand status. That removal is written to the log. You can read every giveaway, run a draw after it ends, or cancel one with a reason. You cannot pick the winner or edit entries. You can read auctions, but you cannot change a bid or choose a winner. The brands list is read-only. On Rewards and supply you can change the four simulated SPK reward amounts or turn a reward off. You cannot edit or delete a ledger row. On Commission you can see and change the seller commission percentage, from 0% to 50%. That change is written to the activity log and does not change auctions already created or commission records already written. You can read the commission records. You cannot edit or delete them
- As a seller: create a listing, save it as a draft, add photos, publish it, and take it down again. You can turn one of your published listings into a sample auction. The auction form shows the seller commission percentage that will lock in when the auction is created. On Earnings you can see simulated totals and each completed sale. You can also host a sample giveaway: save a draft, add prize photos, and publish it. Publishing a giveaway locks the rules. An auction’s terms lock when the first bid is placed. The commission percentage locks when the auction is created, even before the first bid. A seller cannot put a brand name on a giveaway
- As a brand: host a sponsored giveaway yourself. The page always says “Sponsored by” with your company name and logo. You cannot take that label off, and you cannot sponsor someone else’s giveaway
- As anyone who is signed in: open My Wallet. The balance is simulated Spark (SPK). A small SPK pill in the top bar links there. You can earn it and look at the history. You cannot send it to someone else, buy it, sell it, or cash it out

A person cannot change their own role. The database rejects that, even if someone tampers with the page. The only way to become a seller in the app is an approved seller application. The only way to become a brand is an approved brand application. An administrator can set a seller or a brand back to buyer, and that change is written to the activity log in the same step. Publishing a listing is rejected by the database unless the account’s role is seller. A seller can publish an ordinary giveaway. A verified brand can publish a sponsored giveaway that it hosts itself. Anyone else is rejected, including a pending, rejected, or removed brand.

The activity log records sign-ups, role changes, seller and brand application decisions, brand removal, listing publish or unpublish, auction bids, auction settlements, giveaway publish, sponsored giveaway creation, entries, draws, cancellations, simulated SPK rewards, reward-rule changes, seller commission rate changes, and simulated commission records. Rows can be added. They cannot be edited or deleted, including by an administrator. Each row stores a fingerprint of the previous row (a hash chain) so a quiet edit can be spotted. The admin page says whether that chain is intact.

Simulated SPK is a separate ledger. A person’s balance is the sum of their rows. There is no balance number that can be typed over. Rows can be added. They cannot be edited or deleted, including by an administrator. The same giveaway entry, giveaway win, auction win, or verification cannot pay twice. The total of every row on the ledger cannot pass 10,000,000,000. That number is a simulated test supply, pending final tokenomics approval. It is not a live coin and it is not cash.

Listings have a title, description, category, condition, and photos. They do not have a price. A sample auction can be attached to a published listing. Its bids are simulated dollars. Buyers pay $0 in PrizeSpark platform fees. If an auction sells, a simulated seller commission is recorded from the rate that was locked when the auction was created. Giveaways have a prize description, photos, start and end times, eligibility, an optional entry limit, a winner count, and cancellation rules. Entry is free. A giveaway does not create a commission record. There is no real payment and no payout.

## What is not built

These later ideas are **not** in this preview, and the site does not claim they are live or legally approved:

- A real auction or a real payment. The auctions in this preview use simulated bids, mark a winner, and record a simulated seller commission. They do not take a payment or send a payout
- A real prize promotion. The giveaways in this preview use fake prizes and say so on the page
- A real Spark token, a blockchain, or a way to buy, sell, transfer, or cash out SPK. The wallet in this preview is simulated test tokens only
- SparkPool
- A deployed test-network token. Draft Amoy contract code lives in `contracts/`, but nothing has been deployed, and the website wallet is not connected to a contract
- A real identity check. Seller approval is a person reading the text that was typed into the form. Do not upload identity documents.

## What was tested

These checks were run on a local Supabase stack (Postgres, Auth, Storage, and the API) and the Next.js production build. All of them passed:

- **84 automated app tests, 0 failures.** They cover the earlier sign-in, role, application, listing, giveaway, auction, brand, simulated SPK, and seller commission checks, plus a new check that a brand application can only be approved or rejected. Seller applications can still ask for more information. The same run includes the public page checks.
- **9 contract tests, 0 failures** (`npm run test:contracts`). They check the Spark name, symbol, decimals, and 10,000,000,000 supply; that mint, burn, pause, and owner functions are not exposed; that the draft allocation sums exactly and each bucket receives the right amount; that vesting releases nothing before the cliff and the expected amounts after the cliff, midway, and at the end; and that the deploy guard rejects every chain except Amoy `80002`.
- **Lint** (`npm run lint`) passed.
- **Typecheck** (`npm run typecheck`) passed. The production build also runs the type checker.
- **Production build** (`npm run build`) passed.
- **In the browser**, against the running production site and the fake local accounts: Casey’s Brands review tab shows Quinn Pending Goods with Approve and Reject only. There is no “Ask for more information” button. The Sellers tab still shows Approve, Ask for more information, and Reject for Riley Sample Shop. Both screens were checked at desktop width and at a 390-pixel-wide phone window.

The seven route checks are skipped if the website is not already running. Start it, then run `BASE_URL=http://127.0.0.1:3000 npm test` to include them. That is how the 84 passing app tests above were counted. Without the site running, 77 tests pass and 7 are skipped.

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
| ada.buyer@example.test | Buyer | No application yet. Has sample bids |
| ben.seller@example.test | Seller | Four published listings, one draft, and three sample auctions |
| casey.admin@example.test | Administrator | Can review applications. Auction view is read-only |
| riley.applicant@example.test | Buyer | A pending seller application. Has sample bids |
| morgan.brand@example.test | Brand | Brightline Test Co. at https://brightline.example.test. One live sponsored giveaway and one drawn sponsored giveaway |
| quinn.applicant@example.test | Buyer | A pending brand application for Quinn Pending Goods |

Ben also hosts two sample giveaways. One is open. One has ended and is ready for the draw. Ada and Riley each have one entry in both. The sample auctions are the navy desk lamp (still open, reserve not met), the orange tote (ended, reserve met, Ada marked as the winner), and the blue headphones (ended, reserve not met, no winner). The orange tote has one simulated commission record: an $18.00 winning bid, a locked 5% rate, $0.90 of platform commission, $17.10 of simulated seller net, and a $0 buyer fee. The headphones auction has no commission record. The desk lamp has none yet, because it has not been settled. The white kettle has no auction yet. Morgan hosts two sponsored giveaways for Brightline Test Co. One is open. One has been drawn. The seed writes simulated SPK for those entries, for Ada’s auction win, for the drawn giveaway’s winner, and for Ben and Morgan being verified. Sign in as Ada or Riley and open My Wallet. Sign in as Casey and open Rewards and supply. Sign in as Ben to edit listings and giveaways. Sign in as Morgan to see the sponsored giveaways. These are not real people or real companies. The sample listings are not for sale, the bids are simulated, the sample giveaways are not real prizes, and the SPK is not a real cryptocurrency.

To run the automated checks yourself, with the local stack already started:

```bash
npm run lint
npm run typecheck
npm run build
npm start
BASE_URL=http://127.0.0.1:3000 npm test
npm ci --prefix contracts
npm run test:contracts
```

The contract tests do not deploy to Amoy. They run on a local Hardhat chain.

## How to use a free Supabase project on the internet

Do this only when you want the preview somewhere other than your own computer. Still do not take real money or offer real prizes.

1. Create a free project at [supabase.com](https://supabase.com).
2. In the Supabase dashboard, open the SQL editor and run these files **in order**:
   - `supabase/migrations/20251125120000_foundation.sql`
   - `supabase/migrations/20251130120000_marketplace.sql`
   - `supabase/migrations/20251130200000_giveaways.sql`
   - `supabase/migrations/20251201120000_auctions.sql`
   - `supabase/migrations/20251201180000_brands.sql`
   - `supabase/migrations/20251202120000_spk_wallet.sql`
   - `supabase/migrations/20251203120000_commission.sql`
   - `supabase/migrations/20261229120000_brand_review_approve_reject.sql`
3. Storage is created by the later files (private `listing-photos`, `giveaway-photos`, and `brand-logos` buckets, images only, 5 MB each).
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
- A brand is a fourth role, separate from buyer, seller, and administrator. One account cannot be both a seller and a brand. Approving a brand application is the only way the website grants that role. The local seed script creates Morgan the same way it creates Ben, through the approval function, and only on this computer.
- A buyer may send both a seller application and a brand application. Approving one succeeds only while the account is still a buyer, so the other application then stays pending and cannot be approved. An administrator account cannot be approved as a brand.
- A brand application is one per person. A rejected application cannot be sent again. After it is sent, the applicant cannot edit the company name or website. A logo can still be added once if the pending application has none. An administrator can approve it, or reject it with a reason. Approval also requires a logo.
- A removed brand’s public page stays up, without the verified badge, so old campaigns still have a home. The brand drops off the public brands list. Already published campaigns stay published, and the Sponsored by label stays. The person cannot publish another one.
- A sponsored giveaway is an ordinary giveaway whose host is that verified brand. The database sets the sponsor link. A seller’s giveaway has no sponsor. The link cannot be changed after the giveaway is created.
- The Sponsored by label is shown on the giveaway page, on giveaway cards, and in the other giveaway lists. It is not a switch the brand can turn off.
- One seller application per person. A rejected seller application cannot be sent again. The person can edit and resubmit a seller application only when an administrator asked for more information. Brand applications do not use that more-information step.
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
- A verified seller can start one auction on each of their own published listings. Drafts cannot be auctioned. A second auction on the same listing is rejected.
- Money is simulated and stored as cents. A starting bid, a minimum raise, and an optional reserve are whole cents from $0.01 to $1,000,000.00. If a reserve is set, it must be at least the starting bid. A bid that equals the reserve meets it.
- Buyers see the starting bid, the minimum raise, the end time, whether a reserve exists, and whether it has been met. They never see the reserve amount. The amount is not written to the activity log. Bid history shows the bidder’s display name at the time of the bid, not their email.
- The first bid can equal the starting bid. Every later bid must be at least the current high bid plus the minimum raise. Bids cannot be taken back. Any signed-in person except the seller of that auction can bid, including another seller or an administrator. A simulated bid is not taken from the SPK wallet, and the wallet cannot pay for a bid.
- The end time is UTC. A bid is rejected at the end instant. Settlement is allowed at that instant. The end must be at least one minute away when the auction is created, and no more than a year away. Before the first bid, the seller can still change the terms. After the first bid, the database rejects changes to the starting bid, the minimum raise, the end time, and the reserve, including from an administrator and from the database owner.
- Any signed-in person can press “Settle auction” after the end time. The database picks the result. The highest bid wins only if there is no reserve or the reserve has been met. If the reserve is not met, the result is “reserve not met” and there is no winner. If nobody bid and there is no reserve, the result is “no bids.” Settlement runs once. It does not take a real payment. When the result is won, the same step writes one simulated commission record. Otherwise it writes none.
- A published listing cannot be taken down while its auction is still open. After settlement, the seller can unpublish it.
- The local seed script can move an auction’s end time, and the time on a sample bid, so the finished samples do not show a bid after they closed. It cannot change a bid amount. The website cannot do that. The script still refuses to run unless the database is on this computer.
- Editing auction terms before the first bid is not added to the activity log. Creating the auction, each bid, and the settlement are.
- Simulated SPK uses four rewards: 10 for entering a giveaway, 100 for winning a giveaway, 50 for winning an auction when the reserve is met, and 250 for getting verified as a seller or a brand. An administrator can change those amounts or turn one off. The change applies only to rewards earned after that. Older ledger rows stay as they were. A reward of zero, or a reward that is turned off, writes no row.
- Entering a giveaway, winning one, winning an auction when the reserve is met, and approving a seller or brand application each write the reward in the same step as the action. If the reserve is not met, or nobody won, no auction reward is written. Running the same action again does not pay again.
- One verification reward is tied to one approved application. Seller approval and brand approval are separate. Ben is made a seller directly by the local seed script, so that script writes his verification reward once, using his account id as the source. Running the seed again does not pay him twice.
- The wallet page shows only the signed-in person’s rows, including when that person is an administrator. The Rewards and supply page is where an administrator reads recent rows for everyone. Visitors who are not signed in cannot open a wallet.
- If a reward would push the total past 10,000,000,000 simulated SPK, the entry, draw, settlement, or approval is cancelled together with the reward. Nothing is half-saved.
- Wallet times are shown in UTC. SPK amounts are whole numbers. There is no transfer, purchase, or cash-out.
- The seller commission starts at 5% (500 basis points). An administrator can set it from 0% to 50%, in steps of 0.01 percentage point. The Commission page asks for a confirmation before it saves. The database still allows only an administrator to change the rate, and it writes the old rate, the new rate, and that admin account to the activity log. Saving the same rate again does not add a log row.
- The rate locks onto an auction when the auction is created, including before the first bid. Changing the platform rate later does not change that auction, and it does not change a commission record already written.
- Commission is rounded half-up to the nearest cent. Take the winning bid in cents, multiply by the locked basis points, add 5,000, and divide by 10,000, dropping the remainder. Half a cent rounds up. The simulated seller net is the winning bid minus that commission. The buyer’s platform fee is always $0, and the database rejects any other buyer fee.
- A commission record is written only when settlement marks the auction won. An auction that ends with the reserve not met, or with no bids, writes none. A giveaway writes none. One auction can have only one record. Records can be added. They cannot be edited or deleted, including by an administrator.
- A seller can read only their own commission records. A buyer and a visitor cannot read them. An administrator can read all of them.
- Auctions that already existed when this was added are treated as locked at 5%. The local seed script writes the commission record for the sample auction that sold, and checks that the sample whose reserve was not met has none.
- A commission record cannot be deleted, so the auction it belongs to cannot be deleted while that lock stays on. These amounts are simulated. Nothing is charged and nothing is paid out.

## Security and compliance — please read

This is not legal advice.

- No lawyer has reviewed prize promotions, sweepstakes, auctions, or tokens. Do not run a real promotion, take real money, or offer a real prize with this preview.
- The Spark balance in this preview is simulated test tokens. Do not describe it to anyone as a live coin, as cash, or as legally approved. The 10,000,000,000 cap is a test ceiling, pending final tokenomics approval.
- Draft Spark contract code for Polygon Amoy testnet is in `contracts/`. It has not been deployed. It is not connected to the website wallet. `docs/TOKENOMICS.md` is a draft for testnet only, not legal or financial approval, and it has no cash value.
- Seller approval here is a person reading test text. It is not a background check and it does not verify a real business.
- The service role key bypasses normal database rules. Treat it like a password to the whole database.
- Administrators cannot edit or delete the activity log through the app. Database triggers also reject updates and deletes while those triggers are on, including for the database owner. Someone with full access to the Supabase project can still turn triggers off. Limit who has that access. The hash check shows if a row was changed anyway. The simulated SPK ledger has the same kind of lock: rows can be added, and triggers reject edits and deletes while they stay on.
- The hash chain is a practical tamper check, not a courtroom-grade audit system.
- Fake seed passwords are for your own computer only. Do not reuse them anywhere else.
- This repository is public. Do not commit `.env.local` or any real key. `.env.example` has placeholders only.
- The site asks search engines not to list the preview. That is a request, not a lock.
- Supabase has basic rate limits. This preview does not add its own.
- Listing photos and prize photos are limited to image types and 5 MB. That is a file check, not a malware scan.
- The giveaway seed is hidden from the API until the draw. Someone who can turn off database rules on the Supabase project could still read it. Limit who has that access.
- The auction reserve amount is hidden from the API except for the seller who set it. An administrator using the website cannot read it. Someone with full access to the Supabase project could still read the table. Limit who has that access. The public page shows only whether a reserve exists and whether it has been met.

## How the code is organized

- `app/` — pages (home, listings, auctions, giveaways, brands, sign in, create account, your account, My Wallet, your bids, your entries, apply to sell, apply as a brand, seller tools, seller earnings, admin, rewards and supply, commission)
- `components/` — shared pieces such as the header, the SPK balance pill, footer, forms, listing cards, auction terms, the buyer-fee note, the seller commission notice, earnings totals, giveaway rules, and the Sponsored by label
- `server/` — sign-in actions, listing actions, auction actions, giveaway actions, brand actions, reward-rule actions, commission actions, and the reads. These run on the server.
- `lib/supabase/` — the connection to Supabase. The browser never receives the service role key.
- `lib/draw-algorithm.mjs` — the same draw arithmetic the database uses, so a check can recompute the winners
- `lib/money.ts` — turns simulated cents into a dollar amount for the page
- `supabase/migrations/` — the database tables, role rules, activity log, photo storage, giveaway locks, auction locks, brand rules, the simulated SPK ledger, the seller commission rules, and the brand-review approve-or-reject change
- `contracts/` — draft Spark ERC-20 and vesting contracts for Polygon Amoy testnet only. Separate from the website. Not deployed in this change
- `docs/TOKENOMICS.md` — draft testnet allocation. Not legal or financial approval
- `scripts/seed.mjs` — fake local accounts, one pending seller application, one pending brand application, sample listings, three sample auctions, two sample giveaways, two sponsored giveaways, and the simulated SPK those samples earn
- `scripts/verify-draw.mjs` — recomputes a draw from a revealed seed and the entry ids
- `tests/` — automated checks for sign-in, database rules, listings, photos, giveaways, auctions, brands, and the public pages
