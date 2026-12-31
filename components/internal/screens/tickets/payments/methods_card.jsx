import { PaymentMethodsEditor } from "@/components/internal/screens/settings/payment_settings/payment_methods_editor";
import { SectionCard } from "@/components/internal/shared/screen_kit";

const DESCRIPTIONS = {
  stripe: "Saved on your Stripe account, so they apply to every Geiger app. Buyers only see the ones that work in their country and currency.",
  square: "They apply to everything your organization sells through Square. Buyers only see the ones that work on their device.",
};

// How buyers can pay with whoever takes this project's cards.
export function MethodsCard({ projectId, provider, canManage }) {
  return (
    <SectionCard title="Payment methods" description={DESCRIPTIONS[provider]}>
      <PaymentMethodsEditor projectId={projectId} provider={provider} canManage={canManage} />
    </SectionCard>
  );
}
