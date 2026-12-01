"use client";

import { useEffect, useState } from "react";

function remainingLabel(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts = [
    days > 0 ? `${days}d` : null,
    `${hours}h`,
    `${String(minutes).padStart(2, "0")}m`,
    `${String(seconds).padStart(2, "0")}s`,
  ].filter((part): part is string => part !== null);
  return parts.join(" ");
}

export function AuctionCountdown({
  endsAt,
  endsLabel,
  ended,
}: {
  endsAt: string;
  endsLabel: string;
  ended: boolean;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (ended) {
      return;
    }
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [ended]);

  if (ended) {
    return <p className="text-sm text-mist">Bidding ended at {endsLabel}.</p>;
  }

  if (now === null) {
    return <p className="text-sm text-mist">Ends at {endsLabel}.</p>;
  }

  const left = new Date(endsAt).getTime() - now;
  if (left <= 0) {
    return (
      <p className="text-sm text-orange-300">
        Bidding has ended. Refresh the page to settle it. Ended at {endsLabel}.
      </p>
    );
  }

  return (
    <p className="text-sm text-paper">
      <span className="font-semibold text-electric-300">{remainingLabel(left)}</span>
      <span className="text-mist"> left. Ends at {endsLabel}.</span>
    </p>
  );
}
