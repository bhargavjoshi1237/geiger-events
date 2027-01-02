"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import * as echarts from "echarts/core";
import { CustomChart } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { useTheme } from "next-themes";

import { aspectRatio, isInside } from "@/lib/seating/geometry";
import { boundsOf, buildingOf, fitsUpright, pathOf, rowEnds, sectionOutlines, stageOf } from "@/lib/seating/outline";
import { layoutPlaces, placeKind, placeName } from "@/lib/seating/places";
import { isTraced, nameSpot, tracedOutline } from "@/lib/seating/traced";
import {
  CHAIRS_SPAN,
  clampView,
  fitView,
  frameSeats,
  frameShapes,
  MIN_SPAN,
  seatOpacity,
  seatsInView,
  viewWindow,
  zoomAt,
} from "@/lib/seating/viewport";
import { cn } from "@/lib/utils";

import { MARKER, PlacesLayer } from "./place_mark";
import { chairShapes, DEFAULT_INK, groundColor, readInk, storefrontSeries } from "./venue_chart_storefront";

echarts.use([CustomChart, GridComponent, CanvasRenderer]);

// Many chairs as one shape, so a whole arena is drawn in the same frame as the map under it.
echarts.graphic.registerShape(
  "chairs",
  echarts.graphic.extendShape({
    shape: { at: [], r: 0, square: false },
    buildPath(ctx, { at, r, square }) {
      const c = r * 0.36;
      for (const [x, y] of at) {
        if (!square) {
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
          continue;
        }
        ctx.moveTo(x - r + c, y - r);
        for (const [ax, ay, bx, by] of [[r, -r, r, -r + c], [r, r, r - c, r], [-r, r, -r, r - c], [-r, -r, -r + c, -r]]) {
          ctx.lineTo(x + ax - Math.sign(ax) * (bx === ax ? c : 0), y + ay - Math.sign(ay) * (by === ay ? c : 0));
          ctx.quadraticCurveTo(x + ax, y + ay, x + bx, y + by);
        }
        ctx.closePath();
      }
    },
  }),
);

export const SEAT_COLOR = {
  available: "#6e6e6e",
  selected: "#3b82f6",
  sold: "#2a2a2a",
  held: "#f59e0b",
  blocked: "#a78bfa",
  accessible: "#38bdf8",
  filtered: "#242424",
};

const INTERACTIVE = new Set(["available", "selected", "blocked"]);

const NONE = [];

const SEAT_FILL = 0.62;

const CAMERA_MS = 420;

// As far as a buyer can zoom in: chairs this many pixels apart.
const WIDEST_PITCH = 52;

const toRadians = (deg) => (-(Number(deg) || 0) * Math.PI) / 180;

const hexAlpha = (hex, alpha) => {
  const value = String(hex || "").replace("#", "");
  if (value.length !== 6) return hex;
  const n = parseInt(value, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

export const VenueChart = forwardRef(function VenueChart({
  sections = [],
  seats = [],
  field = null,
  // The building round the seats, from the map's settings; only the buyer's map draws it.
  decor = null,
  // Gates, washrooms, stages and the like, shown over the map; an editor that draws its own leaves this out.
  places = NONE,
  aspect = "16/10",
  seatState,
  seatColors,
  // Optional: a colour for one seat, such as its price level or hold; null falls back to its state's colour.
  seatColorOf,
  seatInteractive = (state) => INTERACTIVE.has(state),
  onSeatClick,
  // Optional: return true to handle a click on a section yourself instead of zooming to it.
  onSectionClick,
  // { available, price, unit } per section; `unit` replaces "seat" for zones sold by number.
  sectionMeta,
  disabledSectionIds,
  // What hovering a chair, or a section, says: a string, { title, detail }, or for a chair { place: [[word, value]], name, price, notes, color }.
  seatLabel,
  sectionLabel,
  colorBySectionId,
  // Off where the screen puts its own names over the sections; a function answers for each section.
  showNames = true,
  formatPrice,
  seatPitch = 1.2,
  className,
  onHoverSection,
  onViewChange,
  panDisabled = false,
  // The finished look buyers see, drawn by venue_chart_storefront; the organiser's screens keep the plain one.
  storefront = false,
}, ref) {
  const rootRef = useRef(null);
  const hostRef = useRef(null);
  const chartRef = useRef(null);
  const ar = aspectRatio(aspect);

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [userView, setUserView] = useState(null);
  const [hover, setHover] = useState(null);
  const drag = useRef(null);
  const pointers = useRef(new Map());
  const pinch = useRef(null);

  const viewAspect = size.height > 0 ? size.width / size.height : ar;

  // The shape of each section. On an organiser's map only the ones traced from the venue's plan have one; the rest are plain boxes.
  const outlines = useMemo(
    () => (storefront ? sectionOutlines(sections, aspect) : new Map(sections.filter(isTraced).map((s) => [s.id, tracedOutline(s, aspect)]))),
    [storefront, sections, aspect],
  );
  const building = useMemo(() => buildingOf(storefront ? decor : null, aspect), [storefront, decor, aspect]);
  const stage = useMemo(() => (storefront ? stageOf(field, outlines, aspect) : null), [storefront, field, outlines, aspect]);
  // Where the map starts and resets to: the venue itself for buyers, the whole canvas for organisers, who place things on it.
  const home = useMemo(() => {
    const whole = fitView(aspect, viewAspect);
    if (!storefront) return whole;
    const spots = places.map((place) => [place.x * ar, place.y]);
    return frameShapes([...outlines.values(), ...building.areas.map((area) => area.points), stage?.points ?? [], spots], viewAspect, 0.03) ?? whole;
  }, [aspect, ar, viewAspect, storefront, outlines, building, stage, places]);
  const minSpan = storefront ? Math.max(MIN_SPAN, (size.height * seatPitch) / WIDEST_PITCH) : MIN_SPAN;

  const resolve = useCallback(
    (current) => clampView(current ?? home, aspect, viewAspect, minSpan),
    [home, aspect, viewAspect, minSpan],
  );
  const view = useMemo(() => resolve(userView), [resolve, userView]);
  const window_ = useMemo(() => viewWindow(view, viewAspect), [view, viewAspect]);
  const opacity = seatOpacity(view.spanY);

  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const raf = useRef(0);
  const stopCamera = useCallback(() => {
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = 0;
  }, []);
  useEffect(() => stopCamera, [stopCamera]);

  const animateTo = useCallback(
    (target, { settle = false } = {}) => {
      stopCamera();
      const to = clampView(target, aspect, viewAspect, minSpan);
      const from = viewRef.current;
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

      const arrive = () => setUserView(settle ? null : to);
      if (!from || reduced) {
        arrive();
        return;
      }

      const ratio = to.spanY / from.spanY;
      const travel = Math.hypot(to.cx - from.cx, to.cy - from.cy);
      if (Math.abs(Math.log(ratio)) < 0.02 && travel < to.spanY * 0.02) {
        arrive();
        return;
      }

      const start = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - start) / CAMERA_MS);
        const eased = 1 - (1 - t) ** 3;
        setUserView({
          cx: from.cx + (to.cx - from.cx) * eased,
          cy: from.cy + (to.cy - from.cy) * eased,
          spanY: from.spanY * ratio ** eased,
        });
        if (t < 1) {
          raf.current = requestAnimationFrame(tick);
          return;
        }
        raf.current = 0;
        arrive();
      };
      raf.current = requestAnimationFrame(tick);
    },
    [aspect, viewAspect, minSpan, stopCamera],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const chart = echarts.init(host, null, { renderer: "canvas" });
    chartRef.current = chart;

    const measure = () => {
      const box = host.getBoundingClientRect();
      setSize({ width: box.width, height: box.height });
      chart.resize();
    };
    measure();

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(host);

    return () => {
      observer?.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  const toUnits = useCallback(
    (clientX, clientY) => {
      const host = hostRef.current;
      if (!host) return null;
      const box = host.getBoundingClientRect();
      if (!box.width || !box.height) return null;
      return {
        x: window_.xMin + ((clientX - box.left) / box.width) * window_.spanX,
        y: window_.yMin + ((clientY - box.top) / box.height) * window_.spanY,
      };
    },
    [window_],
  );

  const onWheel = useCallback(
    (event) => {
      event.preventDefault();
      stopCamera();
      const anchor = toUnits(event.clientX, event.clientY);
      const factor = Math.exp(-event.deltaY * 0.0016);
      setUserView((current) => zoomAt(resolve(current), factor, anchor, aspect, viewAspect, minSpan));
    },
    [toUnits, resolve, aspect, viewAspect, minSpan, stopCamera],
  );

  const onPointerDown = useCallback(
    (event) => {
      const host = hostRef.current;
      if (!host || panDisabled) return;
      stopCamera();
      host.setPointerCapture?.(event.pointerId);
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()];
        pinch.current = {
          distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          spanY: view.spanY,
        };
        drag.current = null;
        return;
      }
      drag.current = {
        clientX: event.clientX,
        clientY: event.clientY,
        cx: view.cx,
        cy: view.cy,
        moved: false,
      };
    },
    [view, panDisabled, stopCamera],
  );

  const onPointerMove = useCallback(
    (event) => {
      if (pointers.current.has(event.pointerId)) {
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }

      if (pinch.current && pointers.current.size >= 2) {
        const [a, b] = [...pointers.current.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const anchor = toUnits((a.x + b.x) / 2, (a.y + b.y) / 2);
        const factor = distance / pinch.current.distance;
        const spanY = pinch.current.spanY;
        setUserView((current) =>
          zoomAt({ ...resolve(current), spanY }, factor, anchor, aspect, viewAspect, minSpan),
        );
        return;
      }

      const gesture = drag.current;
      if (!gesture) return;
      const host = hostRef.current;
      const box = host?.getBoundingClientRect();
      if (!box?.width) return;
      const dx = ((event.clientX - gesture.clientX) / box.width) * window_.spanX;
      const dy = ((event.clientY - gesture.clientY) / box.height) * window_.spanY;
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) gesture.moved = true;
      const { cx, cy } = gesture;
      setUserView((current) =>
        clampView({ ...resolve(current), cx: cx - dx, cy: cy - dy }, aspect, viewAspect, minSpan),
      );
    },
    [toUnits, resolve, window_, aspect, viewAspect, minSpan],
  );

  const endPointer = useCallback((event) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) {
      setTimeout(() => {
        drag.current = null;
      }, 0);
    }
  }, []);

  const visibleSeats = useMemo(
    () => (opacity > 0 ? seatsInView(seats, window_, aspect, 0.05) : []),
    [opacity, seats, window_, aspect],
  );

  const palette = useMemo(() => ({ ...SEAT_COLOR, ...(seatColors || {}) }), [seatColors]);
  const { resolvedTheme } = useTheme();
  const light = resolvedTheme === "light";

  // The theme's class lands on the page just after this renders, so its colours are read a frame later.
  const [ink, setInk] = useState(DEFAULT_INK);
  useEffect(() => {
    if (!storefront) return undefined;
    const frame = requestAnimationFrame(() => {
      if (rootRef.current) setInk(readInk(rootRef.current));
    });
    return () => cancelAnimationFrame(frame);
  }, [storefront, resolvedTheme]);

  // A traced plan's blocks stand too close together for row letters between them.
  const rows = useMemo(
    () => (storefront ? rowEnds(seats, sections.filter((section) => !isTraced(section)), outlines, aspect) : NONE),
    [storefront, seats, sections, outlines, aspect],
  );
  const chosen = useMemo(
    () => (storefront ? seats.filter((seat) => seatState?.(seat) === "selected") : NONE),
    [storefront, seats, seatState],
  );

  const option = useMemo(() => {
    const frame = {
      animation: false,
      backgroundColor: "transparent",
      grid: { left: 0, right: 0, top: 0, bottom: 0, containLabel: false },
      xAxis: {
        type: "value",
        min: window_.xMin,
        max: window_.xMax,
        show: false,
        axisPointer: { show: false },
      },
      yAxis: {
        inverse: true,
        type: "value",
        min: window_.yMin,
        max: window_.yMax,
        show: false,
        axisPointer: { show: false },
      },
    };

    if (storefront) {
      return {
        ...frame,
        backgroundColor: groundColor(ink),
        series: storefrontSeries({
          ink,
          ar,
          building,
          stage,
          field,
          sections,
          outlines,
          rows,
          chosen,
          seats: visibleSeats,
          seatState,
          seatColorOf,
          colorBySectionId,
          hoverId: hover?.id,
          fade: opacity,
          scale: size.height / window_.spanY,
          view: window_,
          seatPitch,
        }),
      };
    }

    const sectionData = sections.map((section) => {
      const band = colorBySectionId?.[section.id];
      const meta = sectionMeta?.(section) || {};
      const disabled = disabledSectionIds?.has(section.id) || meta.available === 0;
      return {
        value: [
          (Number(section.x) || 0) * ar,
          Number(section.y) || 0,
          (Number(section.width) || 0) * ar,
          Number(section.height) || 0,
        ],
        section,
        band,
        meta,
        disabled,
      };
    });

    const series = [];

    if (field && field.shape !== "none" && Number(field.width) > 0) {
      series.push({
        type: "custom",
        silent: true,
        z: 1,
        data: [
          [
            (Number(field.x) || 0) * ar,
            Number(field.y) || 0,
            (Number(field.width) || 0) * ar,
            Number(field.height) || 0,
          ],
        ],
        renderItem: (params, api) => {
          const topLeft = api.coord([api.value(0), api.value(1)]);
          const bottomRight = api.coord([
            api.value(0) + api.value(2),
            api.value(1) + api.value(3),
          ]);
          return {
            type: field.shape === "ellipse" ? "ellipse" : "rect",
            shape:
              field.shape === "ellipse"
                ? {
                    cx: (topLeft[0] + bottomRight[0]) / 2,
                    cy: (topLeft[1] + bottomRight[1]) / 2,
                    rx: Math.abs(bottomRight[0] - topLeft[0]) / 2,
                    ry: Math.abs(bottomRight[1] - topLeft[1]) / 2,
                  }
                : {
                    x: topLeft[0],
                    y: topLeft[1],
                    width: bottomRight[0] - topLeft[0],
                    height: bottomRight[1] - topLeft[1],
                    r: 4,
                  },
            style: light
              ? { fill: "#e4e4e7", stroke: "#d4d4d8", lineWidth: 1 }
              : { fill: "#242424", stroke: "#474747", lineWidth: 1 },
          };
        },
      });
    }

    series.push({
      type: "custom",
      z: 2,
      data: sectionData,
      renderItem: (params, api) => {
        const item = sectionData[params.dataIndex];
        if (!item) return null;
        const topLeft = api.coord([api.value(0), api.value(1)]);
        const bottomRight = api.coord([
          api.value(0) + api.value(2),
          api.value(1) + api.value(3),
        ]);
        const width = bottomRight[0] - topLeft[0];
        const height = bottomRight[1] - topLeft[1];
        const colour = item.band?.hex || "#6e6e6e";
        const isHovered = hover?.kind === "section" && hover.id === item.section.id;

        const alpha = item.disabled ? 0.1 : (isHovered ? 0.42 : 0.24) * (1 - opacity * 0.55);

        const look = {
          fill: hexAlpha(colour, alpha),
          stroke: hexAlpha(colour, item.disabled ? 0.2 : 0.65),
          lineWidth: isHovered ? 2 : 1,
        };
        const shape = outlines.get(item.section.id);
        const [nameX, nameY] = shape ? api.coord(nameSpot(item.section, ar)) : [topLeft[0] + width / 2, topLeft[1] + height / 2];
        const children = [
          shape
            ? { type: "polygon", shape: { points: shape.map((p) => api.coord(p)) }, style: look }
            : {
                type: "group",
                rotation: toRadians(item.section.rotation),
                originX: topLeft[0] + width / 2,
                originY: topLeft[1] + height / 2,
                children: [{ type: "rect", shape: { x: topLeft[0], y: topLeft[1], width, height, r: 3 }, style: look }],
              },
        ];

        // Names stay upright however the section is turned.
        const name = item.section.name || "";
        const named = typeof showNames === "function" ? showNames(item.section) : showNames;
        if (named && opacity < 0.6 && fitsUpright({ width, height, rotation: item.section.rotation }, name.length * 6.4 + 4, 13)) {
          children.push({
            type: "text",
            style: {
              x: nameX,
              y: nameY,
              text: name,
              textAlign: "center",
              textVerticalAlign: "middle",
              fill: item.disabled ? (light ? "#a1a1aa" : "#737373") : (light ? "#3f3f46" : "#e7e7e7"),
              fontSize: 11,
              fontWeight: 500,
            },
          });
        }

        return { type: "group", children };
      },
    });

    if (visibleSeats.length) {
      const radius = Math.max(1.4, (seatPitch * SEAT_FILL * (size.height / window_.spanY)) / 2);
      const byColour = new Map();
      const chosenOnes = [];
      let hovered = null;
      for (const seat of visibleSeats) {
        const state = seatState?.(seat) || "available";
        const colour = seatColorOf?.(seat, state) || palette[state] || palette.available;
        const at = [(Number(seat.x) || 0) * ar, Number(seat.y) || 0];
        if (state === "selected") chosenOnes.push({ at, colour });
        else if (hover?.kind === "seat" && hover.id === seat.id) hovered = { at, colour };
        else if (byColour.has(colour)) byColour.get(colour).push(at);
        else byColour.set(colour, [at]);
      }
      const dot = (cx, cy, r, style) => ({ type: "circle", shape: { cx, cy, r }, style: { opacity, ...style } });
      series.push({
        type: "custom",
        z: 3,
        data: [[0, 0]],
        renderItem: (params, api) => ({
          type: "group",
          children: [
            ...[...byColour].flatMap(([fill, at]) => chairShapes({ at: at.map((p) => api.coord(p)), r: radius, style: { fill, opacity } })),
            ...(hovered ? [dot(...api.coord(hovered.at), radius * 1.35, { fill: hovered.colour, stroke: light ? "#18181b" : "#f8fafc", lineWidth: 1.25 })] : []),
            ...chosenOnes.flatMap(({ at, colour }) => {
              const [x, y] = api.coord(at);
              return [
                dot(x, y, radius * 2.2, { fill: hexAlpha(colour, 0.2) }),
                dot(x, y, radius * 1.15, { fill: colour, shadowBlur: 10, shadowColor: hexAlpha(colour, 0.9) }),
              ];
            }),
          ],
        }),
      });
    }

    return { ...frame, series };
  }, [
    ar,
    sections,
    visibleSeats,
    field,
    window_,
    opacity,
    hover,
    colorBySectionId,
    sectionMeta,
    disabledSectionIds,
    seatState,
    seatColorOf,
    seatPitch,
    palette,
    light,
    showNames,
    storefront,
    ink,
    building,
    stage,
    outlines,
    rows,
    chosen,
    size.height,
  ]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setOption(option, { notMerge: true, lazyUpdate: false, silent: true });
  }, [option]);

  useEffect(() => {
    if (!size.width || !size.height) return;
    onViewChange?.(window_);
  }, [window_, size.width, size.height, onViewChange]);

  const hitTest = useCallback(
    (clientX, clientY) => {
      const point = toUnits(clientX, clientY);
      if (!point) return null;

      if (opacity > 0.4) {
        const reach = seatPitch * 0.8;
        let best = null;
        let bestDistance = reach;
        for (const seat of visibleSeats) {
          const distance = Math.hypot((Number(seat.x) || 0) * ar - point.x, (Number(seat.y) || 0) - point.y);
          if (distance < bestDistance) {
            best = seat;
            bestDistance = distance;
          }
        }
        if (best) return { kind: "seat", id: best.id, seat: best, point };
      }

      const marker = layoutPlaces(places, window_, size, aspect, { icon: MARKER }).find((item) => {
        const [dx, dy] = [(point.x - item.place.x * ar) * (size.width / window_.spanX), (point.y - item.place.y) * (size.height / window_.spanY)];
        return !item.width && Math.abs(dx) <= MARKER / 2 && Math.abs(dy) <= MARKER / 2;
      });
      if (marker) return { kind: "place", id: marker.place.id, place: marker.place, point };

      for (let i = sections.length - 1; i >= 0; i -= 1) {
        const section = sections[i];
        const shape = outlines.get(section.id);
        if (shape) {
          if (isInside([point.x, point.y], shape)) return { kind: "section", id: section.id, section, point };
          continue;
        }
        const x = (Number(section.x) || 0) * ar;
        const y = Number(section.y) || 0;
        const width = (Number(section.width) || 0) * ar;
        const height = Number(section.height) || 0;
        const cx = x + width / 2;
        const cy = y + height / 2;
        const angle = ((Number(section.rotation) || 0) * Math.PI) / 180;
        const dx = point.x - cx;
        const dy = point.y - cy;
        const localX = dx * Math.cos(-angle) - dy * Math.sin(-angle);
        const localY = dx * Math.sin(-angle) + dy * Math.cos(-angle);
        if (Math.abs(localX) <= width / 2 && Math.abs(localY) <= height / 2) {
          return { kind: "section", id: section.id, section, point };
        }
      }
      return null;
    },
    [toUnits, opacity, visibleSeats, sections, outlines, ar, seatPitch, places, window_, size, aspect],
  );

  useImperativeHandle(
    ref,
    () => ({
      focusSeats(target) {
        const frame = frameSeats(target || [], aspect, seatPitch);
        if (frame) animateTo(frame);
      },
      fit() {
        animateTo(home, { settle: true });
      },
      toPercent(clientX, clientY) {
        const box = hostRef.current?.getBoundingClientRect();
        if (!box?.width || !box.height) return { x: 0, y: 0 };
        return {
          x: (window_.xMin + ((clientX - box.left) / box.width) * window_.spanX) / ar,
          y: window_.yMin + ((clientY - box.top) / box.height) * window_.spanY,
        };
      },
      toPercentDelta(dx, dy) {
        const box = hostRef.current?.getBoundingClientRect();
        if (!box?.width || !box.height) return { x: 0, y: 0 };
        return {
          x: ((dx / box.width) * window_.spanX) / ar,
          y: (dy / box.height) * window_.spanY,
        };
      },
      // The chair under a screen point, or null when there's none or the chairs are too small to show.
      seatAt(clientX, clientY) {
        const hit = hitTest(clientX, clientY);
        return hit?.kind === "seat" ? hit.seat : null;
      },
      // Every chair inside a box drawn between two screen points, at any zoom.
      seatsInBox(a, b) {
        const from = toUnits(a.x, a.y);
        const to = toUnits(b.x, b.y);
        if (!from || !to) return [];
        const [left, right] = [Math.min(from.x, to.x) / ar, Math.max(from.x, to.x) / ar];
        const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
        return seats.filter((seat) => {
          const x = Number(seat.x) || 0;
          const y = Number(seat.y) || 0;
          return x >= left && x <= right && y >= top && y <= bottom;
        });
      },
    }),
    [aspect, home, seatPitch, window_, ar, animateTo, hitTest, toUnits, seats],
  );

  const onMove = useCallback(
    (event) => {
      onPointerMove(event);
      if (drag.current?.moved || pinch.current) return;
      const hit = hitTest(event.clientX, event.clientY);
      setHover((current) => {
        if (current?.kind === hit?.kind && current?.id === hit?.id) return current;
        return hit;
      });
      if (hit?.kind === "section") onHoverSection?.(hit.section);
      else onHoverSection?.(null);
    },
    [onPointerMove, hitTest, onHoverSection],
  );

  const onClick = useCallback(
    (event) => {
      if (drag.current?.moved) return;
      const hit = hitTest(event.clientX, event.clientY);
      if (!hit) return;

      if (hit.kind === "seat") {
        const state = seatState?.(hit.seat) || "available";
        if (seatInteractive(state)) onSeatClick?.(hit.seat);
        return;
      }
      // A finger can't hover, so tapping a marker is what says its name.
      if (hit.kind === "place") {
        setHover(hit);
        return;
      }
      if (disabledSectionIds?.has(hit.id)) return;
      if (onSectionClick?.(hit.section)) return;
      const section = hit.section;
      const shape = outlines.get(section.id);
      const box = shape
        ? boundsOf([shape])
        : { left: (Number(section.x) || 0) * ar, top: Number(section.y) || 0, width: (Number(section.width) || 0) * ar, height: Number(section.height) || 10 };
      const whole = shape ? Math.max(box.height, box.width / viewAspect) * 1.2 : box.height * 1.9;
      animateTo({
        cx: box.left + box.width / 2,
        cy: box.top + box.height / 2,
        // Close enough for the chairs to show, however big the section is; a standing zone has none.
        spanY: Math.max(6, Math.min(whole, section.kind === "ga" ? Infinity : CHAIRS_SPAN)),
      });
    },
    [hitTest, seatState, seatInteractive, onSeatClick, onSectionClick, disabledSectionIds, ar, outlines, viewAspect, animateTo],
  );

  const hoverLabel = useMemo(() => {
    if (!hover) return null;
    if (hover.kind === "seat") {
      const seat = hover.seat;
      const state = seatState?.(seat) || "available";
      return seatLabel ? seatLabel(seat, state) : `Row ${seat.rowLabel} seat ${seat.seatLabel}`;
    }
    if (hover.kind === "place") return { title: placeName(hover.place), detail: hover.place.label ? placeKind(hover.place.kind).label : "" };
    if (sectionLabel) return sectionLabel(hover.section);
    const meta = sectionMeta?.(hover.section) || {};
    const price = meta.price ? ` · ${meta.price}` : "";
    return `${hover.section.name}${price} · ${meta.available ?? 0} open`;
  }, [hover, seatState, seatLabel, sectionLabel, sectionMeta]);

  const small = useMemo(() => {
    if (!storefront) return null;
    const bounds = boundsOf([...outlines.values(), ...building.areas.map((area) => area.points)]);
    if (!bounds) return null;
    const open = sections.filter((section) => colorBySectionId?.[section.id]);
    return {
      bounds,
      hall: pathOf(building.areas.filter((area) => area.tone === "hall").map((area) => area.points)),
      shut: pathOf(sections.filter((section) => !colorBySectionId?.[section.id]).map((section) => outlines.get(section.id))),
      open: open.map((section) => ({ id: section.id, d: pathOf([outlines.get(section.id)]), hex: colorBySectionId[section.id].hex })),
      stage: stage ? pathOf([stage.points]) : "",
    };
  }, [storefront, outlines, building, sections, colorBySectionId, stage]);

  const pressable = hover && hover.kind !== "place" && (hover.kind === "seat" ? seatInteractive(seatState?.(hover.seat) || "available") : !disabledSectionIds?.has(hover.id));

  return (
    <div ref={rootRef} className={cn("relative min-h-0", storefront && "bg-background text-foreground", className)}>
      <ul className="sr-only">
        {sections.map((section) => {
          const meta = sectionMeta?.(section) || {};
          const available = meta.available ?? 0;
          const unit = meta.unit || "seat";
          return (
            <li key={section.id}>
              {`${section.name || "Section"}: ${available} ${
                available === 1 ? unit : `${unit}s`
              } available${meta.price ? `, ${meta.price}` : ""}${disabledSectionIds?.has(section.id) ? ", unavailable" : ""}`}
            </li>
          );
        })}
        {places.map((place) => (
          <li key={place.id}>{[placeName(place), place.label && placeKind(place.kind).label].filter(Boolean).join(", ")}</li>
        ))}
      </ul>

      <div
        ref={hostRef}
        role="presentation"
        aria-hidden="true"
        className="h-full w-full touch-none select-none"
        style={{ cursor: pressable ? "pointer" : "grab" }}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={(e) => {
          endPointer(e);
          setHover(null);
          onHoverSection?.(null);
        }}
        onClick={onClick}
      />

      <PlacesLayer places={places} view={window_} size={size} aspect={aspect} />

      {hoverLabel && hover?.point ? (
        hoverLabel.place ? (
          <SeatCard at={{ x: (Number(hover.seat.x) || 0) * ar, y: Number(hover.seat.y) || 0 }} in={window_} card={hoverLabel} />
        ) : (
          <HoverLabel point={hover.point} in={window_} label={hoverLabel} />
        )
      ) : null}

      {small && view.spanY < home.spanY * 0.8 ? (
        <MiniMap picture={small} view={window_} onGo={(x, y) => animateTo({ cx: x, cy: y, spanY: view.spanY })} />
      ) : null}

      <ZoomControls
        onZoom={(factor) =>
          animateTo(zoomAt(view, factor, { x: view.cx, y: view.cy }, aspect, viewAspect, minSpan))
        }
        onReset={() => animateTo(home, { settle: true })}
      />
    </div>
  );
});

// Slides along with the pointer and drops below it near the top, so it's never cut off by the map's edge.
function HoverLabel({ point, in: view, label }) {
  const left = Math.min(100, Math.max(0, ((point.x - view.xMin) / view.spanX) * 100));
  const top = ((point.y - view.yMin) / view.spanY) * 100;
  const { title, detail } = typeof label === "string" ? { title: label } : label;
  return (
    <div
      className="pointer-events-none absolute z-20 w-max max-w-[17rem] break-words rounded-lg border border-border bg-surface-card px-3 py-2 text-foreground shadow-md"
      style={{ left: `${left}%`, top: `${top}%`, transform: `translate(-${left}%, ${top < 38 ? "1.1rem" : "calc(-100% - 1.1rem)"})` }}
    >
      <p className="text-xs font-medium tabular-nums">{title}</p>
      {detail ? <p className="mt-0.5 text-xs tabular-nums text-text-secondary">{detail}</p> : null}
    </div>
  );
}

// One chair, read like the ticket for it: where it is, then what it costs, then anything to know first. It stands beside the chair, on whichever side has room.
function SeatCard({ at, in: view, card }) {
  const left = Math.min(100, Math.max(0, ((at.x - view.xMin) / view.spanX) * 100));
  const top = Math.min(100, Math.max(0, ((at.y - view.yMin) / view.spanY) * 100));
  return (
    <div
      className="pointer-events-none absolute z-20 w-60 max-w-[46%] overflow-hidden rounded-md border border-border bg-surface-card text-foreground shadow-lg"
      style={{ left: `${left}%`, top: `${top}%`, transform: `translate(${left > 50 ? "calc(-100% - 1.25rem)" : "1.25rem"}, -${top}%)` }}
    >
      <span aria-hidden="true" className="block h-1.5 bg-border-strong" style={card.color ? { backgroundColor: card.color } : undefined} />
      <div className="space-y-3 px-4 py-3">
        <dl className="flex justify-between gap-3">
          {card.place.map(([word, value]) => (
            <div key={word} className="min-w-0 last:text-right">
              <dt className="text-xs text-text-tertiary">{word}</dt>
              <dd className="break-words text-lg font-semibold leading-6 tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {card.name || card.price ? (
          <p className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-sm">
            <span className="min-w-0 truncate">{card.name}</span>
            <span className="shrink-0 font-semibold tabular-nums">{card.price}</span>
          </p>
        ) : null}
        {card.notes?.length ? (
          <ul className="space-y-0.5 border-t border-border pt-3 text-xs text-text-secondary">
            {card.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

// The whole venue in small once the buyer has zoomed in, with a frame round what they're looking at. Clicking it goes there.
function MiniMap({ picture, view, onGo }) {
  const { left, top, width, height } = picture.bounds;
  const line = width / 130;
  return (
    <svg
      viewBox={`${left - line * 3} ${top - line * 3} ${width + line * 6} ${height + line * 6}`}
      aria-hidden="true"
      className="absolute bottom-3 right-14 z-20 hidden h-32 max-w-72 cursor-pointer rounded-lg border border-border bg-surface-card sm:block lg:h-44"
      onClick={(e) => {
        const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM().inverse());
        onGo(at.x, at.y);
      }}
    >
      <path d={picture.hall} className="fill-foreground/5" />
      <path d={picture.shut} className="fill-foreground/25" />
      {picture.open.map(({ id, d, hex }) => (
        <path key={id} d={d} fill={hex} />
      ))}
      <path d={picture.stage} className="fill-foreground/50" />
      <rect
        x={view.xMin}
        y={view.yMin}
        width={view.spanX}
        height={view.spanY}
        strokeWidth={line}
        className="fill-foreground/10 stroke-foreground"
      />
    </svg>
  );
}

function ZoomControls({ onZoom, onReset }) {
  const button =
    "flex h-9 w-9 items-center justify-center text-text-secondary transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

  return (
    <div className="absolute bottom-3 right-3 z-20 flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface-card">
      <button
        type="button"
        aria-label="Whole venue"
        title="Whole venue"
        onClick={onReset}
        className={button}
      >
        <RotateCcw className="h-4 w-4" />
      </button>
      {[
        { label: "Zoom in", Icon: Plus, factor: 1.6 },
        { label: "Zoom out", Icon: Minus, factor: 1 / 1.6 },
      ].map(({ label, Icon, factor }) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          onClick={() => onZoom(factor)}
          className={button}
        >
          <Icon className="h-4 w-4" />
        </button>
      ))}
    </div>
  );
}

export default VenueChart;
