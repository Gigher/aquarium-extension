import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createStarterState,
  type AquariumState,
  type FishState,
} from '../src/model.ts';
import { mulberry32 } from '../webview/random.ts';
import { AquariumSimulation } from '../webview/simulation.ts';

const NOW = 1_700_000_000_000;

function makeState(overrides: Partial<FishState> = {}): AquariumState {
  const starter = createStarterState({
    now: NOW,
    random: mulberry32(11),
    sceneSeed: 1234,
  });
  const fish: FishState = {
    ...starter.fish[0],
    growth: 60,
    hunger: 60,
    ...overrides,
  };
  return {
    ...starter,
    fish: [fish],
    pearls: 10,
    savedAt: NOW,
    nextFishId: 2,
  };
}

test('hungry fish chase food, eat it, and update hunger and growth', () => {
  const state = makeState({ hunger: 50, growth: 50 });
  const simulation = new AquariumSimulation(state, {
    random: mulberry32(22),
  });
  const body = simulation.getFishBody(state.fish[0].id);
  assert.ok(body);

  simulation.feedAt(body.x, Math.max(0.05, body.y - 0.12));
  const startY = body.y;
  let eaten = 0;

  for (let step = 0; step < 120; step += 1) {
    const events = simulation.step(
      0.1,
      NOW + step * 100,
      1.4,
    );
    eaten += events.eaten;
    if (eaten > 0) {
      break;
    }
  }

  assert.ok(body.y < startY, 'the fish should swim toward the food above it');
  assert.equal(eaten, 1, 'the fish should eat exactly one pellet');
  assert.equal(simulation.food.length, 0, 'the eaten pellet is removed');
  assert.ok(
    simulation.state.fish[0].hunger > 55,
    'eating should restore hunger',
  );
  assert.ok(
    simulation.state.fish[0].growth > 50,
    'eating should add growth',
  );
  assert.ok(
    simulation.particles.length > 0,
    'eating should spawn sparkle feedback',
  );
});

test('full fish ignore food and keep it in the tank', () => {
  const state = makeState({ hunger: 100 });
  const simulation = new AquariumSimulation(state, {
    random: mulberry32(33),
  });
  const body = simulation.getFishBody(state.fish[0].id);
  assert.ok(body);

  simulation.feedAt(body.x, body.y);
  let eaten = 0;
  for (let step = 0; step < 8; step += 1) {
    eaten += simulation.step(0.05, NOW + step * 50, 1).eaten;
  }

  assert.equal(eaten, 0, 'a full fish ignores pellets');
  assert.equal(simulation.food.length, 1, 'the pellet remains');
  assert.equal(simulation.state.fish[0].hunger, 100);
});

test('wandering fish stay in bounds and animate their tails', () => {
  const state = makeState({ hunger: 80 });
  const simulation = new AquariumSimulation(state, {
    random: mulberry32(44),
  });
  const body = simulation.getFishBody(state.fish[0].id);
  assert.ok(body);
  const startX = body.x;
  const startY = body.y;
  const startTail = body.tailPhase;

  for (let step = 0; step < 80; step += 1) {
    simulation.step(0.05, NOW + step * 50, 1.6);
    assert.ok(body.x >= 0.049 && body.x <= 0.951, 'fish stays horizontally in bounds');
    assert.ok(body.y >= 0.199 && body.y <= 0.821, 'fish stays vertically in bounds');
  }

  assert.ok(
    Math.hypot(body.x - startX, body.y - startY) > 0.02,
    'the fish should wander',
  );
  assert.ok(body.tailPhase > startTail, 'the tail should keep animating');
  if (Math.abs(body.vx) > 0.0015) {
    assert.equal(body.heading, body.vx < 0 ? -1 : 1);
  }
});

test('a snapshot advances savedAt without resetting simulation progress', () => {
  const state = makeState();
  const simulation = new AquariumSimulation(state, {
    random: mulberry32(55),
  });
  simulation.step(0.1, NOW + 100, 1);

  const snapshot = simulation.createSnapshot(NOW + 5000);
  assert.equal(snapshot.savedAt, NOW + 5000);
  assert.equal(simulation.state.savedAt, NOW + 5000);
  assert.equal(snapshot.fish.length, 1);
  assert.equal(snapshot.fish[0].id, state.fish[0].id);
});

test('adopting a fish adds a body and deducts pearls', () => {
  const state = makeState({ hunger: 90 });
  state.pearls = 20;
  const simulation = new AquariumSimulation(state, {
    random: mulberry32(66),
  });

  const result = simulation.adopt('angelfish', 1, NOW + 1000);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(simulation.state.pearls, 16);
    assert.equal(simulation.getFishBodies().length, 2);
    assert.ok(simulation.getFishBody(result.fish.id));
  }
});
