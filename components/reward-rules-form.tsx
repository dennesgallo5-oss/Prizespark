"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { formatSpk, SPK_REWARD_LABELS } from "@/lib/spk";
import type { FormState, SpkRewardRule } from "@/lib/types";
import { updateRewardRules } from "@/server/spk/actions";

export function RewardRulesForm({ rules }: { rules: SpkRewardRule[] }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(
    updateRewardRules,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-4">
      <div className="overflow-x-auto rounded-2xl border border-white/10">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-navy-900 text-mist-dim">
            <tr>
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Simulated SPK</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((rule) => {
              const fieldError = state?.fieldErrors?.[rule.action_key];
              return (
                <tr key={rule.action_key} className="border-t border-white/10 align-top">
                  <td className="px-4 py-4 text-paper">{SPK_REWARD_LABELS[rule.action_key]}</td>
                  <td className="px-4 py-4">
                    <label className="sr-only" htmlFor={`amount_${rule.action_key}`}>
                      Amount for {SPK_REWARD_LABELS[rule.action_key]}
                    </label>
                    <input
                      id={`amount_${rule.action_key}`}
                      name={`amount_${rule.action_key}`}
                      type="text"
                      inputMode="numeric"
                      defaultValue={String(rule.amount)}
                      required
                      className="w-32 rounded-xl border border-white/15 bg-navy-950 px-3 py-2 text-paper"
                    />
                    {fieldError ? (
                      <p className="mt-1 text-xs text-orange-300" role="alert">
                        {fieldError}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-mist-dim">Now {formatSpk(rule.amount)} SPK</p>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <label className="sr-only" htmlFor={`enabled_${rule.action_key}`}>
                      On or off for {SPK_REWARD_LABELS[rule.action_key]}
                    </label>
                    <select
                      id={`enabled_${rule.action_key}`}
                      name={`enabled_${rule.action_key}`}
                      defaultValue={rule.enabled ? "on" : "off"}
                      className="rounded-xl border border-white/15 bg-navy-950 px-3 py-2 text-paper"
                    >
                      <option value="on">On</option>
                      <option value="off">Off</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-mist-dim">
        Saving changes the amount for the next reward only. Rows already on the ledger stay as they
        were, and the change is written to the activity log.
      </p>
      <SubmitButton pendingLabel="Saving…">Save reward rules</SubmitButton>
      {state?.error ? (
        <p className="text-sm text-orange-300" role="alert">
          {state.error}
        </p>
      ) : null}
      {state?.message ? (
        <p className="text-sm text-electric-300" role="status">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
