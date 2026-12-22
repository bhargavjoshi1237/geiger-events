// Formats prices in the currency the event charges in. Whole amounts stay whole; fractions always show two digits.
export function eventMoney(event) {
  const currency = String(event?.payments?.currency || "usd").toUpperCase();
  return (n) => {
    const value = Math.round((Number(n) || 0) * 100) / 100;
    const digits = Number.isInteger(value) ? 0 : 2;
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: /^[A-Z]{3}$/.test(currency) ? currency : "USD",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  };
}
