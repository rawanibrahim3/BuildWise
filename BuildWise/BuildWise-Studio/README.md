# BuildWise 3D Engine

Standalone 3D architectural home builder, PBR interior editor, automated 3D asset manager, and Blender Cycles rendering pipeline.

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

## Build & Production

```bash
npm run build
npm start
```

## Project Structure

- `src/engine/` — Pure Three.js WebGL2 engine (`BuildWiseViewport.ts`, `geometryBuilder.ts`, `furnitureLibrary.ts`, `proceduralTextures.ts`)
- `src/components/` — Modular React UI (`Viewport3D.tsx`, `LeftSidebar.tsx`, `RightInspector.tsx`, `BottomToolbar.tsx`, `AssetDashboard.tsx`, `ProjectsManager.tsx`, `RenderStudio.tsx`)
- `src/types/scene.ts` — Shared `BuildWiseSceneV1` schema contract
- `server.ts`, `server/` — Express REST API, validated asset uploader, compliant external repository search, and Blender render service
- `blender/render_scene.py` — Blender 4.0+ Cycles reconstruction and rendering script (AgX, OpenImageDenoise, Nishita sky, exact Boolean cutouts)
- `db/schema.sql` — Production PostgreSQL schema
- `docs/SCENE_SCHEMA.json` & `docs/ARCHITECTURE.md` — Interchange schema, API reference, and Build & Wise integration guide

## Running Blender Cycles Renders Locally

When exporting a render bundle from the **Render** tab (`scene.json` + `render_scene.py`), execute on any machine with Blender 4.0+:

```bash
blender --background --python render_scene.py -- --scene scene.json --output render.png
```

## Optional Server Environment Variables

Set these in `.env` (never commit real secrets):

- `PORT=3000`
- `SKETCHFAB_API_TOKEN=` (enables permitted downloadable Sketchfab searches)
- `BLENDERKIT_API_KEY=` (enables BlenderKit connector)
- `BLENDER_PATH=blender` (path to Blender binary when installed on the server)
- `RENDER_WORKER_URL=` (optional external Cycles worker URL)
