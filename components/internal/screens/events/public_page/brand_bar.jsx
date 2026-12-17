"use client";

import { useEffect, useState } from "react";
import { Menu, Share2, X } from "lucide-react";

import { cn } from "@/lib/utils";

export function BrandBar({ headerCfg, barLogo, primaryBtnStyle, ctaHover, onShare }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const transparent = !!headerCfg?.transparent;

  // A transparent bar only needs to know when the page has scrolled, so a sticky bar can fill in behind its links.
  useEffect(() => {
    if (!transparent) return undefined;
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [transparent]);

  if (!headerCfg) return null;

  const clear = transparent && !(headerCfg.sticky && scrolled);
  const barFill = clear ? null : headerCfg.fill || null;
  const painted = headerCfg.surface
    ? { ...headerCfg.surface, ...(clear ? { backgroundColor: "transparent" } : null) }
    : null;
  const hasLinks = headerCfg.links.length > 0;
  const centered = headerCfg.align === "center";
  const brandMark = barLogo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={barLogo.url}
      alt=""
      style={{ height: barLogo.height }}
      className="w-auto max-w-[160px] object-contain sm:max-w-[240px]"
    />
  ) : null;

  const actionsClass = centered ? "" : hasLinks ? "ml-auto md:ml-0" : "ml-auto";

  const navLink = (l, stacked) => (
    <a
      key={`${l.label}-${l.url}`}
      href={l.url || "#"}
      target="_blank"
      rel="noopener noreferrer"
      style={headerCfg.navStyle}
      onClick={() => setMenuOpen(false)}
      className={cn(
        "text-sm text-text-secondary transition-colors hover:text-foreground",
        stacked && "block py-2",
      )}
    >
      {l.label}
    </a>
  );

  return (
    <div
      className={cn(
        "mb-8 flex flex-wrap items-center gap-x-6 gap-y-3",
        headerCfg.border && !clear && "border-b border-border",
        centered && "justify-center text-center",
        headerCfg.fill ? "py-4" : "pb-5",
        transparent && "transition-[background-color,box-shadow,border-color] duration-300",
        headerCfg.sticky && "sticky z-20",
      )}
      style={{
        ...(headerCfg.sticky ? { top: "var(--ev-chrome-h, 0px)" } : null),
        ...(barFill
          ? {
              backgroundColor: barFill,
              boxShadow: `0 0 0 100vw ${barFill}`,
              clipPath: "inset(0 -100vw)",
            }
          : null),
        ...painted,
      }}
    >
      {barLogo?.link ? (
        <a href={barLogo.link} target="_blank" rel="noopener noreferrer">
          {brandMark}
        </a>
      ) : (
        brandMark
      )}

      {hasLinks ? (
        <nav
          className={cn(
            "hidden items-center gap-x-5 gap-y-2 md:flex",
            headerCfg.align === "split" && "md:ml-auto",
          )}
        >
          {headerCfg.links.map((l) => navLink(l, false))}
        </nav>
      ) : null}

      <div className={cn("flex items-center gap-2 sm:gap-3", actionsClass)}>
        {headerCfg.cta ? (
          <a
            href={headerCfg.cta.url || "#"}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "inline-flex items-center whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-opacity",
              ctaHover || "hover:opacity-90",
            )}
            style={primaryBtnStyle}
          >
            {headerCfg.cta.label}
          </a>
        ) : null}

        {onShare ? (
          <button
            type="button"
            onClick={onShare}
            aria-label="Share this event"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm text-text-secondary transition-colors hover:text-foreground"
          >
            <Share2 className="h-4 w-4" />
            <span className="hidden sm:inline">Share</span>
          </button>
        ) : null}

        {hasLinks ? (
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            className="inline-flex items-center rounded-lg border border-border p-1.5 text-text-secondary transition-colors hover:text-foreground md:hidden"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        ) : null}
      </div>

      {hasLinks && menuOpen ? (
        <nav className="basis-full border-t border-border pt-2 md:hidden">
          {headerCfg.links.map((l) => navLink(l, true))}
        </nav>
      ) : null}
    </div>
  );
}
