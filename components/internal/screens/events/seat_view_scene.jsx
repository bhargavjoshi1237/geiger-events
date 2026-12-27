"use client";

import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, invalidate, useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { eyesAt } from "@/lib/seating/seat_view";

// The WebGL half of the view from a seat. Only seat_view.jsx loads it, through next/dynamic, so buyers who never open it don't download three.js.
// One unit is a metre. After the opening move into the seat nothing moves by itself, so a frame is only drawn when something changes.

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const rad = (deg) => (deg * Math.PI) / 180;

// Looking straight at the focus, about as wide as someone sees without turning their head.
const HOME = { yaw: 0, pitch: 0, fov: 50 };
const TURN = rad(125);
const TILT = rad(60);
const [CLOSEST, WIDEST] = [12, 75];

// The opening move: looking down on the room like the map does, then down into the seat. Another seat is a shorter glide.
const [DESCENT, GLIDE, SETTLE] = [1.5, 0.8, 0.35];
const stillness = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (from, to, t) => from + (to - from) * t;

// How far away people stop needing round heads.
const NEAR = 14;

const flat = (points) => new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
// A shape on the floor, or standing on it `high` metres tall, lying the way a map does: z grows towards the viewer.
const sheet = (points) => new THREE.ShapeGeometry(flat(points)).rotateX(-Math.PI / 2);
const slab = (points, high) => new THREE.ExtrudeGeometry(flat(points), { depth: high, bevelEnabled: false }).rotateX(-Math.PI / 2);
const rectangle = (width, depth) => [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]];

const makeChair = () =>
  mergeGeometries([new THREE.BoxGeometry(0.42, 0.07, 0.4).translate(0, 0.43, 0), new THREE.BoxGeometry(0.42, 0.5, 0.05).translate(0, 0.7, 0.21)]);
const makePerson = () =>
  mergeGeometries([
    new THREE.BoxGeometry(0.32, 0.14, 0.42).translate(0, 0.53, -0.14),
    new THREE.CylinderGeometry(0.17, 0.19, 0.52, 8).translate(0, 0.78, 0.04),
    new THREE.SphereGeometry(0.11, 10, 7).translate(0, 1.18, 0.02),
  ]);
const makeFarPerson = () =>
  mergeGeometries([
    new THREE.CylinderGeometry(0.18, 0.2, 0.62, 5, 1, true).translate(0, 0.75, 0.04),
    new THREE.OctahedronGeometry(0.13, 0).translate(0, 1.18, 0.02),
  ].map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry)));
const makeFigure = () =>
  mergeGeometries([
    new THREE.CylinderGeometry(0.16, 0.11, 0.86, 10).translate(0, 0.43, 0),
    new THREE.CylinderGeometry(0.21, 0.16, 0.62, 10).translate(0, 1.17, 0),
    new THREE.SphereGeometry(0.12, 14, 10).translate(0, 1.64, 0),
  ]);

// Frees a geometry of our own making along with whatever drew it.
function useOwn(geometry) {
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

// The same thing many times over: `spots` are { x, y, z, turn, shade }, where a shade runs from the first of `colors` to the second.
function Copies({ geometry, spots, colors }) {
  const mesh = useRef(null);
  useLayoutEffect(() => {
    // With the crowd hidden there's nobody to place.
    if (!mesh.current) {
      invalidate();
      return;
    }
    const at = new THREE.Object3D();
    const [from, to] = colors.map((color) => new THREE.Color(color));
    const paint = new THREE.Color();
    spots.forEach(({ x, y, z, turn, shade }, i) => {
      at.position.set(x, y, z);
      at.rotation.set(0, turn, 0);
      at.updateMatrix();
      mesh.current.setMatrixAt(i, at.matrix);
      mesh.current.setColorAt(i, paint.lerpColors(from, to, shade));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    invalidate();
  }, [spots, colors]);
  if (!spots.length) return null;
  return (
    <instancedMesh key={spots.length} ref={mesh} args={[geometry, undefined, spots.length]} frustumCulled={false}>
      <meshLambertMaterial />
    </instancedMesh>
  );
}

// Always the same mix of clothes for the same seats, so nobody changes colour as you look round.
const shadeOf = (i) => ((i * 7919) % 101) / 100;

function Audience({ view, seatId, crowd, tones }) {
  const chair = useOwn(useMemo(() => makeChair(), []));
  const person = useOwn(useMemo(() => makePerson(), []));
  const farPerson = useOwn(useMemo(() => makeFarPerson(), []));
  const { chairs, near, far } = useMemo(() => {
    const { position, turn, indexById } = view.chairs;
    const own = indexById.get(seatId);
    const [ex, , ez] = eyesAt(view, seatId);
    const out = { chairs: [], near: [], far: [] };
    const sit = (spot) => out[Math.hypot(spot.x - ex, spot.z - ez) < NEAR ? "near" : "far"].push(spot);
    for (let i = 0; i < turn.length; i += 1) {
      if (i === own) continue;
      const spot = { x: position[i * 3], y: position[i * 3 + 1], z: position[i * 3 + 2], turn: turn[i], shade: shadeOf(i) };
      out.chairs.push(spot);
      if (crowd) sit(spot);
    }
    // People standing are the seated ones raised to their feet.
    if (crowd) view.standing.forEach(([x, z], i) => sit({ x, y: 0.42, z, turn: Math.atan2(x, z), shade: shadeOf(i) }));
    return out;
  }, [view, seatId, crowd]);
  return (
    <>
      <Copies geometry={chair} spots={chairs} colors={tones.chairs} />
      <Copies geometry={person} spots={near} colors={tones.people} />
      <Copies geometry={farPerson} spots={far} colors={tones.people} />
    </>
  );
}

function Sheet({ points, y = 0, color }) {
  const geometry = useOwn(useMemo(() => sheet(points), [points]));
  return (
    <mesh geometry={geometry} position={[0, y, 0]}>
      <meshLambertMaterial color={color} side={THREE.DoubleSide} flatShading />
    </mesh>
  );
}

function Slab({ points, high, color, sides }) {
  const geometry = useOwn(useMemo(() => slab(points, high), [points, high]));
  return (
    <mesh geometry={geometry}>
      <meshLambertMaterial attach="material-0" color={color} flatShading />
      <meshLambertMaterial attach="material-1" color={sides} flatShading />
    </mesh>
  );
}

function Box({ size, at, turn = 0, color, clear }) {
  return (
    <mesh position={at} rotation={[0, turn, 0]}>
      <boxGeometry args={size} />
      <meshLambertMaterial color={color} transparent={Boolean(clear)} opacity={clear ?? 1} depthWrite={!clear} />
    </mesh>
  );
}

// Someone standing, to show how big things are.
function Figures({ spots, tones }) {
  const geometry = useOwn(useMemo(() => makeFigure(), []));
  return spots.map(([x, y, z], i) => (
    <mesh key={i} geometry={geometry} position={[x, y, z]}>
      <meshLambertMaterial color={tones.figure} />
    </mesh>
  ));
}

// Every side of a shape as { length, at, turn }, for a fence or ropes.
const sidesOf = (points) =>
  points.map(([ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length];
    return { length: Math.hypot(bx - ax, bz - az), at: [(ax + bx) / 2, (az + bz) / 2], turn: -Math.atan2(bz - az, bx - ax) };
  });

// A ring has four sides and ropes; a cage has more, and a fence.
function Ring({ thing, tones }) {
  const { points, platform, top } = thing;
  const sides = sidesOf(points);
  const cage = points.length > 4;
  const tall = cage ? 1.75 : 1.35;
  const apart = Math.min(thing.width, thing.depth) * 0.16;
  return (
    <>
      <Slab points={platform ?? points} high={top} color={tones.side} sides={tones.side} />
      <Sheet points={points} y={top + 0.01} color={tones.top} />
      {points.map(([x, z], i) => (
        <Box key={i} size={[0.12, tall, 0.12]} at={[x, top + tall / 2, z]} color={tones.side} />
      ))}
      {sides.map(({ length, at: [x, z], turn }, i) =>
        cage ? (
          <group key={i}>
            <Box size={[length, tall, 0.02]} at={[x, top + tall / 2, z]} turn={turn} color={tones.side} clear={0.16} />
            <Box size={[length, 0.09, 0.09]} at={[x, top + tall, z]} turn={turn} color={tones.side} />
          </group>
        ) : (
          [0.45, 0.75, 1.05, 1.3].map((up) => <Box key={`${i}:${up}`} size={[length, 0.04, 0.04]} at={[x, top + up, z]} turn={turn} color={tones.side} />)
        ),
      )}
      <Figures tones={tones} spots={[[-apart, top, 0], [apart, top, 0]]} />
    </>
  );
}

// Turned so its audience is in front of it, whichever way the map drew it.
function Facing({ thing, children }) {
  const across = thing.side === 90 || thing.side === 270;
  const [width, depth] = across ? [thing.depth, thing.width] : [thing.width, thing.depth];
  return <group rotation={[0, rad(-(thing.side ?? 0)), 0]}>{children(width, depth)}</group>;
}

function Stage({ thing, tones }) {
  return (
    <Facing thing={thing}>
      {(width, depth) => {
        const back = clamp(width * 0.35, 3, 9);
        const inTheRound = thing.side === null;
        return (
          <>
            <Box size={[width, thing.top, depth]} at={[0, thing.top / 2, 0]} color={tones.side} />
            <Box size={[width, 0.04, depth]} at={[0, thing.top + 0.02, 0]} color={tones.top} />
            {inTheRound ? null : (
              <>
                <Box size={[width, back, 0.25]} at={[0, thing.top + back / 2, -depth / 2]} color={tones.side} />
                <Box size={[width * 0.6, back * 0.66, 0.05]} at={[0, thing.top + back * 0.55, -depth / 2 + 0.17]} color={tones.top} />
              </>
            )}
            <Figures tones={tones} spots={[-0.22, 0, 0.22].map((t, i) => [t * Math.min(width, 16), thing.top + 0.04, i === 1 ? depth * 0.12 : -depth * 0.12])} />
          </>
        );
      }}
    </Facing>
  );
}

function Booth({ thing, tones }) {
  return (
    <Facing thing={thing}>
      {(width, depth) => (
        <>
          <Box size={[width, 0.5, depth]} at={[0, 0.25, 0]} color={tones.side} />
          <Box size={[width * 0.6, 0.95, 0.6]} at={[0, 0.98, depth * 0.2]} color={tones.top} />
          <Figures tones={tones} spots={[[0, 0.5, -depth * 0.12]]} />
        </>
      )}
    </Facing>
  );
}

function Screen({ thing, tones }) {
  const { width, depth, top, raised } = thing;
  const middle = raised + top / 2;
  return (
    <>
      <Box size={[width, top, depth]} at={[0, middle, 0]} color={tones.side} />
      <Box size={[width * 0.96, top * 0.93, depth + 0.04]} at={[0, middle, 0]} color={tones.top} />
    </>
  );
}

const circle = (radius, x = 0) => Array.from({ length: 41 }, (_, i) => [x + radius * Math.cos((i / 20) * Math.PI), radius * Math.sin((i / 20) * Math.PI)]);
const PLAYERS = [[-0.38, 0], [-0.24, 0.24], [-0.22, -0.2], [-0.08, 0.06], [-0.04, -0.3], [0.05, 0.2], [0.1, -0.08], [0.24, 0.3], [0.26, -0.24], [0.4, 0.02]];

// A pitch, court or rink: its lines, its goals or hoops, and a few players. Everything runs along its longer side.
function Ground({ thing, tones }) {
  const { shape, points, width, depth, rotation } = thing;
  const long = Math.max(width, depth);
  const short = Math.min(width, depth);
  const lines = useOwn(useMemo(() => {
    const edge = rectangle(long * 0.96, short * 0.94);
    const strokes = [[...edge, edge[0]], [[0, -short * 0.47], [0, short * 0.47]], circle(short * 0.13)];
    for (const end of [-1, 1]) {
      const [goal, reach, half] = [end * long * 0.48, end * long * 0.33, short * (shape === "court" ? 0.17 : 0.28)];
      strokes.push(shape === "rink" ? [[end * long * 0.16, -short * 0.47], [end * long * 0.16, short * 0.47]] : [[goal, -half], [reach, -half], [reach, half], [goal, half]]);
    }
    const pairs = strokes.flatMap((stroke) => stroke.slice(1).flatMap((to, i) => [stroke[i], to]));
    return new THREE.BufferGeometry().setFromPoints(pairs.map(([x, z]) => new THREE.Vector3(x, 0.04, z)));
  }, [long, short, shape]));
  const [wide, tall] = shape === "pitch" ? [7.3, 2.44] : [1.8, 1.2];
  return (
    <>
      <Sheet points={points} y={0.02} color={tones.top} />
      {shape === "rink" ? sidesOf(points).map(({ length, at: [x, z], turn }, i) => <Box key={i} size={[length, 1.1, 0.08]} at={[x, 0.55, z]} turn={turn} color={tones.side} />) : null}
      <group rotation={[0, rad(-rotation) + (width >= depth ? 0 : Math.PI / 2), 0]}>
        <lineSegments geometry={lines}>
          <lineBasicMaterial color={tones.side} />
        </lineSegments>
        {[-1, 1].map((end) =>
          shape === "court" ? (
            <group key={end}>
              <Box size={[0.16, 2.9, 0.16]} at={[end * long * 0.5, 1.45, 0]} color={tones.side} />
              <Box size={[0.06, 1.07, 1.8]} at={[end * long * 0.455, 3.4, 0]} color={tones.side} />
            </group>
          ) : (
            <group key={end} position={[end * long * (shape === "rink" ? 0.42 : 0.48), 0, 0]}>
              <Box size={[0.12, tall, 0.12]} at={[0, tall / 2, -wide / 2]} color={tones.side} />
              <Box size={[0.12, tall, 0.12]} at={[0, tall / 2, wide / 2]} color={tones.side} />
              <Box size={[0.12, 0.12, wide]} at={[0, tall, 0]} color={tones.side} />
            </group>
          ),
        )}
        <Figures tones={tones} spots={PLAYERS.map(([x, z]) => [x * long, 0.02, z * short])} />
      </group>
    </>
  );
}

function Runway({ thing, tones }) {
  const { width, depth, top, rotation } = thing;
  const edge = useMemo(() => rectangle(width, depth), [width, depth]);
  const along = width >= depth ? (t) => [t * width, top + 0.02, 0] : (t) => [0, top + 0.02, t * depth];
  return (
    <group rotation={[0, thing.points ? rad(-rotation) : 0, 0]}>
      <Slab points={edge} high={top} color={tones.top} sides={tones.side} />
      <Figures tones={tones} spots={[-0.28, 0.12].map(along)} />
    </group>
  );
}

const SHAPES = { ring: Ring, stage: Stage, booth: Booth, screen: Screen, pitch: Ground, court: Ground, rink: Ground, runway: Runway };

function Thing({ thing, tones }) {
  const Shape = SHAPES[thing.shape];
  // A field's own points are already turned the way it lies on the map.
  const turned = thing.points && thing.shape !== "stage" ? 0 : rad(-thing.rotation);
  return (
    <group position={[thing.at[0], 0, thing.at[1]]} rotation={[0, turned, 0]}>
      {Shape ? (
        <Shape thing={thing} tones={tones} />
      ) : thing.points ? (
        <Sheet points={thing.points} y={0.02} color={tones.top} />
      ) : (
        <Box size={[thing.width, thing.top, thing.depth]} at={[0, (thing.raised || 0) + thing.top / 2, 0]} color={tones.side} />
      )}
    </group>
  );
}

function Room({ view, tones }) {
  const { walls, steps, highest, openAir } = view;
  const roof = Math.max(highest + 7, 10);
  const shell = useOwn(useMemo(() => {
    const at = [];
    walls.forEach(([ax, az], i) => {
      const [bx, bz] = walls[(i + 1) % walls.length];
      at.push(ax, 0, az, bx, 0, bz, bx, roof, bz, ax, 0, az, bx, roof, bz, ax, roof, az);
    });
    return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  }, [walls, roof]));
  const stands = useOwn(useMemo(() => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(steps, 3)), [steps]));
  return (
    <>
      <Sheet points={walls} color={tones.floor} />
      <mesh geometry={stands} frustumCulled={false}>
        <meshLambertMaterial color={tones.steps} side={THREE.DoubleSide} flatShading />
      </mesh>
      {openAir ? null : (
        <>
          <mesh geometry={shell}>
            <meshLambertMaterial color={tones.wall} side={THREE.DoubleSide} flatShading />
          </mesh>
          <Sheet points={walls} y={roof} color={tones.wall} />
        </>
      )}
    </>
  );
}

// Puts the camera behind the eyes in that seat, turned by however far the buyer has looked round.
function Eyes({ view, seatId, aim }) {
  const [eyes, straight] = useMemo(() => {
    const from = eyesAt(view, seatId);
    const [dx, dy, dz] = view.look.map((n, i) => n - from[i]);
    return [from, { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }];
  }, [view, seatId]);
  const flight = useRef(null);
  // Where the camera was last drawn, so another seat is reached from there.
  const last = useRef(null);
  useLayoutEffect(() => {
    if (stillness()) {
      flight.current = null;
      return;
    }
    const roof = view.openAir ? eyes[1] + 45 : Math.max(view.highest + 7, 10) - 1;
    const above = { at: [mix(eyes[0], view.look[0], 0.3), Math.max(roof, eyes[1] + 1), mix(eyes[2], view.look[2], 0.3)], yaw: straight.yaw, pitch: rad(-82) };
    flight.current = last.current ? { from: last.current, wait: 0, takes: GLIDE, t: 0 } : { from: above, wait: SETTLE, takes: DESCENT, t: 0 };
    invalidate();
  }, [view, eyes, straight]);
  useFrame(({ camera }, delta) => {
    const { yaw, pitch, fov } = aim.current;
    const to = { at: eyes, yaw: straight.yaw + yaw, pitch: clamp(straight.pitch + pitch, -TILT, TILT) };
    let now = to;
    const trip = flight.current;
    if (trip) {
      // A slow first frame mustn't skip the move.
      const passed = Math.min(delta, 1 / 30);
      if (trip.wait > 0) trip.wait -= passed;
      else trip.t = Math.min(1, trip.t + passed / trip.takes);
      const t = ease(trip.t);
      const turn = Math.atan2(Math.sin(to.yaw - trip.from.yaw), Math.cos(to.yaw - trip.from.yaw));
      now = { at: eyes.map((n, i) => mix(trip.from.at[i], n, t)), yaw: trip.from.yaw + turn * t, pitch: mix(trip.from.pitch, to.pitch, t) };
      if (trip.t >= 1) flight.current = null;
      else invalidate();
    }
    last.current = now;
    camera.position.set(...now.at);
    camera.rotation.set(now.pitch, now.yaw, 0, "YXZ");
    camera.fov = fov;
    camera.updateProjectionMatrix();
  });
  return null;
}

const KEYS = { ArrowLeft: [0.1, 0], ArrowRight: [-0.1, 0], ArrowUp: [0, 0.07], ArrowDown: [0, -0.07] };

// `controls` gets { zoom(factor), reset() }, for the buttons round the view.
export default function SeatViewScene({ view, seatId, tones, crowd, label, controls }) {
  const host = useRef(null);
  const aim = useRef(HOME);
  const fingers = useRef(new Map());

  const look = (yaw, pitch) => {
    const now = aim.current;
    aim.current = { ...now, yaw: clamp(now.yaw + yaw, -TURN, TURN), pitch: clamp(now.pitch + pitch, -TILT, TILT) };
    invalidate();
  };
  const zoom = (factor) => {
    aim.current = { ...aim.current, fov: clamp(aim.current.fov / factor, CLOSEST, WIDEST) };
    invalidate();
  };
  const reset = () => {
    aim.current = HOME;
    invalidate();
  };
  useImperativeHandle(controls, () => ({ zoom, reset }));

  // Another seat starts by looking straight at the focus again.
  useLayoutEffect(() => {
    aim.current = HOME;
    invalidate();
  }, [view, seatId]);

  // React's own wheel handler can't stop the page behind from scrolling.
  useEffect(() => {
    const element = host.current;
    const onWheel = (event) => {
      event.preventDefault();
      aim.current = { ...aim.current, fov: clamp(aim.current.fov * Math.exp(event.deltaY * 0.0012), CLOSEST, WIDEST) };
      invalidate();
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const spread = () => {
    const [a, b] = [...fingers.current.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onMove = (event) => {
    const finger = fingers.current.get(event.pointerId);
    if (!finger) return;
    const before = spread();
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (before) {
      zoom(clamp(spread() / before, 0.8, 1.25) || 1);
      return;
    }
    // What's under the pointer stays under it.
    const perPixel = rad(aim.current.fov) / (host.current.clientHeight || 1);
    look((event.clientX - finger.x) * perPixel, (event.clientY - finger.y) * perPixel);
  };
  const drop = (event) => fingers.current.delete(event.pointerId);

  const size = useMemo(() => Math.max(...view.walls.map(([x, z]) => Math.hypot(x, z))), [view]);

  return (
    <div
      ref={host}
      role="application"
      tabIndex={0}
      aria-label={label}
      className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }}
      onPointerMove={onMove}
      onPointerUp={drop}
      onPointerCancel={drop}
      onKeyDown={(event) => {
        if (KEYS[event.key]) look(...KEYS[event.key]);
        else if (event.key === "+" || event.key === "=") zoom(1.25);
        else if (event.key === "-") zoom(0.8);
        else return;
        event.preventDefault();
      }}
    >
      <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ fov: HOME.fov, near: 0.1, far: size * 3 + 50 }}>
        <color attach="background" args={[tones.air]} />
        <fog attach="fog" args={[tones.air, size * 0.5, size * 3]} />
        <hemisphereLight args={["#ffffff", "#b4b4b4", 2.2]} />
        <directionalLight position={[size * 0.4, size, size * 0.6]} intensity={1.5} />
        <Room view={view} tones={tones} />
        {view.things.map((thing) => (
          <Thing key={thing.id} thing={thing} tones={tones} />
        ))}
        <Audience view={view} seatId={seatId} crowd={crowd} tones={tones} />
        <Eyes view={view} seatId={seatId} aim={aim} />
      </Canvas>
    </div>
  );
}
