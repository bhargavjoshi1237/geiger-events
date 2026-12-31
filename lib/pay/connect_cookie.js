// Carries our proof of who started connecting an account, for providers whose return address has no room for it.
export const CONNECT_COOKIE = "geiger_pay_connect";

export const connectCookie = (state) => ({
  name: CONNECT_COOKIE,
  value: state,
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/pay/callback`,
  maxAge: 3600,
});
