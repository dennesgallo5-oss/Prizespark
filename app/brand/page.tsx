import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PageFallback } from "@/components/page-fallback";
import { getBrandForUser } from "@/server/data/brands";
import { requireSession } from "@/server/auth/session";

export default function OwnBrandPage() {
  return (
    <Suspense fallback={<PageFallback title="Your brand" />}>
      <OwnBrandScreen />
    </Suspense>
  );
}

async function OwnBrandScreen() {
  const session = await requireSession();
  const brand = await getBrandForUser(session.userId);
  if (brand) {
    redirect(`/brands/${brand.id}`);
  }
  if (session.profile?.role === "buyer") {
    redirect("/brand/apply");
  }
  redirect("/account");
  return null;
}
