export const MIN_COMMISSION_BPS = 0;
export const MAX_COMMISSION_BPS = 5000;
export const DEFAULT_COMMISSION_BPS = 500;

// Half-up to the nearest cent. Matches the database check:
// (gross_amount_cents * commission_bps + 5000) / 10000.
// A remainder of exactly half a cent rounds up. Amounts are positive.
export function commissionAmountCents(grossCents: number, commissionBps: number): number {
  return Math.floor((grossCents * commissionBps + 5000) / 10000);
}

export function formatCommissionPercent(commissionBps: number): string {
  const scaled = Math.trunc(commissionBps);
  const negative = scaled < 0;
  const abs = Math.abs(scaled);
  const whole = Math.floor(abs / 100);
  const fraction = abs % 100;
  let text = String(whole);
  if (fraction !== 0) {
    text += fraction % 10 === 0 ? `.${fraction / 10}` : `.${String(fraction).padStart(2, "0")}`;
  }
  return `${negative ? "-" : ""}${text}%`;
}

export function bpsToPercentInput(commissionBps: number): string {
  return formatCommissionPercent(commissionBps).replace("%", "");
}

export function parseCommissionPercent(value: string): number | null {
  const trimmed = value.trim().replace(/%$/, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }

  const [whole, fraction = ""] = trimmed.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(bps) || bps < MIN_COMMISSION_BPS || bps > MAX_COMMISSION_BPS) {
    return null;
  }
  return bps;
}
