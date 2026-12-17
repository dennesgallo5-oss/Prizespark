import Link from "next/link";
import { formatSpk } from "@/lib/spk";
import { readMySpkBalance } from "@/server/data/spk";

export async function SpkBalanceBadge() {
  const balance = await readMySpkBalance();
  const label = `${formatSpk(balance)} simulated SPK`;

  return (
    <Link
      href="/wallet"
      aria-label={`My wallet, ${label}. Test tokens only.`}
      className="rounded-full bg-electric-500/15 px-3 py-1.5 text-electric-300 ring-1 ring-inset ring-electric-500/40 hover:bg-electric-500/25"
    >
      {formatSpk(balance)} SPK
    </Link>
  );
}
