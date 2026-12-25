// Central Teleport Portal Configuration
// Placement check:
//   - (0, 0, 0) is occupied by BOTH the Player spawn point and a stepping river stone pillar (r ≈ 0.66–0.78).
//   - [0, 0, -4.8] is occupied by the FlowerWord lotus centerpiece.
//   - [±2.2, ±2.0] and [±4.5, ±4.0] are occupied by stepping river stone pillars.
//   - [±9, ±8] are occupied by the four portfolio Shrine landmarks.
// Placed at the southmost open water inside the playable pond boundary (r <= 24),
// keeping clear of the flora cluster (r = 18), stepping stones, FlowerWord, and shrines.
export const PORTAL_POSITION = [0, 0, 20.5];

// Portal geometry & charge timing
export const PORTAL_RADIUS = 1.55;
export const CHARGE_DURATION = 5.0; // seconds required inside ring to teleport
export const EXIT_COOLDOWN = 3.0;   // seconds after returning from Wake before re-arming
export const DECAY_DURATION = 1.6;  // seconds to smoothly decay from 100% -> 0% on early exit
