import { redirect } from "next/navigation";

import { getSessionMember } from "@/lib/portal/session";
import LoginScreen from "@/components/portal/login_screen";

export const metadata = { title: "Sign in · Geiger Events", robots: { index: false, follow: false } };

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-visual",
};

export default async function LoginPage({ searchParams }) {
  const sp = await searchParams;
  const member = await getSessionMember();
  if (member) redirect("/members");
  const setupToken = typeof sp?.setup === "string" ? sp.setup : null;
  const email = typeof sp?.email === "string" ? sp.email.slice(0, 254) : "";
  return <LoginScreen setupToken={setupToken} email={email} />;
}
