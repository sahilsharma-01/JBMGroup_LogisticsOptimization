# JBMGroup_LogisticsOptimization

> **JBM LoadIQ**: Enterprise-grade 3D Volumetric Load Optimization, Axle Load Physics, Dynamic Stability, and Outbound Logistics Platform for JBM Group.

---

## 📌 Overview

**JBM Logistics Optimization Platform (LoadIQ)** is an advanced operations engineering platform designed for automotive manufacturing and freight logistics. It automates 3D multi-drop container loading, real-time axle weight distribution compliance, tie-down/securing verification, ride simulation, and dock scheduling.

---

## 🚀 Key Features & Capabilities

### 1. 3D Volumetric Packing Engine (`JBM LoadIQ`)
- **Column Building**: Pre-stacks identical handling units (pallets, steel bins, crates) based on superimposed load ratings and clear internal vehicle height.
- **Guided 2D Placement**: Maximal-Rectangles floor decomposition with multi-drop LIFO (Last-In-First-Out) zone constraints.
- **Center of Gravity Steering**: Actively couples 2D placement to target longitudinal axle weight limits.
- **Handling Constraints**: Respects package tilt limits, stacking factor, and material safety classifications.

### 2. Vehicle Dynamics & Axle Physics Engine
- **Axle Distribution**: Real-time multi-axle weight distribution calculation across steering and drive/trailer axles.
- **Center of Gravity (CG) Analytics**: 3D CG tracking (X: longitudinal, Y: lateral, Z: vertical) relative to truck chassis geometry.
- **Dynamic Stability Analysis**: Roll threshold, pitch angles, and braking deceleration slip/tip safety factor checks.
- **Road Ride Simulation**: Numerical simulation of dynamic road bump response, chassis roll, and transient cargo shifts.

### 3. Cargo Securing & Compliance
- **Tie-Down & Lashing**: Dynamic friction coefficients, tie-down strap tensioning calculations, and lashing point capacity checks.
- **Motor Vehicle Act / Indian CMVR Compliance**: Verification against gross vehicle weight (GVW) limits, legal axle overhangs, and axle load caps.
- **Digital Dock Sheets**: Visual printable packing manifest, fork-truck loading sequences, and driver handover sheets.

### 4. Interactive 3D Digital Twin Viewport
- **Three.js Visualizer**: Real-time interactive 3D rendering with orbit controls, cargo layer peeling, cut-plane views, and realistic truck models (`indian_truck.glb`).
- **Load Pattern Blueprint**: 2D top-down, side-elevation, and rear-elevation cross sections with dimensioning and weight labels.

### 5. Outbound Logistics & Dispatch Suite
- **Operations Dashboard**: Fleet utilization metrics, volume efficiency, average axle balance score, and daily throughput.
- **Dock Scheduler**: Bay allocation, turnaround time forecasting, and crane/forklift scheduling.
- **Dispatch Queue**: Real-time consignment status, manifest generation, and gate clearance checks.
- **Fleet Management**: Asset tracking, vehicle specification profiles, and maintenance health logs.

---

## 🛠️ Architecture & Tech Stack

- **Frontend & UI**: React 19, Vite, Modern CSS (Responsive CSS Grid & Flexbox)
- **3D Graphics & Rendering**: Three.js, WebGL, GLTF/GLB Loader
- **Mathematical / Physics Simulation**: Pure JavaScript deterministic physics and optimization algorithms
- **Linting & Code Quality**: Oxlint

---

## 📁 Repository Structure

```
JBMGroup_LogisticsOptimization/
├── README.md                                          # Project documentation
├── .gitignore                                         # Git ignore configuration
├── JBM Logistics Optimization Platform(BRD)_v1.0.pdf  # Business Requirement Document
├── JBM-Logistics-Optimization-Platform_Summary.pdf    # Executive summary
└── app/
    ├── package.json                                   # Frontend dependencies and scripts
    ├── vite.config.js                                 # Vite bundler configuration
    ├── index.html                                     # Web application entrypoint
    ├── public/                                        # 3D truck models (.glb), SVG icons
    └── src/
        ├── App.jsx                                    # Main application shell & routing
        ├── main.jsx                                   # React DOM root mounting
        ├── index.css                                  # Global design system & theme tokens
        ├── components/
        │   ├── Header.jsx                             # Application top navbar
        │   ├── Sidebar.jsx                            # Navigation sidebar
        │   ├── LoadViewport3D.jsx                     # Three.js 3D truck & cargo renderer
        │   ├── LoadPatternBlueprint.jsx               # Technical 2D blueprint views
        │   ├── loadplanner/                           # Modular planner panels (Inputs, Stability, Securing, etc.)
        │   └── three/                                 # Procedural & realistic truck loaders
        ├── engine/
        │   ├── packer.js                              # JBM LoadIQ 3D bin packing heuristic
        │   ├── physics.js                             # Axle weight & static equilibrium
        │   ├── dynamics.js                            # Lateral roll, pitch & dynamic braking
        │   ├── securing.js                            # Strapping & tie-down calculations
        │   ├── ride.js                                # Road ride & vibration simulation
        │   ├── specs.js                               # Vehicle and standard cargo specifications
        │   ├── loadPlan.js                            # High-level plan orchestrator
        │   └── analytics.js                           # Efficiency & compliance metric calculations
        ├── pages/
        │   ├── Dashboard.jsx                          # Executive KPI overview
        │   ├── LoadPlanner.jsx                        # 3D interactive load planning workspace
        │   ├── DockScheduler.jsx                      # Dock bay allocation & timing
        │   ├── DispatchQueue.jsx                      # Outbound order queue & dispatch status
        │   ├── FleetView.jsx                          # Fleet vehicle profiles & capacity
        │   └── Compliance.jsx                         # CMVR & safety compliance engine
        └── data/
            └── seedData.js                            # Seed cargo, vehicle, and dispatch data
```

---

## ⚡ Quickstart Guide

### Prerequisites
- Node.js (v18.0.0 or higher recommended)
- npm or yarn

### Installation & Run

1. Navigate to the project directory:
   ```bash
   cd /home/ubuntu/JBMGroup_LogisticsOptimization
   ```

2. Install dependencies:
   ```bash
   cd app && npm install && cd ..
   ```

3. Launch development server directly:
   ```bash
   ./start_app.sh
   # or from app directory:
   cd app && npm run dev
   ```

4. Run as background daemon in GNU Screen (production / server):
   ```bash
   screen -dmS logistics_optimization /home/ubuntu/JBMGroup_LogisticsOptimization/start_app.sh
   # Check active screens
   screen -ls
   # Attach to console
   screen -r logistics_optimization
   ```

5. Run test suite:
   ```bash
   npm test
   # or from app directory:
   cd app && npm test
   ```

6. Build for production:
   ```bash
   npm run build
   # or from app directory:
   cd app && npm run build
   ```

7. Run linter:
   ```bash
   npm run lint
   # or from app directory:
   cd app && npm run lint
   ```

---

## ✅ What the app does today

One screen, **Load Optimizer**: pick the truck, add trolleys / bins / loose parts (or import the SAP delivery list), and see how full the truck is, how much empty air is left, how many trucks are needed versus the usual way of loading, and the rupees saved at your cost per trip. Print the loading sheet for the dock. **Savings Summary** is the one-page view for leadership.

Run it with `cd app && npm install && npm run dev`. No server needed.

## 🏭 Later phase (built, not in the menu): Plan → Load → Prove

| Step | Who | Page | What is recorded |
|---|---|---|---|
| Plan | Dispatch planner (PC) | `#plan` (Quick release) | One SAP file per shift, grouped by ship-to. Customers with a saved standard pattern (truck class + lane) are solved, split across trucks if needed, and released in one click |
| Plan (exceptions) | Dispatch planner | `#loadPlanner` (3D) | New customers, predicted overloads, unplaceable units, or splits above the provable truck bound |
| Load | Checker at the staging lane or dock door (tablet + scanner) | `#dock` | Truck registration on arrival, every scan, reject, override and undo, append-only |
| Prove | Plant head | `#results` | Fill, scan compliance, wrong units stopped, weighbridge error, ROI |

### Run at a plant
```bash
cd app
npm install
npm run build
LOADIQ_TOKEN=<plant-secret> npm run server   # http://<server-ip>:8787, sqlite in app/data/
npm test                                      # engine, Code 128, SAP import, dock rules
```
For development, run `npm run server` and `npm run dev` in two terminals (Vite proxies `/api`).

### Showcase (demo data)
```bash
cd app
npm run demo        # seeds data/loadiq-demo.db, builds, serves on :8787 with LOADIQ_DEMO=1
```
- Three simulated pilot weeks at J2 (≈150 closed trucks on 5 lanes), 3 trucks open at the dock, 5 standard patterns.
- Every plan is a real engine solve of `public/demo/sap_deliveries_J2_shiftA.csv` (quantities varied per trip); every scan goes through the real dock rules; summaries use the real server code. Simulated: loader behaviour (overrides, staging adoption, wrong units presented), weighbridge spread, QA holds.
- Screens auto sign in and show a **DEMO DATA** badge. Quick release gets a "Load demo shift" button (includes one wooden-pallet row that SAP import rejects, and one new customer without a pattern).
- The seeder refuses any database path without "demo" in it; never point `LOADIQ_DEMO=1` at a pilot database.

### Inputs the plant must supply
- **SAP delivery file**: VL06O item list as CSV/TSV with `Delivery`, `Material`, `Qty`, `Packaging` (or `VBELN`, `MATNR`, `LFIMG`, `VHILM`); optional `Pcs/Pack`, `Net weight`. Packaging codes must exist in the Trolley/Bin master; unknown codes are rejected, never guessed.
- **Asset tags**: permanent Code 128 tags on returnable packaging in the form `<type>-<serial>` (e.g. `TR-1500-0042`). These need no per-trip paper.
- **Per-trip labels**: only for stacks (one label per stack of bins, `JBM-<part>-S<seq>`) and loose units without a tag. The dock prints exactly those from "Print labels".
- **Ship-to column** in the SAP file, so deliveries can be matched to standard patterns.
- **Scanners**: any USB/Bluetooth keyboard-wedge 1D scanner sending Enter after the code.
- **Lane data**: trips/day, ₹/trip and contract type (per-trip vs fixed monthly), entered on the Results page.

### Known limits (pilot)
- One shared token per plant and self-declared user names; move to JBM AD / Entra ID SSO before wider rollout. Serve over HTTPS on anything beyond an isolated plant LAN.
- SAP is read-only via file import; the OData delivery API and GI write-back are later phases.
- Axle and GVW figures are predictions from declared weights. The gate weighbridge is the legal check; the Results page tracks prediction error against it.
- Dashboard, Dispatch Queue, Dock Scheduler and Compliance pages still use seed data and are not part of the pilot navigation.

## 📄 License & Confidentiality

Proprietary and confidential. Developed for **JBM Group**. All rights reserved.

