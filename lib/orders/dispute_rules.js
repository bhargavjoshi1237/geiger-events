// How Stripe's dispute words map onto the ones the Disputes screen uses. Pure.

const STATUS = {
  warning_needs_response: "Needs response",
  needs_response: "Needs response",
  warning_under_review: "Under review",
  under_review: "Under review",
  warning_closed: "Won",
  prevented: "Won",
  won: "Won",
  charge_refunded: "Lost",
  lost: "Lost",
};

export const disputeStatus = (status) => STATUS[status] || "Needs response";

const REASON = {
  fraudulent: "The cardholder says they didn't make this payment",
  duplicate: "The buyer says they were charged twice",
  product_not_received: "The buyer says they never got their tickets",
  product_unacceptable: "The buyer says the event wasn't as described",
  subscription_canceled: "The buyer says they had cancelled",
  credit_not_processed: "The buyer says a refund never arrived",
  unrecognized: "The cardholder doesn't recognise this payment",
};

export function disputeReason(reason) {
  if (REASON[reason]) return REASON[reason];
  const text = String(reason || "general").replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function disputeDue(dispute) {
  const due = dispute?.evidence_details?.due_by;
  return due ? new Date(due * 1000).toISOString() : null;
}
