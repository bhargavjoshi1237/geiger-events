import { LogoLoading } from "@geiger/ui";

export function InPagePaymentLoading() {
  return (
    <div className="flex justify-center py-10">
      <LogoLoading size={40} aria-label="Loading payment" />
    </div>
  );
}
