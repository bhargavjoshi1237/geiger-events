"use client";

import { useEffect, useSyncExternalStore } from "react";

import { sectionTitle } from "@/lib/events/section_titles";
import { BAR_LAYOUTS, lookCss, resolveSections } from "@/lib/events/page_look";
import { phoneKey } from "@/lib/events/phone_design";
import { phoneSizes, sizeCss } from "@/lib/events/text_sizes";

import { AgendaLayout } from "./agenda";
import { AnchoredLayout } from "./anchored";
import { AppShellLayout } from "./appshell";
import { BentoLayout } from "./bento";
import { BoxOfficeLayout } from "./boxoffice";
import { CheckoutLayout } from "./checkout";
import { ClassicLayout } from "./classic";
import { LumaLayout } from "./luma";
import { GalleryLayout } from "./gallery";
import { GlassLayout } from "./glass";
import { LandingLayout } from "./landing";
import { MagazineLayout } from "./magazine";
import { MarqueeLayout } from "./marquee";
import { PosterLayout } from "./poster";
import { ShowcaseLayout } from "./showcase";
import { SpotlightLayout } from "./spotlight";
import { SplitLayout } from "./split";
import { StackLayout } from "./stack";
import { ZigzagLayout } from "./zigzag";
import { PhonePage, hasContent } from "./phone";
import { TitleMarkContext } from "../event_name";
import { SectionFrame } from "../section_frame";
import { StickyBuyBar, blockLabel } from "./shared";

const LAYOUTS = {
  classic: ClassicLayout,
  luma: LumaLayout,
  anchored: AnchoredLayout,
  agenda: AgendaLayout,
  appshell: AppShellLayout,
  spotlight: SpotlightLayout,
  split: SplitLayout,
  glass: GlassLayout,
  gallery: GalleryLayout,
  marquee: MarqueeLayout,
  magazine: MagazineLayout,
  poster: PosterLayout,
  showcase: ShowcaseLayout,
  landing: LandingLayout,
  zigzag: ZigzagLayout,
  bento: BentoLayout,
  checkout: CheckoutLayout,
  boxoffice: BoxOfficeLayout,
  stack: StackLayout,
};

// These mark their own top section; the rest get a plain marker above them.
const OWN_TOP = new Set(["spotlight", "anchored", "appshell"]);

const PHONE = "(max-width: 767px)";

function watchPhone(onChange) {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// The page's sections as a computer shows them: without the ones kept for phones, and with a frame around those that have a look of their own.
function framed(ctx) {
  const sections = resolveSections(ctx.theme.sections);
  return ctx.blocks.flatMap((b) => {
    const { only, lines, ...settings } = sections[phoneKey(b)] || {};
    if (only === "phone") return [];
    if (!Object.keys(settings).length || !hasContent(ctx.event, b.type)) return [b];
    const title = sectionTitle(ctx.event, b.type) || blockLabel(b);
    return [{ ...b, node: <SectionFrame key={b.id} settings={settings} title={title} colors={ctx.theme.colors}>{b.node}</SectionFrame> }];
  });
}

// The server can't tell a phone from a desktop, so it sends both and CSS shows one; the browser then drops the other.
export function PageLayout({ layout, ctx }) {
  const key = layout in LAYOUTS ? layout : "classic";
  const Layout = LAYOUTS[key];
  const phone = useSyncExternalStore(
    watchPhone,
    () => window.matchMedia(PHONE).matches,
    () => null,
  );

  // Desktop section ids wait until the phone version is gone: while both are on the page, an id must name only one of them.
  const anchored = phone === false;
  const anchor = (id) => (anchored ? id : undefined);
  const tickets = (node) => (
    <div key="tickets" id={anchor("tickets")} className="scroll-mt-24">
      {node}
    </div>
  );
  const desktop = {
    ...ctx,
    anchored,
    anchor,
    blocks: framed(ctx),
    register: tickets(ctx.register),
    sidebarNodes: ctx.sidebarNodes.map((b) => (b.type === "register" ? { ...b, node: tickets(b.node) } : b)),
  };

  // The ids arrive after the browser has already looked for the one in the address, so look again.
  useEffect(() => {
    const id = anchored ? window.location.hash.slice(1) : "";
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [anchored]);

  const phoneLayout = ctx.phone.layout || key;
  const styles = sizeCss(ctx.theme.textSizes, "computer") + sizeCss(phoneSizes(ctx.theme, ctx.phone), "phone") + lookCss({ theme: ctx.theme, phone: ctx.phone, layout: key, phoneLayout });

  return (
    <TitleMarkContext.Provider value={ctx.theme.titleMark}>
      {styles ? <style dangerouslySetInnerHTML={{ __html: styles }} /> : null}
      {phone === true ? null : (
        <div key="desktop" data-page="computer" className="hidden md:contents">
          {OWN_TOP.has(key) ? null : <div id={anchor("sec-top")} />}
          <Layout ctx={desktop} />
          {ctx.theme.parts?.buy_bar === true && !BAR_LAYOUTS.has(key) ? <StickyBuyBar ctx={desktop} added /> : null}
        </div>
      )}
      {phone === false ? null : (
        <div key="phone" data-page="phone" className="contents md:hidden">
          <PhonePage layout={phoneLayout} ctx={ctx} />
        </div>
      )}
    </TitleMarkContext.Provider>
  );
}
