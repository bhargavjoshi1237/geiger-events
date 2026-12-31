import { ACCOUNT_STATUS, providerInfo } from "@geiger/pay";

const isActive = (account) => account?.status === ACCOUNT_STATUS.ACTIVE;

// The account that is meant to take this project's cards.
export function cardAccount({ cardProvider = "stripe", account, gateways }) {
  return { label: providerInfo(cardProvider).label, account: cardProvider === "stripe" ? account : gateways?.[cardProvider]?.account };
}

// Who can take this project's money right now: { cards: "Stripe" | "Square" | null, paypal }.
export function sellingWith(settings) {
  const cards = cardAccount(settings);
  return { cards: isActive(cards.account) ? cards.label : null, paypal: Boolean(settings.paypal) && isActive(settings.gateways?.paypal?.account) };
}

function pausedNote({ label, account }, canManage) {
  const status = account?.status;
  if (status === ACCOUNT_STATUS.PENDING) return `${label} is reviewing your details. Sales open once it approves the account.`;
  if (status === ACCOUNT_STATUS.REJECTED) return `${label} couldn't verify the account, so buyers can't pay. Open ${label} to see why.`;
  const started = status === ACCOUNT_STATUS.ACTION_REQUIRED;
  if (!canManage) {
    return `Buyers can't pay until an organization owner ${started ? `finishes ${label} setup` : `connects ${label}`} or turns on demo mode.`;
  }
  if (account?.notice) return `Buyers can't pay yet. ${account.notice}`;
  return started
    ? `Buyers can't pay until ${label} setup is finished. Continue below, or turn on demo mode in Settings to try checkout with test cards.`
    : `Connect ${label} below to start selling, or turn on demo mode in Settings to try checkout with test cards.`;
}

// What the payment settings mean for buyers right now: { tone, title, note }.
export function routingView(settings) {
  if (settings.demoMode) {
    return {
      tone: "info",
      title: "Demo mode is on",
      note: "Ticket checkouts run in Geiger's Stripe sandbox. Buyers pay with test cards such as 4242 4242 4242 4242, no money is collected, and tickets are still issued.",
    };
  }
  const { cards, paypal } = sellingWith(settings);
  if (cards && paypal) {
    return { tone: "success", title: `Ticket sales go to your ${cards} and PayPal accounts`, note: `Cards are paid into ${cards}. PayPal and Venmo payments go to your PayPal balance.` };
  }
  if (cards) {
    return { tone: "success", title: `Ticket sales go to your ${cards} account`, note: `Buyers pay on your event page and the money lands in your organization's ${cards} balance.` };
  }
  if (paypal) {
    return { tone: "success", title: "Ticket sales go to your PayPal account", note: "Buyers pay with PayPal or Venmo. Connect an account for cards below to take those too." };
  }
  const card = cardAccount(settings);
  return {
    tone: card.account?.status === ACCOUNT_STATUS.REJECTED ? "danger" : "warning",
    title: "Online ticket sales are paused",
    note: pausedNote(card, settings.canManage),
  };
}
