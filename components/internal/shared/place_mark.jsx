"use client";

import { useMemo } from "react";
import {
  Accessibility,
  ArrowUpDown,
  Baby,
  Banknote,
  BatteryCharging,
  Beer,
  Bike,
  Bus,
  CarTaxiFront,
  ChartNoAxesColumnIncreasing,
  Cigarette,
  CircleParking,
  Coffee,
  Cross,
  Crown,
  Disc3,
  DoorOpen,
  EvCharger,
  Fence,
  FireExtinguisher,
  Flame,
  GlassWater,
  HeartPulse,
  Info,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  MicVocal,
  Monitor,
  Moon,
  MoveUpRight,
  Music,
  PackageSearch,
  Popcorn,
  Route,
  ScanLine,
  Shield,
  Shirt,
  ShoppingBag,
  SlidersVertical,
  Sofa,
  Speaker,
  SquareParking,
  Ticket,
  Toilet,
  TrainFront,
  TrendingUp,
  Utensils,
  Video,
  VolumeX,
  Wifi,
} from "lucide-react";

import { fitsUpright } from "@/lib/seating/outline";
import { layoutPlaces, placeName } from "@/lib/seating/places";
import { cn } from "@/lib/utils";

const ICONS = {
  gate: DoorOpen,
  entrance: LogIn,
  exit: LogOut,
  "fire-exit": Flame,
  "accessible-entrance": Accessibility,
  "vip-entrance": Crown,
  stairs: ChartNoAxesColumnIncreasing,
  escalator: MoveUpRight,
  lift: ArrowUpDown,
  ramp: TrendingUp,
  washroom: Toilet,
  "accessible-washroom": Accessibility,
  "family-room": Baby,
  cloakroom: Shirt,
  lockers: Lock,
  water: GlassWater,
  atm: Banknote,
  charging: BatteryCharging,
  "quiet-room": VolumeX,
  "prayer-room": Moon,
  "smoking-area": Cigarette,
  wifi: Wifi,
  food: Utensils,
  bar: Beer,
  coffee: Coffee,
  snacks: Popcorn,
  merch: ShoppingBag,
  lounge: Sofa,
  "first-aid": Cross,
  information: Info,
  "box-office": Ticket,
  security: Shield,
  "ticket-check": ScanLine,
  defibrillator: HeartPulse,
  "fire-extinguisher": FireExtinguisher,
  "meeting-point": MapPin,
  "lost-property": PackageSearch,
  parking: CircleParking,
  "accessible-parking": SquareParking,
  "bike-parking": Bike,
  "ev-charging": EvCharger,
  taxi: CarTaxiFront,
  bus: Bus,
  train: TrainFront,
  "second-stage": MicVocal,
  catwalk: Route,
  screen: Monitor,
  "dj-booth": Disc3,
  "sound-desk": SlidersVertical,
  camera: Video,
  speakers: Speaker,
  "dance-floor": Music,
  barrier: Fence,
};

export function PlaceIcon({ kind, className }) {
  const Icon = ICONS[kind] ?? MapPin;
  return <Icon aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0", className)} />;
}

export const MARKER = 24;

// A place that's one size on screen: its icon, with its own name under it.
export function PlaceMarker({ place, named = Boolean(place.label) }) {
  return (
    <>
      <span className="flex h-6 w-6 items-center justify-center rounded-md border border-border-strong bg-surface-card text-foreground">
        <PlaceIcon kind={place.kind} />
      </span>
      {named ? (
        <span className="absolute left-1/2 top-full mt-px -translate-x-1/2 whitespace-nowrap rounded-sm bg-surface-card px-1 text-[11px] font-medium leading-[14px] text-foreground">
          {place.label}
        </span>
      ) : null}
    </>
  );
}

// A place that takes up floor. Its name stays upright however it's turned; `width` and `height` are its size in pixels, when they're known.
export function PlaceArea({ place, width, height }) {
  const name = placeName(place);
  const box = { width, height, rotation: place.rotation };
  const roomFor = (across, down) => !width || fitsUpright(box, across, down);
  return (
    <>
      <span className="absolute inset-0 rounded-sm border border-border-strong bg-surface-strong" style={{ transform: place.rotation ? `rotate(${place.rotation}deg)` : undefined }} />
      <span className="relative flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-foreground">
        {roomFor(16, 16) ? <PlaceIcon kind={place.kind} /> : null}
        {roomFor(name.length * 6.3 + 24, 16) ? name : null}
      </span>
    </>
  );
}

// Everything that isn't a seat, over a map people only read. The map underneath still takes every click.
export function PlacesLayer({ places, view, size, aspect }) {
  const shown = useMemo(() => layoutPlaces(places, view, size, aspect, { icon: MARKER }), [places, view, size, aspect]);
  if (!shown.length) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {shown.map(({ place, x, y, named, width, height }) => (
        <div
          key={place.id}
          className="absolute flex items-center justify-center"
          style={{ left: x, top: y, width, height, transform: "translate(-50%, -50%)" }}
        >
          {width ? <PlaceArea place={place} width={width} height={height} /> : <PlaceMarker place={place} named={named} />}
        </div>
      ))}
    </div>
  );
}
