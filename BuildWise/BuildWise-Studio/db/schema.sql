-- BuildWise 3D Engine — Production PostgreSQL Schema
-- Used when scaling from standalone local JSON persistence to hosted PostgreSQL / Build & Wise platform integration.

CREATE TABLE IF NOT EXISTS projects (
  id VARCHAR(80) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  description TEXT DEFAULT '',
  room_count INT NOT NULL DEFAULT 0,
  wall_count INT NOT NULL DEFAULT 0,
  object_count INT NOT NULL DEFAULT 0,
  thumbnail_accent VARCHAR(16) DEFAULT '#C89236',
  scene_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assets (
  id VARCHAR(80) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(40) NOT NULL,
  format VARCHAR(16) NOT NULL CHECK (format IN ('glb', 'gltf', 'obj', 'fbx', 'procedural')),
  source VARCHAR(40) NOT NULL,
  source_id VARCHAR(160),
  source_url TEXT,
  author VARCHAR(160),
  license VARCHAR(160) NOT NULL,
  license_url TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('approved', 'pending', 'rejected')),
  file_path TEXT,
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  sha256 CHAR(64) NOT NULL UNIQUE,
  dimensions_json JSONB NOT NULL,
  poly_count INT NOT NULL DEFAULT 0,
  texture_status VARCHAR(32) NOT NULL DEFAULT 'none',
  validation_passed BOOLEAN NOT NULL DEFAULT TRUE,
  validation_notes JSONB NOT NULL DEFAULT '[]',
  tags JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assets_category_status ON assets (category, status);
CREATE INDEX IF NOT EXISTS idx_assets_source ON assets (source);

CREATE TABLE IF NOT EXISTS render_jobs (
  id VARCHAR(80) PRIMARY KEY,
  project_id VARCHAR(80) REFERENCES projects(id) ON DELETE SET NULL,
  project_name VARCHAR(160) NOT NULL,
  stage VARCHAR(32) NOT NULL DEFAULT 'blender_cycles',
  status VARCHAR(32) NOT NULL,
  settings_json JSONB NOT NULL,
  camera_json JSONB NOT NULL,
  blender_version VARCHAR(120),
  image_url TEXT,
  scene_bundle_url TEXT NOT NULL,
  python_script_url TEXT NOT NULL,
  logs_json JSONB NOT NULL DEFAULT '[]',
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_render_jobs_project ON render_jobs (project_id, created_at DESC);
