import {
  LayoutDashboard,
  BellRing,
  SquarePen,
  Palette,
  ImageIcon,
  FileText,
  Clock,
  Users,
  MapPin,
  Map as MapIcon,
  Ticket,
  BadgeCheck,
  Package,
  CalendarClock,
  ShoppingBag,
  Percent,
  Receipt,
  ShieldAlert,
  Coins,
  TrendingUp,
  ClipboardList,
  CreditCard,
  MailCheck,
  SlidersHorizontal,
  Link2,
  Share2,
  CalendarCheck,
  Code,
  Languages,
  UserCog,
  Eye,
  Globe,
  Video,
  Repeat,
  Accessibility,
  ScanLine,
  DoorOpen,
  Timer,
  Heart,
  KeyRound,
  Armchair,
  Store,
  MessagesSquare,
  Mic,
  Handshake,
  Sparkles,
  HelpCircle,
  Info,
  PlayCircle,
  LayoutGrid,
  IdCard,
  MousePointerClick,
  Gem,
  MessageSquareWarning,
  Layers,
  Hourglass,
  Inbox,
  LayoutTemplate,
  Zap,
  ShieldCheck,
  History,
  BedDouble,
} from "lucide-react";

import {
  BasicsSection,
  RegistrationSettingsSection,
} from "./event_builder";
import {
  CoverMediaSection,
  RichDescriptionsSection,
} from "./content_media";
import { CustomQuestionsSection } from "./custom_questions";
import {
  LocationTimeSection,
  MapDirectionsSection,
  TimezoneSupportSection,
} from "./location_time";
import { VisibilitySection, CustomUrlSection } from "./publishing";
import { AddToCalendarSection } from "./distribution";
import { EmbeddableWidgetSection } from "./event_embed";
import { HybridModeSection } from "./event_hybrid";
import { LocalizationSection } from "./event_languages";
import { SeoSharingSection } from "./event_seo";
import { EventStaysSection } from "./event_stays";
import { RecurringEventsSection } from "./recurring_clone";
import { HighlightsSection, FaqSection, OnDemandVideoSection } from "./event_content";
import { InfographicsSection } from "./infographics";
import { ScheduleSection } from "./schedule";
import { GuestsSection } from "./guests";
import { OfferingsSection } from "./offerings";
import { SlotsSection } from "./slots";
import { PurchasablesSection } from "./purchasables";
import { EventDiscountsSection } from "./event_discounts";
import { EventEarlybirdSection } from "./event_earlybird";
import { EventDonationSection } from "./event_donation";
import { EventAccessCodesSection } from "./event_access_codes";
import { EventReservedSection } from "./event_reserved";
import { EventSeatingSection } from "./event_seating";
import { TicketSelectionSection } from "./ticket_selection";
import { EventExpoSection } from "./event_expo";
import { EventGroupSection } from "./event_group";
import { EventBundlesSection } from "./event_bundles";
import { EventReleasesSection } from "./event_releases";
import { EventWaitingRoomSection } from "./event_waiting_room";
import { PaymentsSection } from "./payments";
import { RsvpOptionsSection } from "./rsvp";
import { CoHostsAdminsSection } from "./people";
import { OverviewSection } from "./overview";
import { DraftCheckSection } from "./draft_check/draft_check";
import { AlertsSection } from "./alerts";
import { VersionsSection } from "./versions/versions_section";
import { EventBadgeSection } from "./event_badge";
import { GuidelinesSection } from "./guidelines";
import { PageNotesSection } from "./page_notes";
import { PageDisclaimerSection } from "./page_disclaimer";
import { PurchaseDisclaimerSection } from "./purchase_disclaimer";
import { ExpressLaneSection } from "./express_lane";
import { EventCtasSection } from "./event_ctas";
import { EventPackagesSection } from "./event_packages";
import { EventPackagesPageSection } from "./packages_page_editor";
import { PACKAGES_ADDON_ID } from "@/lib/events/packages";
import {
  EventCurrenciesSection,
  EventInvoicesSection,
  EventOrdersSection,
  EventPricingSection,
  EventResaleSection,
} from "../tickets/event_policies";
import { EventTicketsSection } from "../tickets/event_tickets";
import { TicketRulesSection } from "../tickets/event_ticket_rules";
import { EventMembershipsSection } from "./event_memberships";
import { EventCommunicationSection } from "./event_communication";
import { EventSpeakersSection } from "./event_conference";
import { EventSponsorSpotsSection } from "./sponsorship/spots_section";
import { EventSponsorEnquiriesSection } from "./sponsorship/enquiries_section";
import { EventSponsorPageSection } from "./sponsorship/page_section";
import { EventSponsorDisplaySection } from "./sponsorship/display_section";
import {
  CheckinOptionsSection,
  GatesZonesSection,
  SessionsSection,
  DoorKioskSection,
} from "./checkin_section";

export const NAV_GROUPS = [
  {
    group: null,
    items: [
      {
        key: "overview",
        label: "Overview",
        icon: LayoutDashboard,
        desc: "A snapshot of this event: sales, preview, and publish controls.",
      },
      {
        key: "alerts",
        label: "Alerts",
        icon: BellRing,
        desc: "Get emailed when a milestone or threshold needs your attention.",
        ownHeader: true,
      },
      {
        key: "versions",
        label: "Versions",
        icon: History,
        desc: "Every save is kept. Make any version live now or at a set time, and go back whenever you want.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "General",
    items: [
      {
        key: "basics",
        label: "Event details",
        icon: SquarePen,
        desc: "Name, organizer, summary, and format for this event.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Design",
    items: [
      {
        key: "design",
        label: "Page design",
        icon: Palette,
        desc: "Choose how your public page looks: standard, themed, or custom.",
      },
    ],
  },
  {
    group: "Page",
    items: [
      {
        key: "cover",
        label: "Cover Media",
        icon: ImageIcon,
        desc: "The hero image and gallery shown on your event page and in social shares.",
      },
      {
        key: "description",
        label: "Rich Description",
        icon: FileText,
        desc: "Tell attendees what to expect. Format with headings, lists, and links.",
        ownHeader: true,
      },
      {
        key: "highlights",
        label: "What to Expect",
        icon: Sparkles,
        desc: "The handful of things attendees get out of this event, shown as a highlights card on your page.",
        ownHeader: true,
      },
      {
        key: "schedule",
        label: "Schedule",
        icon: Clock,
        desc: "Lay out your event's running order. Each item with a title, description, and image.",
        ownHeader: true,
      },
      {
        key: "faq",
        label: "FAQ",
        icon: HelpCircle,
        desc: "Answer the questions buyers ask before they commit, shown as an expandable list on your page.",
        ownHeader: true,
      },
      {
        key: "notes",
        label: "Section Notes",
        icon: Info,
        desc: "Attach a short note to any page section. It shows as an “i” next to the section's heading.",
        ownHeader: true,
      },
      {
        key: "disclaimer",
        label: "Disclaimer",
        icon: MessageSquareWarning,
        desc: "Clear fine print you can type out and place anywhere on the page or inside checkout, above the footer, under the pay button, and more.",
        ownHeader: true,
      },
      {
        key: "guests",
        label: "Guests",
        icon: Users,
        desc: "Feature speakers and special guests on your public event page.",
        ownHeader: true,
      },
      {
        key: "speakers",
        label: "Speakers",
        icon: Mic,
        desc: "Attach speakers from your Conference roster to this event's line-up.",
        ownHeader: true,
      },
      {
        key: "video",
        label: "On-demand Video",
        icon: PlayCircle,
        desc: "Add videos attendees can watch any time: replays, trailers, or walkthroughs, linked from YouTube, Vimeo, or a direct file.",
        ownHeader: true,
      },
      {
        key: "infographics",
        label: "Infographics",
        icon: LayoutGrid,
        desc: "Add infographic blocks to your page: carousels, split CTAs, quotes, footer bands, and info showcases with grid or flex layouts.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Location",
    items: [
      {
        key: "location",
        label: "Location & Time",
        icon: MapPin,
        desc: "Where and when your event happens: venue, doors, and start/end times.",
        ownHeader: true,
      },
      {
        key: "map",
        label: "Map & Directions",
        icon: MapIcon,
        desc: "Help attendees arrive: a pinned map, getting-there notes, and directions.",
        ownHeader: true,
      },
      {
        key: "guidelines",
        label: "Dietary & Accessibility",
        icon: Accessibility,
        desc: "Guidelines shown on your event page, plus the post-purchase request opt-in.",
        ownHeader: true,
      },
      {
        key: "stays",
        label: "Housing & Travel",
        icon: BedDouble,
        desc: "Hotels and travel options guests see on this event's page.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Tickets",
    items: [
      {
        key: "tickets",
        label: "Tickets",
        icon: Ticket,
        desc: "The tickets buyers can purchase for this event.",
        ownHeader: true,
      },
      {
        key: "payments",
        label: "Payments",
        icon: CreditCard,
        desc: "The currency buyers pay in, and what they see on their card statement.",
        ownHeader: true,
      },
      {
        key: "discounts",
        label: "Discounts",
        icon: Percent,
        desc: "Codes buyers can type at checkout, and which of this event's tickets take them.",
        ownHeader: true,
      },
      {
        key: "seating",
        label: "Seating",
        icon: Armchair,
        desc: "Sell assigned seats from one of the venue's seat maps: sections, rows and chairs.",
        ownHeader: true,
      },
      {
        key: "expo",
        label: "Exhibitor Floor",
        icon: Store,
        desc: "Sell exhibitor booths from one of the venue's hall plans: stalls, zones and aisles.",
        ownHeader: true,
      },
      {
        key: "offerings",
        label: "Offerings",
        icon: Package,
        desc: "Add-ons and choices buyers pick at checkout, optionally priced and ticket-based.",
        ownHeader: true,
      },
      {
        key: "packages",
        label: "Packages",
        icon: Gem,
        desc: "Premium bundles: VIP tiers with their own inclusions and pricing, sold from this event's packages page.",
        ownHeader: true,
        showIf: (e, ctx) => !!ctx?.isEnabled?.(PACKAGES_ADDON_ID),
      },
      {
        key: "packagespage",
        label: "Packages Page",
        icon: Gem,
        desc: "The standalone page your packages sell from: its copy, its sections, and its own design.",
        ownHeader: true,
        showIf: (e, ctx) => !!ctx?.isEnabled?.(PACKAGES_ADDON_ID),
      },
      {
        key: "ctas",
        label: "Call to action",
        icon: MousePointerClick,
        desc: "The buttons on your tickets card. Get Tickets is always there; add your own beneath it for waitlists, enquiries, or sponsor packs.",
        ownHeader: true,
      },
      {
        key: "ticketselection",
        label: "Ticket Selection",
        icon: Armchair,
        desc: "Offer two routes on the tickets card: seat selection via the seating plan, or selection by price.",
        ownHeader: true,
      },
      {
        key: "express",
        label: "Express Lane",
        icon: Zap,
        desc: "A 2-click checkout: buyers pick a ticket and go straight to payment.",
        ownHeader: true,
      },
      {
        key: "purchasedisclaimer",
        label: "Purchase Disclaimer",
        icon: ShieldCheck,
        desc: "The last thing buyers see before they pay. They acknowledge it to continue.",
        ownHeader: true,
      },
      {
        key: "slots",
        label: "Slots",
        icon: CalendarClock,
        desc: "Let buyers book a time slot at checkout. Each with its own capacity, price, and rules.",
        ownHeader: true,
      },
      {
        key: "purchasables",
        label: "Purchasables",
        icon: ShoppingBag,
        desc: "Conditional add-ons shown after ticket details. Surfaced only when your rules (slot, ticket, quantity…) match.",
        ownHeader: true,
      },
      {
        key: "ticketrules",
        label: "Ticket Rules",
        icon: SlidersHorizontal,
        desc: "Turn project-wide ticketing features (early-bird, donations, reserved seating…) on for this event.",
        ownHeader: true,
      },
      {
        key: "earlybird",
        label: "Early-bird",
        icon: Timer,
        desc: "Discount the ticket price during a limited window.",
        ownHeader: true,
        showIf: (e) => !!e.ticketRules?.earlybird,
      },
      {
        key: "donation",
        label: "Donations",
        icon: Heart,
        desc: "Ask buyers to add a donation at checkout.",
        ownHeader: true,
        showIf: (e) => !!e.ticketRules?.donation,
      },
      {
        key: "accesscode",
        label: "Access Codes",
        icon: KeyRound,
        desc: "Hide tickets behind a code buyers unlock on the page.",
        ownHeader: true,
        showIf: (e) => !!e.ticketRules?.accessCode,
      },
      {
        key: "reserved",
        label: "Reserved Seating",
        icon: Armchair,
        desc: "Hold back a block of tickets from public sale.",
        ownHeader: true,
        showIf: (e) => !!e.ticketRules?.reservedSeating,
      },
      {
        key: "group",
        label: "Group Orders",
        icon: Users,
        desc: "Buy a block and dispense a ticket to each attendee's email.",
        ownHeader: true,
        showIf: (e) => !!e.ticketRules?.groupPurchase,
      },
      {
        key: "bundles",
        label: "Bundles",
        icon: Package,
        desc: "Sell several tickets together as one purchase.",
        ownHeader: true,
        showIf: (e) => !!e.ticketRules?.bundles,
      },
      {
        key: "releases",
        label: "Batched Releases",
        icon: Layers,
        desc: "Split this event's tickets into waves, per ticket, or across several tickets at once.",
        ownHeader: true,
      },
      {
        key: "waitingroom",
        label: "Waiting Room",
        icon: Hourglass,
        desc: "Line buyers up when a popular event goes on sale, and let them in a few at a time.",
        ownHeader: true,
      },
      {
        key: "memberships",
        label: "Memberships",
        icon: BadgeCheck,
        desc: "Enable membership plans for this event. Members get the plan's discount here.",
        ownHeader: true,
      },
    ],
  },
  // Extracted out of Tickets and kept ungrouped on purpose: each of these is a
  // top-level entry in its own right, and bucketing them back under a heading
  // recreated the oversized Tickets list they were pulled out of.
  {
    group: null,
    items: [
      {
        key: "orders",
        label: "Orders & Attendees",
        icon: ShoppingBag,
        desc: "Who bought tickets, what they paid, and the order policy governing refunds and transfers.",
        ownHeader: true,
      },
    ],
  },
  {
    group: null,
    items: [
      {
        key: "invoices",
        label: "Invoices & Receipts",
        icon: Receipt,
        desc: "The invoice profile behind this event's tax documents and what prints on every receipt.",
        ownHeader: true,
      },
    ],
  },
  {
    group: null,
    items: [
      {
        key: "resale",
        label: "Anti-scalping & Resale",
        icon: ShieldAlert,
        desc: "Rules on names, ID checks, transfers and how many one buyer can take.",
        ownHeader: true,
      },
    ],
  },
  {
    group: null,
    items: [
      {
        key: "currency",
        label: "Multi-currency",
        icon: Coins,
        desc: "Other currencies buyers can choose to pay in, with their rates.",
        ownHeader: true,
      },
    ],
  },
  {
    group: null,
    items: [
      {
        key: "pricing",
        label: "Dynamic Pricing",
        icon: TrendingUp,
        desc: "Demand-based rules that move the ticket price as the event sells through.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Sponsorship",
    items: [
      {
        key: "sponsors",
        label: "Sponsor Spots",
        icon: Handshake,
        desc: "The sponsorship spots this event offers, and who has taken them, filled by hand as deals close.",
        ownHeader: true,
      },
      {
        key: "sponsorenquiries",
        label: "Sponsor Enquiries",
        icon: Inbox,
        desc: "Interest from your sponsorship page. Talk it through off-platform, then fill the spot here.",
        ownHeader: true,
      },
      {
        key: "sponsorpage",
        label: "Sponsor Page",
        icon: Globe,
        desc: "A shareable prospectus: your open spots, how to reach you, and an interest form you design.",
        ownHeader: true,
      },
      {
        key: "sponsordisplay",
        label: "Sponsor Display",
        icon: LayoutTemplate,
        desc: "How sponsors appear on your event page, and whether it invites new ones.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Registration",
    items: [
      {
        key: "rsvp",
        label: "RSVP Options",
        icon: MailCheck,
        desc: "Let attendees respond to your event. Set how RSVPs are collected, capped, and confirmed.",
        ownHeader: true,
      },
      {
        key: "questions",
        label: "Custom Questions",
        icon: ClipboardList,
        desc: "Collect exactly what you need at registration.",
        ownHeader: true,
      },
      {
        key: "regsettings",
        label: "Registration Settings",
        icon: SlidersHorizontal,
        desc: "Approval, waitlist, and what attendees see while registering.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Check-in",
    items: [
      {
        key: "checkinoptions",
        label: "Check-in options",
        icon: ScanLine,
        desc: "QR on tickets, wallet passes, self check-in, and how staff admit attendees.",
        ownHeader: true,
      },
      {
        key: "gateszones",
        label: "Multi-gate & Zones",
        icon: MapIcon,
        desc: "Create the entrances and restricted areas for this event, turn them on or off, or remove them.",
        ownHeader: true,
      },
      {
        key: "sessions",
        label: "Sessions",
        icon: Clock,
        desc: "Break this event into sessions staff can check attendees into separately.",
        ownHeader: true,
      },
      {
        key: "doorkiosk",
        label: "Door Sales & Kiosk",
        icon: DoorOpen,
        desc: "On-site sales, self-service kiosk, and tap-to-enter for this event.",
        ownHeader: true,
      },
      {
        key: "badge",
        label: "Badge Printing",
        icon: IdCard,
        desc: "Print attendee passes for this event and choose the design they print on.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Communication",
    items: [
      {
        key: "communication",
        label: "Communication",
        icon: MessagesSquare,
        desc: "A group chat for this event's ticket buyers. Opens when you publish and grows as tickets sell. Attendees use it from their members portal.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Sharing",
    items: [
      {
        key: "url",
        label: "Event link",
        icon: Link2,
        desc: "The address guests open to see and book this event.",
        ownHeader: true,
      },
      {
        key: "seo",
        label: "SEO & Sharing",
        icon: Share2,
        desc: "How your event looks in search results and when its link is shared.",
      },
      {
        key: "calendar",
        label: "Add to Calendar",
        icon: CalendarCheck,
        desc: "Let attendees save your event to their calendar with one tap.",
      },
      {
        key: "embed",
        label: "Embeddable Widget",
        icon: Code,
        desc: "Show this event on your own website, with a button to the event page where guests book.",
      },
      {
        key: "localization",
        label: "Localization",
        icon: Languages,
        desc: "Let guests read the event page in their own language.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Team",
    items: [
      {
        key: "team",
        label: "Co-hosts & Admins",
        icon: UserCog,
        desc: "Invite people to help run this event. Co-hosts are named on the event page.",
        ownHeader: true,
      },
    ],
  },
  {
    group: "Settings",
    items: [
      {
        key: "visibility",
        label: "Visibility",
        icon: Eye,
        desc: "Control who can find and access your event.",
        ownHeader: true,
      },
      {
        key: "timezone",
        label: "Time-zone",
        icon: Globe,
        desc: "Show every attendee the right time.",
        ownHeader: true,
      },
      {
        key: "hybrid",
        label: "Hybrid Mode",
        icon: Video,
        desc: "Whether guests come in person, join online, or either.",
        ownHeader: true,
      },
      {
        key: "recurring",
        label: "Recurring Events",
        icon: Repeat,
        desc: "Repeat this event on a schedule.",
      },
    ],
  },
];

export const SECTIONS = {
  overview: OverviewSection,
  draftcheck: DraftCheckSection,
  alerts: AlertsSection,
  versions: VersionsSection,
  basics: BasicsSection,
  cover: CoverMediaSection,
  description: RichDescriptionsSection,
  highlights: HighlightsSection,
  schedule: ScheduleSection,
  faq: FaqSection,
  notes: PageNotesSection,
  disclaimer: PageDisclaimerSection,
  video: OnDemandVideoSection,
  infographics: InfographicsSection,
  guests: GuestsSection,
  speakers: EventSpeakersSection,
  sponsors: EventSponsorSpotsSection,
  sponsorenquiries: EventSponsorEnquiriesSection,
  sponsorpage: EventSponsorPageSection,
  sponsordisplay: EventSponsorDisplaySection,
  location: LocationTimeSection,
  map: MapDirectionsSection,
  guidelines: GuidelinesSection,
  stays: EventStaysSection,
  tickets: EventTicketsSection,
  offerings: OfferingsSection,
  packages: EventPackagesSection,
  packagespage: EventPackagesPageSection,
  ctas: EventCtasSection,
  ticketselection: TicketSelectionSection,
  express: ExpressLaneSection,
  purchasedisclaimer: PurchaseDisclaimerSection,
  slots: SlotsSection,
  purchasables: PurchasablesSection,
  discounts: EventDiscountsSection,
  earlybird: EventEarlybirdSection,
  donation: EventDonationSection,
  accesscode: EventAccessCodesSection,
  reserved: EventReservedSection,
  seating: EventSeatingSection,
  expo: EventExpoSection,
  group: EventGroupSection,
  bundles: EventBundlesSection,
  releases: EventReleasesSection,
  waitingroom: EventWaitingRoomSection,
  payments: PaymentsSection,
  orders: EventOrdersSection,
  invoices: EventInvoicesSection,
  resale: EventResaleSection,
  currency: EventCurrenciesSection,
  pricing: EventPricingSection,
  ticketrules: TicketRulesSection,
  memberships: EventMembershipsSection,
  communication: EventCommunicationSection,
  rsvp: RsvpOptionsSection,
  questions: CustomQuestionsSection,
  regsettings: RegistrationSettingsSection,
  checkinoptions: CheckinOptionsSection,
  gateszones: GatesZonesSection,
  sessions: SessionsSection,
  doorkiosk: DoorKioskSection,
  badge: EventBadgeSection,
  url: CustomUrlSection,
  seo: SeoSharingSection,
  calendar: AddToCalendarSection,
  embed: EmbeddableWidgetSection,
  localization: LocalizationSection,
  team: CoHostsAdminsSection,
  visibility: VisibilitySection,
  timezone: TimezoneSupportSection,
  hybrid: HybridModeSection,
  recurring: RecurringEventsSection,
};
