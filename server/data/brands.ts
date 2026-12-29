import "server-only";

import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isBrandApplicationStatus, type Brand, type BrandApplication, type BrandSponsorView } from "@/lib/types";

const BRAND_COLUMNS =
  "id, user_id, application_id, company_name, website, logo_path, logo_content_type, status, created_at, updated_at, removed_at";

const APPLICATION_COLUMNS =
  "id, user_id, company_name, website, logo_path, logo_content_type, logo_byte_size, status, decision_reason, decided_by, decided_at, created_at, updated_at";

const SIGNED_URL_SECONDS = 60 * 60;

async function signLogos(paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (paths.length === 0) {
    return urls;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("brand-logos").createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error || !data) {
    return urls;
  }

  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) {
      urls.set(row.path, row.signedUrl);
    }
  }
  return urls;
}

function asBrand(row: Brand): Brand | null {
  if (row.status !== "verified" && row.status !== "removed") {
    return null;
  }
  return row;
}

function asApplication(row: BrandApplication): BrandApplication | null {
  if (!isBrandApplicationStatus(row.status)) {
    return null;
  }
  return row;
}

export async function loadBrandsById(ids: string[]): Promise<Map<string, BrandSponsorView>> {
  const views = new Map<string, BrandSponsorView>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return views;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select("id, company_name, logo_path, status")
    .in("id", unique);

  if (error) {
    throw new Error("Could not load the brand.");
  }

  const rows = (data ?? []) as Pick<Brand, "id" | "company_name" | "logo_path" | "status">[];
  const logos = await signLogos(rows.map((row) => row.logo_path));
  for (const row of rows) {
    views.set(row.id, {
      id: row.id,
      companyName: row.company_name,
      logoUrl: logos.get(row.logo_path) ?? null,
      verified: row.status === "verified",
    });
  }
  return views;
}

export async function listVerifiedBrands(): Promise<BrandSponsorView[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select("id, company_name, logo_path, status")
    .eq("status", "verified")
    .order("company_name", { ascending: true })
    .limit(100);

  if (error) {
    throw new Error("Could not load brands.");
  }

  const rows = (data ?? []) as Pick<Brand, "id" | "company_name" | "logo_path" | "status">[];
  const logos = await signLogos(rows.map((row) => row.logo_path));
  return rows.map((row) => ({
    id: row.id,
    companyName: row.company_name,
    logoUrl: logos.get(row.logo_path) ?? null,
    verified: true,
  }));
}

export async function getPublicBrand(id: string): Promise<(Brand & { logoUrl: string | null }) | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase.from("brands").select(BRAND_COLUMNS).eq("id", id).maybeSingle();
  if (error) {
    throw new Error("Could not load that brand.");
  }
  if (!data) {
    return null;
  }
  const brand = asBrand(data as Brand);
  if (!brand) {
    return null;
  }
  const logos = await signLogos([brand.logo_path]);
  return { ...brand, logoUrl: logos.get(brand.logo_path) ?? null };
}

export async function getBrandForUser(userId: string): Promise<Brand | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase.from("brands").select(BRAND_COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) {
    throw new Error("Could not load your brand.");
  }
  return data ? asBrand(data as Brand) : null;
}

export async function getBrandApplicationForUser(userId: string): Promise<BrandApplication | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brand_applications")
    .select(APPLICATION_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    throw new Error("Could not load your brand application.");
  }
  return data ? asApplication(data as BrandApplication) : null;
}

export async function listBrandApplications(): Promise<BrandApplication[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brand_applications")
    .select(APPLICATION_COLUMNS)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) {
    throw new Error("Could not load brand applications.");
  }
  return ((data ?? []) as BrandApplication[]).flatMap((row) => {
    const application = asApplication(row);
    return application ? [application] : [];
  });
}

export async function listBrandsForAdmin(): Promise<Brand[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select(BRAND_COLUMNS)
    .order("company_name", { ascending: true })
    .limit(200);
  if (error) {
    throw new Error("Could not load brands.");
  }
  return ((data ?? []) as Brand[]).flatMap((row) => {
    const brand = asBrand(row);
    return brand ? [brand] : [];
  });
}

export async function signBrandLogo(path: string | null): Promise<string | null> {
  if (!path) {
    return null;
  }
  const logos = await signLogos([path]);
  return logos.get(path) ?? null;
}
