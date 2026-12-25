"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { FormFieldsInputs } from "@/components/internal/shared/form_fields_inputs";
import { BUYER_FIELDS } from "@/lib/conference/sponsorship_sale";
import { buySponsorship } from "@/lib/events/sponsor_purchase";
import { formatSpotPrice } from "@/lib/events/sponsorship";
import { validateFields } from "@/lib/forms/fields";

// Who is buying, before Stripe's page takes the payment.
export function SponsorBuyForm({ event, page, spot, currency, onCancel, buttonStyle }) {
  const [values, setValues] = useState({});
  const [consent, setConsent] = useState(false);
  const [fax, setFax] = useState("");
  const [busy, setBusy] = useState(false);

  // Coming back from Stripe with the browser's back button shows this page as it was left.
  useEffect(() => {
    const onShow = (e) => e.persisted && setBusy(false);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const submit = async () => {
    const problem = validateFields(BUYER_FIELDS, values);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (page.consent.trim() && !consent) {
      toast.error("Please tick the box to agree before paying.");
      return;
    }
    setBusy(true);
    const res = await buySponsorship(event.id, { spotId: spot.id, values, consent, fax });
    if (res.error || !res.url) {
      setBusy(false);
      toast.error(res.error || "The payment page didn't open. Please try again.");
      return;
    }
    window.location.assign(res.url);
  };

  return (
    <div className="rounded-2xl border border-border bg-surface-subtle px-6 py-8">
      <h2 className="text-lg font-semibold text-foreground">Buy {spot.name || "this package"}</h2>
      <p className="mt-1 text-sm text-text-secondary">
        {formatSpotPrice(spot, currency)}. You pay on the next page, and the package is kept for you for half an hour while you do.
      </p>

      <div className="mt-6 grid gap-4">
        <FormFieldsInputs fields={BUYER_FIELDS} values={values} onChange={(id, value) => setValues((v) => ({ ...v, [id]: value }))} idPrefix="sponsor-buy" />
        {/* Only scripts fill this in. */}
        <input type="text" name="fax" value={fax} onChange={(e) => setFax(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-px w-px opacity-0" />

        {page.consent.trim() ? (
          <label className="flex cursor-pointer items-start gap-2.5">
            <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
            <span className="text-xs leading-relaxed text-text-secondary">{page.consent}</span>
          </label>
        ) : null}
      </div>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <Button disabled={busy} style={buttonStyle} onClick={submit} className="w-full hover:opacity-90 sm:w-auto sm:min-w-[12rem]">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {busy ? "Opening the payment page…" : "Continue to payment"}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={onCancel}
          className="w-full border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground sm:w-auto"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

export default SponsorBuyForm;
