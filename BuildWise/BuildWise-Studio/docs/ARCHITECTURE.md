# BuildWise 3D Engine — Architecture, API & Integration Guide

## 1. Standalone Architecture
BuildWise 3D Engine is structured as an independent, self-contained architectural design and rendering system with strict separation between layers:

- **Frontend 3D Engine (`src/engine/`)**: Pure Three.js WebGL2 engine (`BuildWiseViewport.ts`, `geometryBuilder.ts`, `furnitureLibrary.ts`, `proceduralTextures.ts`) decoupled from React state so `<Viewport3D />` can be embedded directly into **Build & Wise** or any React host app.
- **State & Undo/Redo (`src/store/useSceneStore.ts`)**: Immutable history stack managing `BuildWiseSceneV1` scenes with backend sync and `localStorage` fallback.
- **Backend REST API (`server.ts`, `server/`)**: Express + TypeScript server handling project CRUD, validated 3D asset uploads (`.glb`, `.gltf`, `.obj`, `.fbx`), compliant external API search (`Poly Haven CC0`, `Sketchfab API v3`), and Blender Cycles render job orchestration.
- **Rendering Service (`blender/render_scene.py`, `server/renderService.ts`)**: Two-stage pipeline — Stage A real-time PBR WebGL snapshot + Stage B genuine Blender 4.x Cycles path-tracing script using AgX color management, OpenImageDenoise, Nishita sun/sky, exact Boolean door/window cutouts, and Kelvin interior area lights.
- **Persistence (`data/store.json` + `db/schema.sql`)**: Atomic local JSON store for zero-setup standalone execution, paired with a documented PostgreSQL DDL schema for production deployment.

## 2. REST API Reference

### Health & Capabilities
- `GET /api/health` — Returns engine metadata, counts, and live Blender binary availability.

### Projects
- `GET /api/projects` — List saved projects.
- `GET /api/projects/:id` — Load full project including `BuildWiseSceneV1` JSON.
- `POST /api/projects` — Create a new project (`courtyard_villa` or parametric `blank_room`).
- `PUT /api/projects/:id` — Save updated `BuildWiseSceneV1` scene.
- `POST /api/projects/:id/duplicate` — Clone an existing project.
- `POST /api/projects/import` — Import a previously exported `BuildWiseSceneV1` JSON file.
- `DELETE /api/projects/:id` — Remove a project.

### Asset Library & Automated Collector
- `GET /api/assets?q=&category=&status=&source=` — Searchable, filterable asset library.
- `POST /api/assets/upload` — Multipart upload (`model`) for `.glb`, `.gltf`, `.obj`, `.fbx` with header validation, polygon/dimension extraction, texture check, and SHA-256 deduplication.
- `GET /api/assets/:id/file?f=...` — Confined download stream for uploaded 3D assets.
- `PATCH /api/assets/:id` — Approve, reject, recategorize, or update license metadata.
- `DELETE /api/assets/:id` — Delete user-uploaded or external metadata assets.
- `GET /api/collector/sources` — External repository registry with license & auth rules.
- `GET /api/collector/search?source=poly_haven|sketchfab&q=` — Live compliant metadata search.
- `POST /api/collector/register-external` — Save external metadata record into review queue.

### Blender Cycles Rendering
- `GET /api/render/capabilities` — Checks if `blender` binary exists on the host.
- `GET /api/render/jobs` — Returns persistent render job history.
- `POST /api/render` — Exports `BuildWiseSceneV1` bundle and executes Cycles if Blender is installed, or returns `blender_unavailable` with downloadable `scene.json` + `render_scene.py`.
- `GET /api/render/jobs/:id/scene.json` — Download exported scene JSON.
- `GET /api/render/jobs/:id/render_scene.py` — Download Blender reconstruction script.
- `GET /api/render/jobs/:id/image` — Fetch completed Cycles PNG render.

## 3. Running Blender Cycles Externally (When Host Lacks Blender)
In environments without Blender pre-installed, click **Submit Cycles Job**, download `scene.json` and `render_scene.py`, and run on any GPU/CPU workstation with Blender 4.0+:

```bash
blender --background --python render_scene.py -- --scene scene.json --output render.png
```

## 4. Security Safeguards
- Private credentials (`SKETCHFAB_API_TOKEN`, `BLENDERKIT_API_KEY`) are read strictly from server-side `process.env`.
- Outbound asset search URLs pass an HTTPS host allowlist preventing SSRF to internal networks.
- Uploaded filenames and render job IDs are sanitized and strictly confined inside `data/` using `path.resolve` boundary checks.
- Blender execution uses `execFile` with explicit argument arrays (no shell interpolation).

## 5. Integrating Into Build & Wise
1. Mount `<Viewport3D />` or the entire `<App />` workspace inside your target React portal.
2. Exchange designs strictly via `BuildWiseSceneV1` (`docs/SCENE_SCHEMA.json`).
3. Swap `server/db.ts` with a PostgreSQL client implementing `db/schema.sql`.
4. Point `RENDER_WORKER_URL` to a containerized Blender Cycles GPU worker.
