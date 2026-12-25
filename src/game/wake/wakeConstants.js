// ============================================================================
// WAKE — Constants, Daily Seed PRNG & LocalStorage Best-Run Persistence
// ============================================================================

export const ARENA_RADIUS = 45;
export const SAFE_SHRINE_RADIUS = 4.5;
export const MAX_RIPPLES = 24;
export const MAX_ORBS = 52;
export const MAX_TAIL = 36;
export const SHADOW_COUNT = 7;
export const PARTICLE_BURST_MAX = 96;

export const INITIAL_HEARTS = 3;
export const INVULN_DURATION = 1.5;
export const COMBO_DURATION = 3.5;
export const DASH_DURATION = 0.22;
export const DASH_COOLDOWN = 2.5;
export const DASH_ORB_CD_REDUCTION = 0.25;
export const DASH_MAGNET_RADIUS = 6.2;
export const DASH_KNOCKBACK_RADIUS = 8.5;

export const PRISM_BANK_THRESHOLD = 15;
export const ORB_BASE_VALUE = 100;
export const PRISM_ORB_VALUE = 600;
export const PICKUP_RADIUS = 1.15;

export const GHOST_SAMPLE_INTERVAL = 0.25;
export const GHOST_MAX_SAMPLES = 600; // ~2.5 min compact replay
export const STORAGE_KEY = 'wake_game_best_v1';

// Deterministic YYYY-MM-DD daily seed string
export function getDailySeedString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function hashSeedString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Fast deterministic PRNG (Mulberry32)
export function createSeededRng(seedInt) {
  let a = seedInt >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Multiplier escalation based on active unbanked carried chain
export function getMultiplier(carriedCount) {
  if (carriedCount >= 13) return 8;
  if (carriedCount >= 8) return 4;
  if (carriedCount >= 4) return 2;
  return 1;
}

export function loadBestRun() {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { bestScore: 0, maxChain: 0, path: [] };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestScore: 0, maxChain: 0, path: [] };
    const parsed = JSON.parse(raw);
    return {
      bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
      maxChain: typeof parsed.maxChain === 'number' ? parsed.maxChain : 0,
      path: Array.isArray(parsed.path) ? parsed.path : [],
    };
  } catch {
    return { bestScore: 0, maxChain: 0, path: [] };
  }
}

export function saveBestRun(data) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota / privacy mode errors cleanly
  }
}
