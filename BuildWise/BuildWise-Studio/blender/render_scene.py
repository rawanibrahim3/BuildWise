#!/usr/bin/env python3
"""
BuildWise 3D Engine — Blender Cycles Scene Reconstruction & Render Script
Compatible with Blender 4.0+ (AgX color management, OpenImageDenoise, Principled BSDF v2).

Usage:
    blender --background --python blender/render_scene.py -- --scene scene.json --output render.png
"""

import argparse
import json
import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Vector, Matrix, Euler
except ImportError:
    print("This script must be executed inside Blender's bundled Python runtime.")
    sys.exit(1)


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Render BuildWiseSceneV1 with Blender Cycles.")
    parser.add_argument("--scene", required=True, help="Path to BuildWiseSceneV1 JSON file")
    parser.add_argument("--output", required=True, help="Output PNG file path")
    return parser.parse_args(argv)


def three_to_blender_pos(pos):
    """Convert Three.js right-handed Y-up (x, y, z) to Blender Z-up (x, -z, y)."""
    return (float(pos["x"]), -float(pos["z"]), float(pos["y"]))


def hex_to_rgba(hex_str):
    h = (hex_str or "#CCCCCC").lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    # sRGB to linear approximation for Cycles shaders
    def to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (to_lin(r), to_lin(g), to_lin(b), 1.0)


def kelvin_to_rgb(kelvin):
    temp = max(1000.0, min(40000.0, float(kelvin))) / 100.0
    if temp <= 66:
        r = 255.0
        g = 99.4708025861 * math.log(temp) - 161.1195681661
        b = 0.0 if temp <= 19 else 138.5177312231 * math.log(temp - 10) - 305.0447927307
    else:
        r = 329.698727446 * ((temp - 60) ** -0.1332047592)
        g = 288.1221695283 * ((temp - 60) ** -0.0755148492)
        b = 255.0
    return (
        max(0.0, min(1.0, r / 255.0)),
        max(0.0, min(1.0, g / 255.0)),
        max(0.0, min(1.0, b / 255.0)),
    )


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_pbr_material(cfg, fallback_name="Material"):
    if not cfg:
        cfg = {"name": fallback_name, "color": "#DCD9D2", "roughness": 0.7, "metalness": 0.0}
    mat_name = f"{cfg.get('id', fallback_name)}_{cfg.get('color', '')}"
    existing = bpy.data.materials.get(mat_name)
    if existing:
        return existing

    mat = bpy.data.materials.new(name=mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = hex_to_rgba(cfg.get("color", "#DCD9D2"))
    bsdf.inputs["Roughness"].default_value = float(cfg.get("roughness", 0.65))
    bsdf.inputs["Metallic"].default_value = float(cfg.get("metalness", 0.0))
    bsdf.inputs["IOR"].default_value = float(cfg.get("ior", 1.5))

    transmission = float(cfg.get("transmission", 0.0))
    if transmission > 0.01 and "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    elif transmission > 0.01 and "Transmission" in bsdf.inputs:
        bsdf.inputs["Transmission"].default_value = transmission

    # Procedural subtle micro-noise bump for realistic Cycles surface breakup
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = float(cfg.get("tileScale", 1.0)) * 18.0
    noise.inputs["Detail"].default_value = 6.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = min(0.35, float(cfg.get("normalScale", 0.25)) * 0.18)
    bump.inputs["Distance"].default_value = 0.015

    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def create_box(name, size_xyz, loc_blender, mat, rot_z=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc_blender)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size_xyz[0], size_xyz[1], size_xyz[2])
    obj.rotation_euler = (0.0, 0.0, rot_z)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat:
        obj.data.materials.append(mat)
    return obj


def build_plot_pad(plot_bounds):
    if not plot_bounds:
        return
    w = float(plot_bounds.get("width", 14.0))
    d = float(plot_bounds.get("depth", 10.0))
    mat = create_pbr_material(
        {"id": "mat_site_pad", "color": "#20242C", "roughness": 0.9, "metalness": 0.08},
        "SitePad",
    )
    create_box("build_plot_pad", (w + 0.5, d + 0.5, 0.05), (0.0, 0.0, -0.20), mat)


def build_garden(garden):
    length = max(2.0, float(garden.get("length", 8.0)))
    width = max(2.0, float(garden.get("width", 3.5)))
    cx, cy, _ = three_to_blender_pos(
        {"x": garden.get("centerX", 0.0), "y": 0.0, "z": garden.get("centerZ", 0.0)}
    )
    gid = garden.get("id", "garden")
    surf_mat = create_pbr_material(garden.get("surfaceMaterial"), "GardenSurface")
    create_box(f"{gid}_surface", (length, width, 0.12), (cx, cy, -0.08), surf_mat)

    curb_mat = create_pbr_material(
        {"id": "mat_garden_curb", "color": "#C8BFAE", "roughness": 0.72, "metalness": 0.0},
        "GardenCurb",
    )
    ct = 0.14
    create_box(f"{gid}_curb_n", (length + ct * 2, ct, 0.08), (cx, cy + width / 2 + ct / 2, 0.0), curb_mat)
    create_box(f"{gid}_curb_s", (length + ct * 2, ct, 0.08), (cx, cy - width / 2 - ct / 2, 0.0), curb_mat)
    create_box(f"{gid}_curb_w", (ct, width, 0.08), (cx - length / 2 - ct / 2, cy, 0.0), curb_mat)
    create_box(f"{gid}_curb_e", (ct, width, 0.08), (cx + length / 2 + ct / 2, cy, 0.0), curb_mat)

    if garden.get("hasPathway"):
        stone_mat = create_pbr_material(
            {"id": "mat_stepping_stone", "color": "#DCD4C5", "roughness": 0.68, "metalness": 0.0},
            "SteppingStone",
        )
        px = cx - length * 0.28 if garden.get("hasPool") else cx
        count = max(3, min(7, int((width - 0.8) / 0.65)))
        for i in range(count):
            t = 0.5 if count == 1 else i / (count - 1)
            sz_three = float(garden.get("centerZ", 0.0)) - width / 2 + 0.65 + t * (width - 1.3)
            create_box(f"{gid}_step_{i}", (0.92, 0.44, 0.045), (px, -sz_three, 0.004), stone_mat)

    if garden.get("hasHedgeBorder"):
        hedge_mat = create_pbr_material(
            {"id": "mat_hedge_boxwood", "color": "#3F5D37", "roughness": 0.9, "metalness": 0.0},
            "BoxwoodHedge",
        )
        hd = 0.36
        hh = 0.62
        create_box(f"{gid}_hedge_w", (hd, max(1.0, width - 0.4), hh), (cx - length / 2 + hd / 2 + 0.04, cy, hh / 2 - 0.02), hedge_mat)
        create_box(f"{gid}_hedge_e", (hd, max(1.0, width - 0.4), hh), (cx + length / 2 - hd / 2 - 0.04, cy, hh / 2 - 0.02), hedge_mat)

    if garden.get("hasPool"):
        p_len = min(length - 1.2, max(2.2, float(garden.get("poolLength", min(5.2, length * 0.48)))))
        p_wid = min(width - 1.0, max(1.8, float(garden.get("poolWidth", min(2.8, width * 0.64)))))
        px = cx + (length * 0.16 if garden.get("hasPathway") else 0.0)
        basin_mat = create_pbr_material(
            {"id": "mat_pool_basin", "color": "#1B6F85", "roughness": 0.35, "metalness": 0.0},
            "PoolBasin",
        )
        water_mat = create_pbr_material(
            {"id": "mat_pool_water_cycles", "color": "#3DA5B8", "roughness": 0.05, "metalness": 0.0, "transmission": 0.85, "ior": 1.33},
            "PoolWater",
        )
        create_box(f"{gid}_pool_basin", (p_len, p_wid, 0.06), (px, cy, -0.02), basin_mat)
        create_box(f"{gid}_pool_water", (p_len - 0.04, p_wid - 0.04, 0.02), (px, cy, 0.045), water_mat)


def build_room(room, elev=0.0):
    cx, cy, cz = three_to_blender_pos({"x": room["centerX"], "y": elev, "z": room["centerZ"]})
    floor_mat = create_pbr_material(room.get("floorMaterial"), "Floor")
    create_box(f"{room['id']}_floor", (room["length"], room["width"], 0.08), (cx, cy, cz - 0.04), floor_mat)

    if room.get("showCeiling", False):
        ceil_mat = create_pbr_material(room.get("ceilingMaterial"), "Ceiling")
        create_box(
            f"{room['id']}_ceiling",
            (room["length"], room["width"], 0.12),
            (cx, cy, cz + room["wallHeight"] + 0.06),
            ceil_mat,
        )


def build_wall_with_openings(wall, elev=0.0):
    sx, sz = float(wall["start"]["x"]), float(wall["start"]["z"])
    ex, ez = float(wall["end"]["x"]), float(wall["end"]["z"])
    dx, dz = ex - sx, ez - sz
    length = math.hypot(dx, dz)
    if length < 0.05:
        return

    height = float(wall["height"])
    thickness = float(wall["thickness"])
    angle = math.atan2(-dz, dx)  # Blender XY angle matching Three.js -z -> y
    mid_x = (sx + ex) / 2.0
    mid_y = -(sz + ez) / 2.0

    wall_mat = create_pbr_material(wall.get("material"), "Wall")
    wall_obj = create_box(wall["id"], (length, thickness, height), (mid_x, mid_y, elev + height / 2.0), wall_mat, rot_z=angle)

    for opening in wall.get("openings", []):
        ow = float(opening["width"])
        oh = float(opening["height"])
        sill = float(opening.get("sillHeight", 0.0))
        offset = float(opening["offset"])
        local_x = offset - length / 2.0

        # World coords of opening center along wall axis
        ox = mid_x + math.cos(angle) * local_x
        oy = mid_y + math.sin(angle) * local_x
        oz = elev + sill + oh / 2.0

        # Exact Boolean cut-through
        cutter = create_box(
            f"cutter_{opening['id']}",
            (ow, thickness + 0.12, oh),
            (ox, oy, oz),
            None,
            rot_z=angle,
        )
        mod = wall_obj.modifiers.new(name=f"Bool_{opening['id']}", type="BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        mod.object = cutter
        bpy.context.view_layer.objects.active = wall_obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(cutter, do_unlink=True)

        # Frame + glazing/panel reconstruction
        frame_mat = create_pbr_material(opening.get("frameMaterial"), "Frame")
        frame_t = 0.05
        create_box(f"{opening['id']}_top", (ow, thickness, frame_t), (ox, oy, elev + sill + oh - frame_t / 2), frame_mat, angle)
        create_box(f"{opening['id']}_bot", (ow, thickness, frame_t), (ox, oy, elev + sill + frame_t / 2), frame_mat, angle)

        panel_mat = create_pbr_material(opening.get("panelMaterial"), "Panel")
        panel_thick = 0.02 if opening["type"] == "window" else 0.045
        create_box(f"{opening['id']}_panel", (ow - frame_t * 2, panel_thick, oh - frame_t * 2), (ox, oy, oz), panel_mat, angle)


def build_column(col, elev=0.0):
    pos = three_to_blender_pos(col["position"])
    h = float(col["height"])
    mat = create_pbr_material(col.get("material"), "Column")
    if col.get("shape") == "circular":
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=48,
            radius=float(col["width"]) / 2.0,
            depth=h,
            location=(pos[0], pos[1], elev + pos[2] + h / 2.0),
        )
        obj = bpy.context.active_object
        obj.name = col["id"]
        obj.data.materials.append(mat)
    else:
        create_box(col["id"], (col["width"], col["depth"], h), (pos[0], pos[1], elev + pos[2] + h / 2.0), mat)


def build_object_placeholder(obj_cfg, elev=0.0):
    """Imports external GLB/OBJ/FBX when locally available, otherwise builds proportional blockout."""
    pos = three_to_blender_pos(obj_cfg["position"])
    dims = obj_cfg["baseDimensions"]
    sx, sy, sz = obj_cfg["scale"]["x"], obj_cfg["scale"]["y"], obj_cfg["scale"]["z"]
    w = float(dims["width"]) * float(sx)
    d = float(dims["depth"]) * float(sz)
    h = float(dims["height"]) * float(sy)
    rot_z = math.radians(float(obj_cfg["rotation"]["y"]))
    mat = create_pbr_material(obj_cfg.get("primaryMaterial"), obj_cfg["name"])

    local_url = obj_cfg.get("externalModelUrl")
    if local_url and os.path.exists(local_url):
        ext = os.path.splitext(local_url)[1].lower()
        if ext in (".glb", ".gltf"):
            bpy.ops.import_scene.gltf(filepath=local_url)
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=local_url)
        elif ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=local_url)
        return

    # Proportional proxy mesh preserving exact dimensions and transform
    create_box(obj_cfg["id"], (w, d, h), (pos[0], pos[1], elev + pos[2] + h / 2.0), mat, rot_z=rot_z)


def setup_lighting(lighting):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("BuildWiseWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    bg = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.new("ShaderNodeOutputWorld")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_elevation = math.radians(float(lighting.get("sunElevation", 42)))
    sky.sun_rotation = math.radians(float(lighting.get("sunAzimuth", 138)))
    bg.inputs["Strength"].default_value = max(0.05, float(lighting.get("sunIntensity", 2.0)) * 0.35)

    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Interior area & point lights
    for lgt in lighting.get("interiorLights", []):
        if not lgt.get("enabled", True):
            continue
        loc = three_to_blender_pos(lgt["position"])
        ltype = lgt.get("type", "area").upper()
        if ltype not in ("AREA", "POINT", "SPOT"):
            ltype = "AREA"
        ldata = bpy.data.lights.new(name=lgt["id"], type=ltype)
        ldata.energy = float(lgt.get("intensity", 15)) * 12.0
        ldata.color = kelvin_to_rgb(lgt.get("colorTemperature", 4000))
        if ltype == "AREA":
            ldata.size = float(lgt.get("width", 1.5))
            ldata.size_y = float(lgt.get("height", 1.0))
        lobj = bpy.data.objects.new(name=lgt["id"], object_data=ldata)
        lobj.location = loc
        bpy.context.collection.objects.link(lobj)


def setup_camera(cam_cfg):
    cam_data = bpy.data.cameras.new("ArchCamera")
    cam_data.lens = float(cam_cfg.get("focalLength", 32))
    cam_data.sensor_width = 36.0
    cam_obj = bpy.data.objects.new("ArchCamera", cam_data)
    bpy.context.collection.objects.link(cam_obj)

    pos = Vector(three_to_blender_pos(cam_cfg["position"]))
    target = Vector(three_to_blender_pos(cam_cfg["target"]))
    cam_obj.location = pos
    direction = target - pos
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj


def configure_cycles(settings, output_path):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU" if settings.get("useGpu", True) else "CPU"
    scene.cycles.samples = int(settings.get("samples", 256))
    scene.cycles.max_bounces = int(settings.get("maxBounces", 8))

    denoiser = settings.get("denoiser", "OPENIMAGEDENOISE")
    scene.cycles.use_denoising = denoiser != "NONE"
    if denoiser in ("OPENIMAGEDENOISE", "OPTIX"):
        scene.cycles.denoiser = denoiser

    scene.render.resolution_x = int(settings.get("width", 1920))
    scene.render.resolution_y = int(settings.get("height", 1080))
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = os.path.abspath(output_path)

    # AgX Color Management
    scene.view_settings.view_transform = settings.get("colorManagement", "AgX")
    scene.view_settings.look = settings.get("look", "AgX - Medium High Contrast")
    scene.view_settings.exposure = float(settings.get("exposureEV", 0.0))


def main():
    args = parse_args()
    with open(args.scene, "r", encoding="utf-8") as f:
        data = json.load(f)

    clear_scene()
    floor_elevations = {
        fl["id"]: float(fl.get("elevation", 0.0)) for fl in data.get("floors", []) if "id" in fl
    }
    build_plot_pad(data.get("plotBounds"))

    for garden in data.get("gardens", []):
        build_garden(garden)

    for room in data.get("rooms", []):
        build_room(room, floor_elevations.get(room.get("floorId"), 0.0))
    for wall in data.get("walls", []):
        build_wall_with_openings(wall, floor_elevations.get(wall.get("floorId"), 0.0))
    for col in data.get("columns", []):
        build_column(col, floor_elevations.get(col.get("floorId"), 0.0))
    for obj in data.get("objects", []):
        build_object_placeholder(obj, floor_elevations.get(obj.get("floorId"), 0.0))

    setup_lighting(data.get("lighting", {}))
    setup_camera(data.get("camera", {}))
    configure_cycles(data.get("renderSettings", {}), args.output)

    bpy.ops.render.render(write_still=True)
    print(f"[BuildWise Cycles] Render saved to {args.output}")


if __name__ == "__main__":
    main()
