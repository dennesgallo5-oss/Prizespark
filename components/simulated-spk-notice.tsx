import { SIMULATED_SPK_NOTICE, SIMULATED_SPK_SUPPLY_LABEL } from "@/lib/spk";

export function SimulatedSpkNotice({ supply = false }: { supply?: boolean }) {
  return (
    <p className="rounded-xl bg-orange-500/15 px-4 py-3 text-sm font-semibold text-orange-300" role="status">
      {supply ? SIMULATED_SPK_SUPPLY_LABEL : SIMULATED_SPK_NOTICE}
    </p>
  );
}
