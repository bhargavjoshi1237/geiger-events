"use client";

import { formatMoney } from "@geiger/pay";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";

import { CADENCE_WORDS } from "@/lib/events/payment_plan";
import { cn } from "@/lib/utils";

const day = (iso) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });

function Choice({ on, onPick, title, detail, accent }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onPick}
      style={on ? { borderColor: accent?.color } : undefined}
      className={cn(
        "w-full rounded-xl border px-3 py-2.5 text-left transition-colors",
        on ? "bg-surface-card" : "border-border bg-transparent hover:bg-surface-card",
      )}
    >
      <span className="block text-sm font-medium text-foreground">{title}</span>
      <span className="mt-0.5 block text-xs text-text-secondary">{detail}</span>
    </button>
  );
}

// How to pay: all at once or in parts, and in which currency. Shown only when the event offers a choice.
export function PaymentChoice({ checkout, accent }) {
  const { quote, plan, payInParts, setPayInParts, currencies, payCurrency, setPayCurrency, charge } = checkout;
  if (!plan && !currencies.length) return null;
  const money = (minor, code = quote.currency) => formatMoney(minor, code, "en-US");

  return (
    <div className="space-y-3">
      {plan ? (
        <div role="radiogroup" aria-label="How to pay" className="space-y-2">
          <Choice on={!payInParts} onPick={() => setPayInParts(false)} title="Pay in full" detail={money(quote.total)} accent={accent} />
          <Choice
            on={payInParts}
            onPick={() => setPayInParts(true)}
            title={`Pay ${money(plan.deposit)} now, the rest in ${plan.installments.length} ${plan.installments.length === 1 ? "payment" : "payments"}`}
            detail={`The rest is taken from the same card ${plan.installments.length > 1 ? CADENCE_WORDS[plan.cadence] : `on ${day(plan.installments[0].dueAt)}`}.`}
            accent={accent}
          />
          {payInParts ? (
            <div className="space-y-1 rounded-xl border border-border px-3 py-2.5 text-xs text-text-secondary">
              {[{ amount: plan.deposit, label: "Today" }, ...plan.installments.map((p) => ({ amount: p.amount, label: day(p.dueAt) }))].map((p) => (
                <p key={p.label} className="flex justify-between gap-3">
                  <span>{p.label}</span>
                  <span className="tabular-nums text-foreground">{money(p.amount)}</span>
                </p>
              ))}
              {plan.lateFee > 0 ? <p className="pt-1">If a payment is refused, a late fee of {checkout.money(plan.lateFee)} is added.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {currencies.length && !payInParts ? (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-muted-foreground">Pay in</p>
          <Select value={payCurrency || quote.currency} onValueChange={setPayCurrency}>
            <SelectTrigger aria-label="Currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[quote.currency, ...currencies.map((c) => c.code)].map((code) => (
                <SelectItem key={code} value={code}>
                  {code.toUpperCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {charge ? (
            <p className="text-xs text-text-secondary">
              Your card is charged {money(charge.amount, charge.code)}, at the organiser&apos;s rate of {charge.rate} {charge.code.toUpperCase()} for 1 {quote.currency.toUpperCase()}.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
