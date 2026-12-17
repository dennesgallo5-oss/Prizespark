import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    const path = request.nextUrl.pathname;
    if (
      path.startsWith("/account") ||
      path.startsWith("/admin") ||
      path.startsWith("/sell") ||
      path === "/brand" ||
      path.startsWith("/brand/") ||
      path.startsWith("/host") ||
      path.startsWith("/entries") ||
      path.startsWith("/bids") ||
      path.startsWith("/wallet") ||
      path === "/giveaways/new" ||
      /^\/giveaways\/[^/]+\/edit$/.test(path)
    ) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/login";
      redirectUrl.searchParams.set("next", path);
      return NextResponse.redirect(redirectUrl);
    }
    return NextResponse.next();
  }

  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
