import { CreditCard } from "lucide-react";
import { LoadingArea } from "@geiger/ui/screen-kit";

import { SectionEmpty } from "@/components/internal/shared/screen_kit";
import { LoadError } from "@/components/internal/screens/settings/push/shared";

// Shows `children(settings)` once usePaymentSettings has them, and says what's missing until then.
export function PaymentsGate({ view, children }) {
  if (view.noOrganization) {
    return (
      <SectionEmpty
        icon={CreditCard}
        title="No organization for this project"
        description="Payments connect to an organization. Open a project that belongs to one to connect an account."
      />
    );
  }
  if (view.loading) return <LoadingArea label="Loading payments" />;
  if (view.error) return <LoadError title="Couldn't load payments" error={view.error} onRetry={view.retry} />;
  return children(view.settings);
}
