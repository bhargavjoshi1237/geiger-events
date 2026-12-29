import { PreviewFrame } from "@/components/internal/screens/events/ai_builder/preview_frame";

// The builder's live preview. It has its own route so the event page gets a real window of its own: phone layouts, sticky bars
// and checkout all behave as they do for a visitor. It shows only what the builder sends it.
export const metadata = {
  title: "Event Preview - Geiger Studio",
  robots: { index: false, follow: false },
};

export default function PreviewPage() {
  return <PreviewFrame />;
}
