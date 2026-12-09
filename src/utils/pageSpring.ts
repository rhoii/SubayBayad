export const SPRING_STIFFNESS = 120;
export const SPRING_DAMPING = 22;
export const MAX_DT_SECONDS = 0.032;
export const SPRING_MIN_P = -0.05;
export const SPRING_MAX_P = 1.05;
export const VELOCITY_WINDOW_MS = 80;

export interface SpringState {
  p: number;
  v: number;
}

export function clampSpringP(value: number): number {
  return Math.min(SPRING_MAX_P, Math.max(SPRING_MIN_P, value));
}

export function stepSpring(
  state: SpringState,
  target: number,
  dtSeconds: number,
  stiffness = SPRING_STIFFNESS,
  damping = SPRING_DAMPING,
): SpringState {
  const dt = Math.min(MAX_DT_SECONDS, Math.max(0, dtSeconds));
  const force = stiffness * (target - state.p) - damping * state.v;
  const v = state.v + force * dt;
  const p = clampSpringP(state.p + v * dt);
  return { p, v };
}

export function isSpringSettled(p: number, v: number, target: number): boolean {
  return Math.abs(target - p) < 0.008 && Math.abs(v) < 0.04;
}

/**
 * Resistance curve for tearing out a page:
 * - For p in [0, 0.2], follows the pointer at 35% of its movement.
 * - At p = 0.2 it catches and follows 100%.
 */
export function applyTearResistance(rawP: number): number {
  const catchThresholdRaw = 0.2 / 0.35;
  if (rawP <= catchThresholdRaw) {
    return clampSpringP(rawP * 0.35);
  }
  return clampSpringP(0.2 + (rawP - catchThresholdRaw));
}

/**
 * Release decision for page flip:
 * - Commit (1) if p > 0.4 or velocity > 0.8 pages/sec
 * - Cancel (0) if p < 0.2 or velocity < -0.8 pages/sec
 * - Otherwise settle to the nearer end
 */
export function decideFlipTarget(p: number, velocity: number): 0 | 1 {
  if (p > 0.4 || velocity > 0.8) return 1;
  if (p < 0.2 || velocity < -0.8) return 0;
  return p >= 0.5 ? 1 : 0;
}

/**
 * Release decision for tear-out:
 * - Release before 0.55 springs back (0); at or past 0.55 completes (1).
 * - Also commits if flicked strongly past 0.35 while still moving outward.
 */
export function decideTearTarget(p: number, velocity = 0): 0 | 1 {
  if (p >= 0.55) return 1;
  if (p >= 0.35 && velocity > 0.8) return 1;
  return 0;
}

export interface VelocitySample {
  t: number;
  value: number;
}

export class VelocityTracker {
  private samples: VelocitySample[] = [];

  reset(): void {
    this.samples = [];
  }

  add(t: number, value: number): void {
    this.samples.push({ t, value });
    const cutoff = t - VELOCITY_WINDOW_MS;
    while (this.samples.length > 2 && this.samples[0]!.t < cutoff) {
      this.samples.shift();
    }
  }

  getVelocity(now: number): number {
    const cutoff = now - VELOCITY_WINDOW_MS;
    const recent = this.samples.filter((s) => s.t >= cutoff);
    if (recent.length < 2) return 0;
    const first = recent[0]!;
    const last = recent[recent.length - 1]!;
    const dtSec = (last.t - first.t) / 1000;
    if (dtSec <= 0.001) return 0;
    return (last.value - first.value) / dtSec;
  }
}
