# 🍃 Studio Ghibli Shallow Water 3D Portfolio

An interactive, poetic 3D web experience inspired by Studio Ghibli shallow water aesthetics. Built with **React**, **Three.js / React Three Fiber**, and **GLSL shaders**.

---

## 🚀 How to Run Locally

### Prerequisites
- **Node.js**: version 18.x or later installed on your computer ([Download Node.js](https://nodejs.org/)).

### Steps to Run

1. **Open your terminal or command prompt** (PowerShell, Command Prompt, or VS Code terminal).
2. **Navigate to the project directory**:
   ```bash
   cd "C:\Users\mayan\Downloads\portfolio\3_DPort"
   ```
3. **Install dependencies** (only needed the first time):
   ```bash
   npm install
   ```
4. **Start the local development server**:
   ```bash
   npm run dev
   ```
5. **Open your browser**:
   Click or open: **`http://localhost:3000/`** (or the URL printed in the terminal, such as `http://localhost:5173/`).

---

## 🎮 Controls & Shortcuts

| Action | Control |
|---|---|
| **Move Character** | `W`, `A`, `S`, `D` or **Click on Water** |
| **Dash / Sprint** | Hold `Shift` while moving |
| **Hop / Jump** | `Spacebar` |
| **Toggle Resolution Mode** | Press **`R`** (switches between High Res & Pixel Mode) |
| **Spell with Flowers** | Click `WELCOME`, `MAYANK`, or `GHIBLI` in the top bar |
| **Teleport to Section** | Click any Landmark shrine button in the top navigation |

---

## ✨ Key Features & Visual Systems

- **Dappled Canopy Light (*Komorebi* / 木漏れ日)**: Procedural canopy shadows filtering through unseen overhead tree crowns, casting alternating bands of warm 5:00 PM sunlight and cool, tranquil forest shade with fluttering wind physics.
- **Dual Resolution Modes**:
  - **High Res Mode**: Crisp native retina pixel density (`2.0x`) with smooth filtering.
  - **Pixel Mode**: Stylized retro pixel quantization (`0.88x`) with nearest-neighbor scaling.
- **Custom Sunset Water Surface**: Low-frequency ripples, painterly cumulus cloud reflections, and dynamic transparency revealing the riverbed below.
- **Neutral Riverbed Silt & Caustics**: Sunlit brown peat/silt bed (elevation $y = -0.90\text{m}$) with animated Voronoi water ripple caustics.
- **Clustered River Rocks**: Smooth, river-worn boulders nestled safely below the water surface ($y \le -0.34\text{m}$).
- **Two-Layered Parabolic Fountain Plants**: Parabolic fountain grass blades swaying organically with passing water currents, clustered around rock formations.
- **Luminous Fish Schools**: High-definition Studio Ghibli fish with plump drop bellies, 3D eyes, countershaded pearl tones, and swimming dynamics.
- **Glassmorphism HUD**: Top navigation bar, proximity drawers, and flower word spelled out in blossoms.

---

## 📦 Building for Production

To create a production-ready optimized build:
```bash
npm run build
```
To preview the production build locally:
```bash
npm run preview
```
