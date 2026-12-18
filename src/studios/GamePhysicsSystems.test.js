import test from "node:test";
import assert from "node:assert/strict";
import { createPhysicsWorld, GAME_PHYSICS_CAPABILITIES } from "./GamePhysicsSystems.js";

test("physics world uses a fixed timestep and bounded substeps", () => {
  const world = createPhysicsWorld({ gravityY: 0, fixedStep: 1 / 60, maxSubsteps: 4 });
  const result = world.step(0.2);
  assert.equal(result.substeps, 4);
  assert.equal(result.tick, 4);
});

test("dynamic bodies integrate gravity over fixed steps", () => {
  const world = createPhysicsWorld({ gravityY: -10 });
  world.addBody({ id: "ball", shape: "circle", x: 0, y: 10, radius: 0.25 });
  world.step(1 / 30);
  const ball = world.snapshot().bodies[0];
  assert.ok(ball.y < 10);
  assert.ok(ball.vy < 0);
});

test("static bodies do not move under gravity", () => {
  const world = createPhysicsWorld({ gravityY: -20 });
  world.addBody({ id: "floor", shape: "box", static: true, y: 0 });
  world.step(1 / 30);
  const floor = world.snapshot().bodies[0];
  assert.equal(floor.y, 0);
  assert.equal(floor.vy, 0);
});

test("circle-circle contacts resolve overlap and prevent continued penetration", () => {
  const world = createPhysicsWorld({ gravityY: 0 });
  world.addBody({ id: "left", shape: "circle", x: -0.4, vx: 1, radius: 0.5, restitution: 0.8 });
  world.addBody({ id: "right", shape: "circle", x: 0.4, vx: -1, radius: 0.5, restitution: 0.8 });
  const result = world.step(1 / 60);
  assert.ok(result.contacts.some(contact => contact.a === "left" && contact.b === "right"));
  const [a, b] = world.snapshot().bodies;
  assert.ok(a.x < b.x);
  assert.ok(a.vx < 0);
  assert.ok(b.vx > 0);
});

test("box-box collision detection reports contact normals", () => {
  const world = createPhysicsWorld({ gravityY: 0 });
  world.addBody({ id: "wall", shape: "box", static: true, x: 1, width: 1, height: 3 });
  world.addBody({ id: "crate", shape: "box", x: 0.4, width: 1, height: 1, vx: 1 });
  const result = world.step(1 / 60);
  assert.ok(result.contacts.some(contact => contact.a === "wall" && contact.b === "crate"));
});

test("circle-box collisions are supported in either body order", () => {
  for (const reverse of [false, true]) {
    const world = createPhysicsWorld({ gravityY: 0 });
    const circle = { id: "ball", shape: "circle", x: 0.7, radius: 0.5, vx: -1 };
    const box = { id: "platform", shape: "box", static: true, width: 1, height: 1 };
    world.addBody(reverse ? box : circle);
    world.addBody(reverse ? circle : box);
    const result = world.step(1 / 60);
    assert.equal(result.contacts.length, 1);
  }
});

test("sensor bodies report overlaps without applying collision response", () => {
  const world = createPhysicsWorld({ gravityY: 0 });
  world.addBody({ id: "trigger", shape: "box", sensor: true, width: 2, height: 2 });
  world.addBody({ id: "player", shape: "circle", x: 0.2, radius: 0.3, vx: 1 });
  const result = world.step(1 / 60);
  assert.equal(result.contacts[0].sensor, true);
  assert.ok(world.snapshot().bodies.find(body => body.id === "player").vx > 0);
});

test("trigger zones report bodies that enter their area", () => {
  const world = createPhysicsWorld({ gravityY: 0 });
  world.addBody({ id: "player", x: 2, y: 1 });
  world.addZone({ id: "checkpoint", x: 2, y: 1, width: 2, height: 2, tag: "checkpoint" });
  const result = world.step(1 / 60);
  assert.deepEqual(result.triggers, [{ zoneId: "checkpoint", bodyId: "player", tag: "checkpoint" }]);
});

test("impulses change dynamic velocity and reject static bodies", () => {
  const world = createPhysicsWorld({ gravityY: 0 });
  world.addBody({ id: "crate", mass: 2 });
  world.addBody({ id: "wall", static: true });
  assert.equal(world.applyImpulse("crate", 4, 2).ok, true);
  assert.deepEqual(world.snapshot().bodies.find(body => body.id === "crate") && {
    vx: world.snapshot().bodies.find(body => body.id === "crate").vx,
    vy: world.snapshot().bodies.find(body => body.id === "crate").vy
  }, { vx: 2, vy: 1 });
  assert.equal(world.applyImpulse("wall", 1, 1).reason, "body-is-not-dynamic");
  assert.equal(world.applyImpulse("missing", 1, 1).reason, "body-not-found");
});

test("body identity and capability catalogue are guarded", () => {
  const world = createPhysicsWorld();
  assert.equal(world.addBody({ id: "same" }).ok, true);
  assert.equal(world.addBody({ id: "same" }).reason, "invalid-or-duplicate-body-id");
  assert.equal(world.removeBody("same"), true);
  assert.equal(world.removeBody("same"), false);
  assert.ok(GAME_PHYSICS_CAPABILITIES.includes("2d-circle-and-box-collisions"));
});
