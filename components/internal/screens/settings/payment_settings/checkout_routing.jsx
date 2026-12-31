import { CircleAlert, CircleCheck, FlaskConical } from "lucide-react";

import { cn } from "@/lib/utils";
import { routingView } from "./routing_view";

const TONES = {
  info: { icon: FlaskConical, box: "border-sky-500/25 bg-sky-500/10", iconTone: "text-sky-600 dark:text-sky-400" },
  success: { icon: CircleCheck, box: "border-emerald-500/25 bg-emerald-500/10", iconTone: "text-emerald-600 dark:text-emerald-400" },
  warning: { icon: CircleAlert, box: "border-amber-500/25 bg-amber-500/10", iconTone: "text-amber-600 dark:text-amber-400" },
  danger: { icon: CircleAlert, box: "border-red-500/25 bg-red-500/10", iconTone: "text-red-600 dark:text-red-400" },
};

// The account cards show each account's state; this says what that means for buyers and who can unblock it.
export function CheckoutRouting({ settings }) {
  const view = routingView(settings);
  const { icon: Icon, box, iconTone } = TONES[view.tone];
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border px-4 py-3", box)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", iconTone)} />
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{view.title}</p>
        <p className="mt-0.5 text-xs text-text-secondary">{view.note}</p>
      </div>
    </div>
  );
}
