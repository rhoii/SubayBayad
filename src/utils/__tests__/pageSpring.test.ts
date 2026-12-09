import { describe, expect, it } from 'vitest';
import {
  applyTearResistance,
  decideFlipTarget,
  decideTearTarget,
  SPRING_DAMPING,
  SPRING_STIFFNESS,
  stepSpring,
  VelocityTracker,
} from '../pageSpring';

describe('pageSpring', () => {
  it('converges identically across 60fps and 120Hz via delta time', () => {
    let s60 = { p: 0, v: 1.2 };
    for (let i = 0; i < 30; i += 1) {
      s60 = stepSpring(s60, 1, 1 / 60, SPRING_STIFFNESS, SPRING_DAMPING);
    }

    let s120 = { p: 0, v: 1.2 };
    for (let i = 0; i < 60; i += 1) {
      s120 = stepSpring(s120, 1, 1 / 120, SPRING_STIFFNESS, SPRING_DAMPING);
    }

    expect(Math.abs(s60.p - s120.p)).toBeLessThan(0.02);
    expect(s60.p).toBeGreaterThan(0.95);
    expect(s120.p).toBeGreaterThan(0.95);
  });

  it('clamps delta time to 32ms and p to [-0.05, 1.05]', () => {
    const afterSpike = stepSpring({ p: 0, v: 0 }, 1, 0.5);
    const afterClamped = stepSpring({ p: 0, v: 0 }, 1, 0.032);
    expect(afterSpike).toEqual(afterClamped);

    const high = stepSpring({ p: 1.04, v: 5 }, 1.05, 0.032);
    expect(high.p).toBeLessThanOrEqual(1.05);

    const low = stepSpring({ p: -0.04, v: -5 }, -0.05, 0.032);
    expect(low.p).toBeGreaterThanOrEqual(-0.05);
  });

  it('applies flip release thresholds and 80ms velocity tracker', () => {
    expect(decideFlipTarget(0.45, 0)).toBe(1);
    expect(decideFlipTarget(0.15, 0.9)).toBe(1);
    expect(decideFlipTarget(0.15, 0)).toBe(0);
    expect(decideFlipTarget(0.3, -0.9)).toBe(0);
    expect(decideFlipTarget(0.35, 0)).toBe(0);

    const tracker = new VelocityTracker();
    tracker.add(100, 0.1);
    tracker.add(150, 0.25);
    expect(tracker.getVelocity(150)).toBeCloseTo(3.0, 5);
  });

  it('applies tear-out 35% resistance up to 0.2 then 100% and 0.55 threshold', () => {
    expect(applyTearResistance(0.2)).toBeCloseTo(0.07, 5);
    const catchRaw = 0.2 / 0.35;
    expect(applyTearResistance(catchRaw)).toBeCloseTo(0.2, 5);
    expect(applyTearResistance(catchRaw + 0.35)).toBeCloseTo(0.55, 5);

    expect(decideTearTarget(0.54)).toBe(0);
    expect(decideTearTarget(0.55)).toBe(1);
  });
});
