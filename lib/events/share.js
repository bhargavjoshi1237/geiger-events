import { toast } from "sonner";

// Shares the page the visitor is on: the phone's share sheet where there is one, otherwise a copied link.
export function sharePage(title) {
  if (typeof window === "undefined") return;
  const url = window.location.href;
  if (navigator.share) {
    navigator.share({ title, url }).catch(() => {});
    return;
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(
      () => toast.success("Link copied to clipboard."),
      () => toast.error("Couldn't copy the link."),
    );
  }
}
