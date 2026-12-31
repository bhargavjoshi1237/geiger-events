// A Square or PayPal payment as the checkout page needs it, in the shape a Stripe one has.
export const paymentView = (provider, form) => ({
  provider,
  sessionId: form.paymentId,
  pay: provider,
  returnUrl: form.returnUrl,
  hasEmail: form.hasEmail,
  form,
});
