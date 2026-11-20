# Interactive 3D Portfolio & Mini-Game Specification
**Studio-Ghibli-Inspired Shallow-Water Pond Portfolio**

---

## 1. Executive Summary & Vision
An interactive, high-performance 3D portfolio website built with **React**, **Three.js**, **@react-three/fiber**, and **@react-three/drei**. The world is set in a serene, sunlit shallow-water pond inspired by Studio Ghibli aesthetics (calm sky, sunlit ripples, crystal translucent water, stepping stones, lily pads, reeds, and glowing lotus flowers).

The experience features a dual-mode system:
1. **Explore Mode (Default):** Visitors control a small character splashing through ankle-deep water to interactively discover portfolio landmarks (About, Projects, Skills & CP, Contact) or use the HUD navigation bar for instant access.
2. **Game Mode ("Pond Challenge"):** A fast-paced, 45-second timed mini-game where the visitor races to light glowing lotus lanterns, collect speed-boost rings, and tag all 4 shrines before time runs out, saving the fastest record to `localStorage`.

---

## 2. Architecture & Technical Constraints

### 2.1 Tech Stack
- **Framework:** Vite + React (TypeScript / modern ES)
- **3D Graphics Engine:** Three.js + `@react-three/fiber` (R3F) + `@react-three/drei`
- **State Management:** `zustand` (bridging 3D world state, HUD UI, game state, audio settings, and active modal cards without triggering unnecessary R3F canvas re-renders)
- **Styling:** Tailwind CSS / CSS Modules with custom glassmorphism styles (`backdrop-blur`, subtle translucent borders, calm Ghibli-inspired color palettes)

### 2.2 Performance & Target Hardware Rules
- **Target Performance:** Locked **60 FPS** on integrated laptop GPUs (e.g., Intel Iris Xe / UHD Graphics, 16GB RAM, 1920x1200 resolution).
- **Physics Constraint:** **NO** heavy physics libraries (`@react-three/rapier`, `cannon-es`, or `ammo.js`).
  - Movement, momentum, jumping gravity, and circle-to-circle/AABB obstacle collisions are computed analytically inside custom math routines within `useFrame`.
- **Render Loop Decoupling:**
  - High-frequency simulation data (character position, velocity, jump state, camera damping, water ripple buffers) must reside strictly in `useRef` or typed arrays, never in React `useState`.
  - React state is strictly reserved for low-frequency UI events (active section card, game start/game over screens, timer seconds display, sound toggle).
- **Geometry & Draw Call Optimization:**
  - Repeated world elements (lotus pads, reed grass, flowers, water rings) must use `THREE.InstancedMesh` with matrix transforms or merged buffer geometries.
  - Efficient texture and shader usage: custom lightweight shaders for water surface refraction/foam and caustic effects without heavy post-processing passes.

---

## 3. Core Experience & Features

### 3.1 Dual-Mode System

#### A. Explore Mode (Default)
- **Movement Controls:**
  - **Keyboard:** `WASD` or Arrow keys for fluid 8-directional movement.
  - **Mouse / Trackpad:** Raycasted click-to-move / hold-to-move anywhere on the water surface with a visual ripple/target indicator.
  - **Jump:** `Spacebar` for hopping onto stepping stones, wooden docks, and rocks.
  - **Sprint / Splash-Dash:** `Shift` key activates a rapid splash-dash with enhanced trail effects.
- **Camera:** Smooth third-person damped follow camera (`drei` `CameraControls` or lerped `useFrame` follow logic) maintaining an isometric/semi-top-down vista of the pond.
- **Portfolio Landmarks (4 Zones):**
  1. **About Zone:** Electronics & Communication Engineering (ECE) undergrad bridging hardware/low-level systems and modern software engineering.
  2. **Projects Zone:** High-performance systems and web projects (C++/Linux Reverse Proxy & Load Balancer, In-Memory Key-Value Store, 3D Interactive Web Worlds).
  3. **Skills & CP Zone:** C++, Linux Systems, Computer Networks, Operating Systems, Data Structures & Algorithms (Codeforces / LeetCode), and MERN stack.
  4. **Contact Zone:** Interactive links for GitHub, LinkedIn, Email, and downloadable Resume.
- **Top HUD Bar:**
  - Quick-navigation pills: Clicking a section directly triggers either an auto-run path to the landmark or directly opens the glassmorphism detail drawer.
  - "Play Pond Challenge" toggle button.
  - Audio mute/unmute toggle.

#### B. Game Mode ("Pond Challenge")
- **Activation:** Initiated via the "Play Pond Challenge" button on the HUD.
- **Timer:** 45-second countdown timer displayed with an urgent yet aesthetic gauge.
- **Objectives:**
  - Light 10–12 randomly or strategically placed floating lotus lanterns across the pond.
  - Pass through speed-boost water rings that temporarily increase run velocity and trigger splash sound effects.
  - Tag all 4 portfolio landmark shrines.
- **Win / High Score State:**
  - Completion modal displays remaining time and completion score.
  - Best completion time is persisted in `localStorage`.
  - Option to replay or smoothly return to Explore Mode.

---

## 4. Audio-Visual Design & Aesthetic (Studio Ghibli Inspired)

### 4.1 Shallow Water Aesthetic
- **Water Body:**
  - Submerged sand/pebble bed with gentle color gradient (warm sand #e6cf94 to soft teal #6db7b4).
  - Translucent water plane with animated vertex wave micro-ripples and UV distortion.
  - Expanding circular ripple rings spawned at the character's feet during walking, running, and jump landing.
  - Particle spray splashes spawned on footsteps and dash bursts.

### 4.2 Foliage & World Atmosphere
- Soft directional sunlight with warm ambient fill, mimicking golden afternoon or crisp morning sun.
- Instanced water lilies, floating blossoms, reeds, and perimeter rocks.
- Glowing lotus lanterns with gentle emissive pulse and orbiting fireflies (point light / particle cluster).

### 4.3 Procedural Audio (Web Audio API)
- Zero-external-dependency audio generator synthesized via Web Audio API:
  - Procedural soft water slosh / splash sounds keyed to footstep intervals and jump landings.
  - Gentle pentatonic / wind chime chime tones when lighting lanterns or entering landmark zones.
  - Global audio mute toggle stored in user preferences.

---

## 5. Iterative Build Roadmap

```mermaid
flowchart TD
    M1["Milestone 1 (Current Target)<br/>Playable MVP & World Foundation"] --> M2["Milestone 2<br/>Game Mechanics & Pond Challenge"]
    M2 --> M3["Milestone 3<br/>Shallow-Water Feel & Procedural Audio"]
    M3 --> M4["Milestone 4<br/>Visual Polish, 3D Assets & Ghibli Shaders"]
```

### Milestone 1: Playable MVP Foundation (COMPLETED)
- [x] Initialize project with Vite, React, Three.js, `@react-three/fiber`, `@react-three/drei`, and `zustand`.
- [x] PlayLuma Golden-Hour Twilight Palette: Translucent warm dusky water (`#5c3842`) + submerged sandy bed (`#6e5043`) + golden sunbeam reflection sheen.
- [x] Organic Pond Flora: Clustered blooming pink, white, and blue lotus blossoms with golden stamen centers + notched dark-green waxy lily pads.
- [x] Submerged Aquatic Life: Swaying underwater eelgrass clumps and riverbed stones visible through the clear water.
- [x] Floating Twilight Fireflies: Ambient twinkling particles hovering over water and lotus clusters.
- [x] Character Controller: Straw bamboo sedge hat, indigo tunic, Spacebar jump, click-to-move, and continuous dynamic water ripples at character's feet.
- [x] Steeper PlayLuma Top-Down Camera (~65° pitch) framing water reflections and foliage.
- [x] Japanese Stone Lantern Shrines with glowing firefly chambers and dark frosted-glass badges.
- [x] Minimalist Dark Glassmorphism HUD Bar with smooth drawer navigation.

### Milestone 2: Game Mechanics & "Pond Challenge"
- [ ] Implement `zustand` game state slice (idle, playing, won, lost, timer, score, high score in `localStorage`).
- [ ] Spawn 10–12 collectible glowing lotus lantern meshes across the pond with bobbing float animation.
- [ ] Spawn speed-boost rings with transient velocity multipliers.
- [ ] Proximity collection logic and shrine tagging tracking inside `useFrame`.
- [ ] Timer countdown and victory/retry HUD overlay.
- [ ] Circle-to-circle collision with perimeter rocks/boundary.

### Milestone 3: Shallow-Water Dynamics & Procedural Audio
- [ ] Footstep ripple system: ring geometries expanding, fading, and pooling on the water surface.
- [ ] Water droplet splash particle burst on run, jump, and dash.
- [ ] Web Audio API synthesizer for dynamic water sloshes, splashes, and tranquil chimes with zero external audio assets.
- [ ] Mute toggle control connected to the audio engine.

### Milestone 4: Visual Polish & Studio Ghibli Shading
- [ ] Replace player capsule with a stylized rigged 3D character (`.glb`) with idle, running, and jumping animations.
- [ ] Replace landmark rings with custom 3D architectural shrines/structures (Torii gate, stone lantern, wooden pier, tea house pavilion).
- [ ] Instanced rendering for lily pads, water reeds, and glowing lotus blossoms.
- [ ] Ambient fireflies floating around lanterns and shrines.
- [ ] Final performance audit for rock-solid 60 FPS on integrated graphics.
