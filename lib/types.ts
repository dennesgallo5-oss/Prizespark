export const ROLES = ["buyer", "seller", "admin", "brand"] as const;

export type UserRole = (typeof ROLES)[number];

export type Profile = {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
};

export type AuditEvent = {
  id: string;
  chain_position: number;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  created_at: string;
  prev_hash: string;
  row_hash: string;
};

export type AuditChainStatus = {
  is_valid: boolean;
  checked_count: number;
  first_broken_id: string | null;
};

export type AuthFormState = {
  error?: string;
  message?: string;
  fieldErrors?: {
    email?: string;
    password?: string;
    displayName?: string;
  };
};

export type FormState = {
  error?: string;
  message?: string;
  fieldErrors?: Partial<Record<string, string>>;
};

export const LISTING_CATEGORIES = [
  { value: "electronics", label: "Electronics" },
  { value: "home", label: "Home" },
  { value: "fashion", label: "Fashion" },
  { value: "sports", label: "Sports" },
  { value: "collectibles", label: "Collectibles" },
  { value: "other", label: "Other" },
] as const;

export const LISTING_CONDITIONS = [
  { value: "new", label: "New" },
  { value: "like_new", label: "Like new" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "poor", label: "Poor" },
] as const;

export type ListingCategory = (typeof LISTING_CATEGORIES)[number]["value"];
export type ListingCondition = (typeof LISTING_CONDITIONS)[number]["value"];
export type ListingStatus = "draft" | "published";

export const MAX_LISTING_PHOTOS = 4;
export const MAX_LISTING_PHOTO_BYTES = 5 * 1024 * 1024;

export const LISTING_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export type ListingPhotoType = (typeof LISTING_PHOTO_TYPES)[number];

export type Listing = {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  category: ListingCategory;
  condition: ListingCondition;
  status: ListingStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ListingPhoto = {
  id: string;
  listing_id: string;
  storage_path: string;
  content_type: string;
  byte_size: number;
  created_at: string;
};

export type ListingPhotoView = {
  id: string;
  url: string | null;
};

export const APPLICATION_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "more_info",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const BRAND_APPLICATION_STATUSES = ["pending", "approved", "rejected"] as const;

export type BrandApplicationStatus = (typeof BRAND_APPLICATION_STATUSES)[number];

export type SellerApplication = {
  id: string;
  user_id: string;
  business_name: string;
  contact_info: string;
  description: string;
  status: ApplicationStatus;
  decision_reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
};

export function isListingCategory(value: unknown): value is ListingCategory {
  return LISTING_CATEGORIES.some((item) => item.value === value);
}

export function isListingCondition(value: unknown): value is ListingCondition {
  return LISTING_CONDITIONS.some((item) => item.value === value);
}

export function isListingPhotoType(value: unknown): value is ListingPhotoType {
  return LISTING_PHOTO_TYPES.some((item) => item === value);
}

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return APPLICATION_STATUSES.some((item) => item === value);
}

export function isBrandApplicationStatus(value: unknown): value is BrandApplicationStatus {
  return BRAND_APPLICATION_STATUSES.some((item) => item === value);
}

export function listingCategoryLabel(value: string): string {
  return LISTING_CATEGORIES.find((item) => item.value === value)?.label ?? value;
}

export function listingConditionLabel(value: string): string {
  return LISTING_CONDITIONS.find((item) => item.value === value)?.label ?? value;
}

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export const GIVEAWAY_STATUSES = ["draft", "published", "drawn", "cancelled"] as const;

export type GiveawayStatus = (typeof GIVEAWAY_STATUSES)[number];

export const MAX_GIVEAWAY_PHOTOS = MAX_LISTING_PHOTOS;
export const MAX_GIVEAWAY_PHOTO_BYTES = MAX_LISTING_PHOTO_BYTES;

export type DrawWinnerProof = {
  place: number;
  entry_id: string;
  entry_index: number;
  display_name: string;
};

export type DrawProof = {
  version: string;
  entry_ids: string[];
  winners: DrawWinnerProof[];
};

export type Giveaway = {
  id: string;
  host_id: string;
  sponsor_brand_id: string | null;
  title: string;
  prize_description: string;
  eligibility_text: string;
  cancellation_rules: string;
  starts_at: string;
  ends_at: string;
  max_entries: number | null;
  winner_count: number;
  selection_method: "random_draw";
  status: GiveawayStatus;
  seed_commitment: string | null;
  revealed_seed: string | null;
  draw_proof: DrawProof | null;
  published_at: string | null;
  drawn_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  cancelled_by: string | null;
  created_at: string;
  updated_at: string;
};

export type GiveawayPhoto = {
  id: string;
  giveaway_id: string;
  storage_path: string;
  content_type: string;
  byte_size: number;
  created_at: string;
};

export function isGiveawayStatus(value: unknown): value is GiveawayStatus {
  return value === "draft" || value === "published" || value === "drawn" || value === "cancelled";
}

export const MAX_AUCTION_CENTS = 100_000_000;

export const AUCTION_STATUSES = ["open", "settled"] as const;
export const AUCTION_OUTCOMES = ["won", "reserve_not_met", "no_bids"] as const;

export type AuctionStatus = (typeof AUCTION_STATUSES)[number];
export type AuctionOutcome = (typeof AUCTION_OUTCOMES)[number];

export type Auction = {
  id: string;
  listing_id: string;
  seller_id: string;
  listing_title: string;
  starting_bid_cents: number;
  min_increment_cents: number;
  ends_at: string;
  has_reserve: boolean;
  reserve_met: boolean;
  status: AuctionStatus;
  outcome: AuctionOutcome | null;
  high_bid_cents: number | null;
  high_bidder_id: string | null;
  bid_count: number;
  terms_locked: boolean;
  winning_bid_id: string | null;
  winner_id: string | null;
  winner_name: string | null;
  settled_at: string | null;
  commission_bps: number;
  created_at: string;
  updated_at: string;
};

export type Bid = {
  id: string;
  auction_id: string;
  bidder_id: string;
  bidder_name: string;
  amount_cents: number;
  created_at: string;
};

export type AuctionSeller = {
  displayName: string;
  verified: boolean;
};

export type BrandStatus = "verified" | "removed";

export type Brand = {
  id: string;
  user_id: string;
  application_id: string;
  company_name: string;
  website: string;
  logo_path: string;
  logo_content_type: string;
  status: BrandStatus;
  created_at: string;
  updated_at: string;
  removed_at: string | null;
};

export type BrandApplication = {
  id: string;
  user_id: string;
  company_name: string;
  website: string;
  logo_path: string | null;
  logo_content_type: string | null;
  logo_byte_size: number | null;
  status: BrandApplicationStatus;
  decision_reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
};

export type BrandSponsorView = {
  id: string;
  companyName: string;
  logoUrl: string | null;
  verified: boolean;
};

export const SPK_REWARD_ACTIONS = [
  "giveaway_entry",
  "giveaway_win",
  "auction_win",
  "account_verified",
] as const;

export type SpkRewardAction = (typeof SPK_REWARD_ACTIONS)[number];

export type SpkRewardRule = {
  action_key: SpkRewardAction;
  amount: number;
  enabled: boolean;
  updated_at: string;
};

export type SpkLedgerEntry = {
  id: string;
  user_id: string;
  action_type: SpkRewardAction;
  source_id: string;
  amount: number;
  giveaway_id: string | null;
  auction_id: string | null;
  created_at: string;
};

export function isSpkRewardAction(value: unknown): value is SpkRewardAction {
  return typeof value === "string" && (SPK_REWARD_ACTIONS as readonly string[]).includes(value);
}

export type CommissionSummary = {
  grossCents: number;
  commissionCents: number;
  sellerNetCents: number;
  recordCount: number;
};

export type CommissionRecordView = {
  id: string;
  auctionId: string;
  listingTitle: string;
  sellerName: string | null;
  buyerName: string | null;
  grossAmountCents: number;
  commissionBps: number;
  commissionAmountCents: number;
  sellerNetCents: number;
  buyerFeeCents: number;
  createdAt: string;
};
