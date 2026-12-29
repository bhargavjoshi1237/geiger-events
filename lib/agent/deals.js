import { bundlePrice, eventBundles } from "../events/bundles.js";
import { normalizeDonation } from "../events/donation.js";
import { normalizeEarlybird } from "../events/earlybird.js";
import { normalizeGroup } from "../events/group.js";
import { priceText } from "../events/reuse/plan.js";
import { currencyOf } from "./lists.js";
import { refuse } from "./refuse.js";
import { clip, longDate, realDate } from "./values.js";

// Settings that change what a buyer pays, by the ticket feature that turns each on.
// `needs` names what nobody has set yet, so a starting number is never charged as if someone had chosen it. `words` is the deal as buyers get it.

const unset = (config, key) => config?.[key] === undefined || config[key] === null || config[key] === "";
const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} or ${items.at(-1)}` : items[0]);
// Older events can hold anything typed here, so what isn't a date and time is told as it is.
const moment = (value) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && realDate(value.slice(0, 10)) ? `${longDate(value.slice(0, 10))}, ${value.slice(11, 16)}` : clip(value, 40));
const ticketsOf = (row) => (Array.isArray(row.metadata?.tickets) ? row.metadata.tickets : []);

function groupWords(config, row) {
  const { minSeats, maxSeats, discountPercent, eligibleTickets } = normalizeGroup(config);
  const names = ticketsOf(row).filter((ticket) => eligibleTickets.includes(String(ticket?.id))).map((ticket) => ticket.name);
  const seats = `from ${minSeats} ${minSeats === 1 ? "seat" : "seats"}${maxSeats ? ` up to ${maxSeats}` : ""}`;
  return `${discountPercent ? `${discountPercent}% off` : "no discount,"} ${seats}${eligibleTickets === "all" ? "" : `, only for ${names.join(", ") || "tickets that are gone"}`}`;
}

function donationWords(config, money) {
  const { suggestedAmounts, allowCustom, minAmount, required } = normalizeDonation(config);
  const own = allowCustom ? [`their own amount from ${money(minAmount)}`] : [];
  return `buyers ${required ? "must" : "can"} add ${list([...suggestedAmounts.map(money), ...own]) || "nothing yet"}`;
}

function bundleWords(row, money) {
  const prices = Object.fromEntries(ticketsOf(row).map((ticket) => [ticket?.id, ticket?.price]));
  return eventBundles({ bundles: row.metadata?.bundles, ticketRules: { bundles: true } }).map((bundle) => `${bundle.name || "Bundle"} for ${money(bundlePrice(bundle, prices))}`).join(", ") || "none set up yet";
}

const DEALS = {
  earlybird: {
    title: "Early-bird pricing",
    fields: ["mode", "percent", "amount", "startAt", "endAt"],
    needs: (config) => [!(Number(config?.mode === "flat" ? config.amount : config?.percent) > 0) && "percent (or amount)", unset(config, "endAt") && "endAt"],
    words(config, row, money) {
      const { mode, amount, percent, startAt, endAt } = normalizeEarlybird(config);
      return `${mode === "flat" ? money(amount) : `${percent}%`} off${startAt ? ` from ${moment(startAt)}` : ""}${endAt ? ` until ${moment(endAt)}` : ", with no end date"}`;
    },
  },
  groupPurchase: {
    title: "Group purchasing",
    fields: ["minSeats", "maxSeats", "discountPercent"],
    needs: (config) => ["discountPercent", "minSeats"].filter((key) => unset(config, key)),
    words: groupWords,
  },
  donation: {
    title: "Donations",
    fields: ["suggestedAmounts", "allowCustom", "minAmount", "required"],
    needs: (config) => [
      (unset(config, "suggestedAmounts") || (!config.suggestedAmounts.length && config.allowCustom === false)) && "suggestedAmounts",
      config?.required && unset(config, "minAmount") && "minAmount",
    ],
    words: (config, row, money) => donationWords(config, money),
  },
  bundles: { title: "Bundles", fields: [], needs: () => [], words: (config, row, money) => bundleWords(row, money) },
};

export const isDeal = (key) => Object.hasOwn(DEALS, key);
export const dealFields = (key) => DEALS[key].fields;
export const dealWords = (key, config, row) => DEALS[key].words(config, row, (amount) => priceText(amount, currencyOf(row)));

export function requireDeal(key, config, { turningOn = false } = {}) {
  const missing = DEALS[key].needs(config).filter(Boolean);
  if (!missing.length) return;
  const what = `${DEALS[key].title} needs ${missing.join(" and ")}`;
  throw refuse(`${what} ${turningOn ? `set in event.${key} before it can be turned on` : "too, in the same call"}. If the person hasn't said, ask them.${turningOn ? "" : ` To stop it, turn ${key} off in event.ticketRules.`}`);
}

// An early-bird discount is a percentage or an amount. Whichever is sent decides which one counts.
export function dealInput(key, input) {
  if (key !== "earlybird") return input;
  const [percent, amount] = ["percent" in input, "amount" in input];
  const mode = amount ? "flat" : "percent";
  if ((percent && amount) || ((percent || amount) && input.mode && input.mode !== mode)) throw refuse("Send percent for a percentage off or amount for a fixed sum off, not both.");
  return percent || amount ? { ...input, mode } : input;
}

const dealsOn = (metadata) => Object.keys(DEALS).filter((key) => metadata?.ticketRules?.[key] === true);

// Every deal buyers get now, for read_event.
export const activeDeals = (row) => dealsOn(row.metadata).map((key) => `${DEALS[key].title}: ${dealWords(key, row.metadata[key], row)}`);

// Deals that are on with numbers nobody set.
export const unsetDeals = (metadata) => dealsOn(metadata).filter((key) => DEALS[key].needs(metadata[key]).some(Boolean));
