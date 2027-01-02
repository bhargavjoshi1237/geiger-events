import { isVideoFileUrl } from "@/lib/events/gallery";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

// A cover on a public list: a picture, the first frame of a video, or a plain tile.
export function CoverPicture({ url, className }) {
  if (!/^https:\/\//i.test(url || "")) return <div className={`bg-surface-strong ${className}`} />;
  if (isVideoFileUrl(url)) return <video src={url} muted playsInline preload="metadata" aria-hidden className={`object-cover ${className}`} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" loading="lazy" className={`object-cover ${className}`} />;
}

// One event in a public list: its cover, name, date and place, with an optional line under it.
export function PublicEventCard({ event, when, children }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface-subtle transition-colors hover:border-border-strong">
      <a href={`${BASE}/e/${event.id}`} className="flex flex-1 flex-col">
        <CoverPicture url={event.cover_url} className="aspect-video w-full" />
        <div className="flex flex-1 flex-col gap-1 p-4">
          <h2 className="line-clamp-2 font-medium text-foreground">{event.name}</h2>
          <p className="text-sm text-text-secondary">{when}</p>
          <p className="truncate text-sm text-text-secondary">{event.type === "Online" ? "Online" : [event.venue, event.city].filter(Boolean).join(", ")}</p>
        </div>
      </a>
      {children ? <p className="border-t border-border px-4 py-3 text-xs text-text-tertiary">{children}</p> : null}
    </article>
  );
}
