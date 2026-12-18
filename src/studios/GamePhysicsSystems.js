/**
 * NYX deterministic 2D rigid-body foundation for platformers, top-down games and arcade prototypes.
 * Supports circles, axis-aligned boxes, fixed-step integration, collision response and trigger zones.
 * This is not a 3D physics engine and does not implement joints, cloth, fluids or ragdolls.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clean = (value, max = 80) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const clone = value => JSON.parse(JSON.stringify(value));

function bounds(body) {
  if (body.shape === "circle") return { left: body.x - body.radius, right: body.x + body.radius, bottom: body.y - body.radius, top: body.y + body.radius };
  return { left: body.x - body.width / 2, right: body.x + body.width / 2, bottom: body.y - body.height / 2, top: body.y + body.height / 2 };
}
function aabbOverlap(a, b) {
  const A = bounds(a), B = bounds(b);
  return A.left <= B.right && A.right >= B.left && A.bottom <= B.top && A.top >= B.bottom;
}
function circleCircle(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const distance = Math.hypot(dx, dy), overlap = a.radius + b.radius - distance;
  if (overlap <= 0) return null;
  const length = distance || 1;
  return { nx: distance ? dx / length : 1, ny: distance ? dy / length : 0, penetration: overlap };
}
function boxBox(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const overlapX = (a.width + b.width) / 2 - Math.abs(dx);
  const overlapY = (a.height + b.height) / 2 - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return null;
  return overlapX < overlapY
    ? { nx: dx >= 0 ? 1 : -1, ny: 0, penetration: overlapX }
    : { nx: 0, ny: dy >= 0 ? 1 : -1, penetration: overlapY };
}
function circleBox(circle, box) {
  const halfW = box.width / 2, halfH = box.height / 2;
  const closestX = clamp(circle.x, box.x - halfW, box.x + halfW);
  const closestY = clamp(circle.y, box.y - halfH, box.y + halfH);
  let dx = closestX - circle.x, dy = closestY - circle.y;
  const distance = Math.hypot(dx, dy);
  if (distance >= circle.radius) return null;
  if (distance > 1e-9) return { nx: dx / distance, ny: dy / distance, penetration: circle.radius - distance };
  const left = circle.x - (box.x - halfW), right = (box.x + halfW) - circle.x;
  const bottom = circle.y - (box.y - halfH), top = (box.y + halfH) - circle.y;
  const nearest = Math.min(left, right, bottom, top);
  if (nearest === left) return { nx: 1, ny: 0, penetration: circle.radius + left };
  if (nearest === right) return { nx: -1, ny: 0, penetration: circle.radius + right };
  if (nearest === bottom) return { nx: 0, ny: 1, penetration: circle.radius + bottom };
  return { nx: 0, ny: -1, penetration: circle.radius + top };
}
function contactFor(a, b) {
  if (!aabbOverlap(a, b)) return null;
  if (a.shape === "circle" && b.shape === "circle") return circleCircle(a, b);
  if (a.shape === "box" && b.shape === "box") return boxBox(a, b);
  return a.shape === "circle" ? circleBox(a, b) : (() => {
    const hit = circleBox(b, a);
    return hit ? { ...hit, nx: -hit.nx, ny: -hit.ny } : null;
  })();
}
function inverseMass(body) { return body.static || body.sensor ? 0 : 1 / body.mass; }

export function createPhysicsWorld(options = {}) {
  const gravity = { x: finite(options.gravityX, 0), y: finite(options.gravityY, -9.81) };
  const fixedStep = clamp(finite(options.fixedStep, 1 / 60), 1 / 240, 1 / 30);
  const maxSubsteps = clamp(Math.floor(finite(options.maxSubsteps, 8)), 1, 16);
  const bodies = new Map();
  const zones = new Map();
  let accumulator = 0;
  let tick = 0;
  let lastContacts = [];

  function addBody(spec = {}) {
    const id = clean(spec.id, 80);
    if (!id || bodies.has(id)) return { ok: false, reason: "invalid-or-duplicate-body-id" };
    const shape = spec.shape === "circle" ? "circle" : "box";
    const staticBody = Boolean(spec.static);
    const body = {
      id, shape,
      x: finite(spec.x), y: finite(spec.y), vx: finite(spec.vx), vy: finite(spec.vy),
      radius: clamp(finite(spec.radius, 0.5), 0.01, 10000),
      width: clamp(finite(spec.width, 1), 0.01, 10000),
      height: clamp(finite(spec.height, 1), 0.01, 10000),
      mass: staticBody ? Infinity : clamp(finite(spec.mass, 1), 0.001, 1000000),
      static: staticBody, sensor: Boolean(spec.sensor),
      restitution: clamp(finite(spec.restitution, 0.05), 0, 1),
      friction: clamp(finite(spec.friction, 0.35), 0, 1),
      gravityScale: clamp(finite(spec.gravityScale, 1), -10, 10),
      damping: clamp(finite(spec.damping, 0), 0, 1)
    };
    bodies.set(id, body);
    return { ok: true, body: clone({ ...body, mass: Number.isFinite(body.mass) ? body.mass : null }) };
  }
  function addZone(spec = {}) {
    const id = clean(spec.id, 80);
    if (!id || zones.has(id)) return { ok: false, reason: "invalid-or-duplicate-zone-id" };
    const zone = {
      id, x: finite(spec.x), y: finite(spec.y),
      width: clamp(finite(spec.width, 1), 0.01, 100000),
      height: clamp(finite(spec.height, 1), 0.01, 100000),
      tag: clean(spec.tag || "trigger", 48)
    };
    zones.set(id, zone);
    return { ok: true, zone: clone(zone) };
  }
  function stepOnce(dt) {
    for (const body of bodies.values()) {
      if (body.static || body.sensor) continue;
      body.vx += gravity.x * body.gravityScale * dt;
      body.vy += gravity.y * body.gravityScale * dt;
      const damping = Math.pow(1 - body.damping, dt * 60);
      body.vx *= damping; body.vy *= damping;
      body.x += body.vx * dt; body.y += body.vy * dt;
    }
    const items = [...bodies.values()];
    const contacts = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (a.static && b.static) continue;
        const hit = contactFor(a, b);
        if (!hit) continue;
        const contact = { a: a.id, b: b.id, normal: { x: hit.nx, y: hit.ny }, penetration: hit.penetration, sensor: a.sensor || b.sensor };
        contacts.push(contact);
        if (contact.sensor) continue;
        const invA = inverseMass(a), invB = inverseMass(b), invTotal = invA + invB;
        if (invTotal <= 0) continue;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const velocityAlongNormal = rvx * hit.nx + rvy * hit.ny;
        if (velocityAlongNormal < 0) {
          const restitution = Math.min(a.restitution, b.restitution);
          const impulse = -(1 + restitution) * velocityAlongNormal / invTotal;
          const ix = impulse * hit.nx, iy = impulse * hit.ny;
          if (invA) { a.vx -= ix * invA; a.vy -= iy * invA; }
          if (invB) { b.vx += ix * invB; b.vy += iy * invB; }
          const tangentX = rvx - velocityAlongNormal * hit.nx;
          const tangentY = rvy - velocityAlongNormal * hit.ny;
          const tangentLength = Math.hypot(tangentX, tangentY) || 1;
          const tx = tangentX / tangentLength, ty = tangentY / tangentLength;
          const frictionImpulse = clamp(-(rvx * tx + rvy * ty) / invTotal, -impulse * Math.sqrt(a.friction * b.friction), impulse * Math.sqrt(a.friction * b.friction));
          if (invA) { a.vx -= frictionImpulse * tx * invA; a.vy -= frictionImpulse * ty * invA; }
          if (invB) { b.vx += frictionImpulse * tx * invB; b.vy += frictionImpulse * ty * invB; }
        }
        const correction = Math.max(hit.penetration - 0.001, 0) * 0.8 / invTotal;
        if (invA) { a.x -= correction * invA * hit.nx; a.y -= correction * invA * hit.ny; }
        if (invB) { b.x += correction * invB * hit.nx; b.y += correction * invB * hit.ny; }
      }
    }
    tick++;
    lastContacts = contacts;
  }
  function step(deltaSeconds) {
    const delta = clamp(finite(deltaSeconds), 0, 0.25);
    accumulator = Math.min(accumulator + delta, fixedStep * maxSubsteps);
    let substeps = 0;
    while (accumulator >= fixedStep && substeps < maxSubsteps) {
      stepOnce(fixedStep);
      accumulator -= fixedStep;
      substeps++;
    }
    const triggers = [];
    for (const zone of zones.values()) {
      for (const body of bodies.values()) {
        if (!body.sensor && aabbOverlap(body, { ...zone, shape: "box" })) triggers.push({ zoneId: zone.id, bodyId: body.id, tag: zone.tag });
      }
    }
    return { ok: true, tick, substeps, contacts: clone(lastContacts), triggers };
  }
  function applyImpulse(id, x, y) {
    const body = bodies.get(clean(id, 80));
    if (!body) return { ok: false, reason: "body-not-found" };
    if (body.static || body.sensor) return { ok: false, reason: "body-is-not-dynamic" };
    body.vx += finite(x) / body.mass;
    body.vy += finite(y) / body.mass;
    return { ok: true, velocity: { x: body.vx, y: body.vy } };
  }
  function removeBody(id) { return bodies.delete(clean(id, 80)); }
  function snapshot() {
    return {
      tick, gravity: clone(gravity), fixedStep,
      bodies: [...bodies.values()].map(body => ({ ...body, mass: Number.isFinite(body.mass) ? body.mass : null })),
      zones: [...zones.values()].map(clone), contacts: clone(lastContacts)
    };
  }
  return Object.freeze({ addBody, addZone, applyImpulse, removeBody, step, snapshot });
}

export const GAME_PHYSICS_CAPABILITIES = Object.freeze([
  "fixed-timestep-integration", "2d-circle-and-box-collisions", "gravity-and-damping",
  "restitution-and-friction", "dynamic-and-static-bodies", "sensor-bodies",
  "trigger-zones", "impulse-controls", "bounded-substeps"
]);

/** Inline all 2D physics dependencies into a standalone game export. */
export function buildGamePhysicsScript({ includeSharedHelpers = true } = {}) {
  const lines = [
    "const clamp = " + clamp.toString() + ";",
    "const finite = " + finite.toString() + ";",
    "const clean = " + clean.toString() + ";",
    "const clone = " + clone.toString() + ";",
    "const bounds = " + bounds.toString() + ";",
    "const aabbOverlap = " + aabbOverlap.toString() + ";",
    "const circleCircle = " + circleCircle.toString() + ";",
    "const boxBox = " + boxBox.toString() + ";",
    "const circleBox = " + circleBox.toString() + ";",
    "const contactFor = " + contactFor.toString() + ";",
    "const inverseMass = " + inverseMass.toString() + ";",
    "const createPhysicsWorld = " + createPhysicsWorld.toString() + ";",
    "const GAME_PHYSICS_CAPABILITIES = " + JSON.stringify(GAME_PHYSICS_CAPABILITIES) + ";"
  ];
  return (includeSharedHelpers ? lines : lines.slice(3)).join("\\n");
}
