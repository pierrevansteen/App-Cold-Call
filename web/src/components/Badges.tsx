import { OUTCOME, STATUS_LABEL } from "@/lib/format";
import type { Call } from "@/lib/types";

export function OutcomeBadge({ call }: { call: Pick<Call, "status" | "outcome"> }) {
  if (call.status !== "ready")
    return (
      <span className={`chip ${call.status === "failed" ? "bg-bad-bg text-bad" : "bg-soft text-cta"}`}>
        {call.status !== "failed" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cta" />}
        {STATUS_LABEL[call.status]}
      </span>
    );
  if (!call.outcome) return null;
  const o = OUTCOME[call.outcome];
  return <span className={`chip ${o.cls}`}>{o.label}</span>;
}
