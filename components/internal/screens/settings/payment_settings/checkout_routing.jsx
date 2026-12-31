import { CircleAlert, CircleCheck, FlaskConical } from "lucide-react";
import { ACCOUNT_STATUS } from "@geiger/pay";

import { cn } from "@/lib/utils";

// The Stripe card shows the account's state; this says what that means for buyers and who can unblock it.
function pausedNote(status, canManage) {
  if (status === ACCOUNT_STATUS.PENDING) return "Stripe is reviewing your details. Sales open once it approves the account.";
  if (status === ACCOUNT_STATUS.REJECTED) return "Stripe couldn't verify the account, so buyers can't pay. Open the Stripe Dashboard to see why.";
  const started = status === ACCOUNT_STATUS.ACTION_REQUIRED;
  if (!canManage) {
    return started
      ? "Buyers can't pay until an organization owner finishes Stripe setup or turns on demo mode."
      : "Buyers can't pay until an organization owner connects Stripe or turns on demo mode.";
  }
  return started
    ? "Buyers can't pay until Stripe setup is finished. Continue setup below, or turn on demo mode in Settings to try checkout with test cards."
    : "Connect Stripe below to start selling, or turn on demo mode in Settings to try checkout with test cards.";
}

function routingView({ demoMode, account, canManage }) {
  if (demoMode) {
    return {
      icon: FlaskConical,
      tone: "border-sky-500/25 bg-sky-500/10",
      iconTone: "text-sky-600 dark:text-sky-400",
      title: "Demo mode is on",
      note: "Ticket checkouts run in Geiger's Stripe sandbox. Buyers pay with test cards such as 4242 4242 4242 4242, no money is collected, and tickets are still issued.",
    };
  }
  if (account?.status === ACCOUNT_STATUS.ACTIVE) {
    return {
      icon: CircleCheck,
      tone: "border-emerald-500/25 bg-emerald-500/10",
      iconTone: "text-emerald-600 dark:text-emerald-400",
      title: "Ticket sales go to your Stripe account",
      note: "Buyers pay on your event page and the money lands in your organization's Stripe balance.",
    };
  }
  const rejected = account?.status === ACCOUNT_STATUS.REJECTED;
  return {
    icon: CircleAlert,
    tone: rejected ? "border-red-500/25 bg-red-500/10" : "border-amber-500/25 bg-amber-500/10",
    iconTone: rejected ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400",
    title: "Online ticket sales are paused",
    note: pausedNote(account?.status, canManage),
  };
}

export function CheckoutRouting({ demoMode, account, canManage }) {
  const view = routingView({ demoMode, account, canManage });
  const Icon = view.icon;
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border px-4 py-3", view.tone)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", view.iconTone)} />
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{view.title}</p>
        <p className="mt-0.5 text-xs text-text-secondary">{view.note}</p>
      </div>
    </div>
  );
}
