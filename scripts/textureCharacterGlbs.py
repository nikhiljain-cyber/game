"""Apply reference-matched PBR materials and export the supplied hero meshes.

Run from the project root:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/textureCharacterGlbs.py
"""

from __future__ import annotations

from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
TEXTURES = ROOT / "exports" / "textures"
OUT_MODELS = ROOT / "public" / "models"
PREVIEWS = ROOT / "work" / "model-previews"
EXPORTS = ROOT / "exports"

HEROES = {
    "luffy": {
        "source": ROOT / "raw" / "luffy_user_source.glb",
        "attack": "LuffyPunch",
    },
    "shanks": {
        "source": ROOT / "raw" / "shanks_user_source.glb",
        "attack": "SwordSlash",
    },
}

MATERIALS = ("skin", "hair", "canvas", "fabric", "accent", "pants", "leather", "shirt")
PALETTE = {
    "luffy": {
        "skin": ((0.72, 0.43, 0.31), 0.62),
        "hair": ((0.025, 0.020, 0.018), 0.82),
        "canvas": ((0.76, 0.57, 0.25), 0.88),
        "fabric": ((0.56, 0.065, 0.055), 0.86),
        "accent": ((0.82, 0.55, 0.12), 0.83),
        "pants": ((0.075, 0.20, 0.46), 0.90),
        "leather": ((0.20, 0.11, 0.065), 0.76),
        "shirt": ((0.72, 0.43, 0.31), 0.62),
    },
    "shanks": {
        "skin": ((0.72, 0.42, 0.31), 0.62),
        "hair": ((0.48, 0.055, 0.035), 0.78),
        "canvas": ((0.73, 0.70, 0.62), 0.90),
        "fabric": ((0.025, 0.040, 0.075), 0.84),
        "accent": ((0.22, 0.12, 0.13), 0.78),
        "pants": ((0.27, 0.16, 0.11), 0.90),
        "leather": ((0.18, 0.105, 0.065), 0.76),
        "shirt": ((0.79, 0.77, 0.70), 0.88),
    },
}


def zone_for(name: str, x: float, z: float) -> str:
    """Classify the sculpt into the color regions visible in its reference."""
    if name == "luffy":
        if z < 0.10:
            return "leather"
        if z < 0.62:
            return "skin"
        if z < 0.69:
            return "shirt"  # pale rolled shorts cuff
        if z < 1.08:
            return "pants"
        if z < 1.20:
            return "accent" if abs(x) < 0.20 or x > 0.31 else "fabric"
        if z < 1.47:
            return "skin" if z > 1.34 and abs(x) < 0.12 else "fabric"
        if z < 1.64:
            return "skin" if abs(x) < 0.12 else "fabric"
        if z < 1.82:
            if x > 0.18:
                return "fabric"  # raised red sleeve
            if abs(x) < 0.12:
                return "skin"
            return "fabric" if x < -0.16 else "hair"
        if z < 1.88:
            return "hair" if abs(x) < 0.14 else "canvas"
        if z > 1.91 and 0.08 < x < 0.20:
            return "skin"  # hand touching the straw hat
        return "canvas"

    if z < 0.11:
        return "leather"
    if z < 0.48:
        return "skin"
    if z < 0.89:
        return "pants"
    if z < 1.02:
        return "accent"
    if z < 1.38:
        return "fabric" if abs(x) > 0.23 else "shirt"
    if z < 1.58:
        return "skin" if abs(x) < 0.12 and z > 1.46 else ("shirt" if abs(x) < 0.24 else "fabric")
    if z < 1.80:
        return "skin" if abs(x) < 0.145 else "fabric"
    if z < 1.87:
        return "skin" if abs(x) < 0.12 else "hair"
    return "hair"


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for data in list(bpy.data.meshes):
        if data.users == 0:
            bpy.data.meshes.remove(data)
    for data in list(bpy.data.materials):
        if data.users == 0:
            bpy.data.materials.remove(data)
    for data in list(bpy.data.images):
        if data.users == 0 and not data.packed_file:
            bpy.data.images.remove(data)


def import_and_normalize(name: str, source: Path):
    if not source.exists():
        raise FileNotFoundError(f"Missing supplied source mesh: {source}")
    bpy.ops.import_scene.gltf(filepath=str(source))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh found in {source}")
    hero = max(meshes, key=lambda obj: len(obj.data.polygons))
    for obj in list(bpy.context.scene.objects):
        if obj != hero:
            bpy.data.objects.remove(obj, do_unlink=True)

    world_points = [hero.matrix_world @ vertex.co for vertex in hero.data.vertices]
    low = Vector(tuple(min(point[i] for point in world_points) for i in range(3)))
    high = Vector(tuple(max(point[i] for point in world_points) for i in range(3)))
    height = high.z - low.z
    if height < 0.1:
        raise RuntimeError(f"Invalid mesh bounds for {name}: {tuple(low)} to {tuple(high)}")
    scale = 2.0 / height
    for vertex in hero.data.vertices:
        world = hero.matrix_world @ vertex.co
        vertex.co = ((world.x - (low.x + high.x) * 0.5) * scale,
                     (world.y - (low.y + high.y) * 0.5) * scale,
                     (world.z - low.z) * scale)
    from mathutils import Matrix
    hero.matrix_world = Matrix.Identity(4)
    hero.name = f"{name.title()}_SculptMesh"
    hero.data.name = f"{name.title()}_SculptGeometry"
    hero.data.update()
    for polygon in hero.data.polygons:
        polygon.use_smooth = True
    # Smooth one subdivision before material zoning. It softens the generated
    # sculpt and gives costume borders a denser, less faceted surface.
    bpy.context.view_layer.objects.active = hero
    hero.select_set(True)
    modifier = hero.modifiers.new("OrganicSurfaceRefine", "SUBSURF")
    modifier.subdivision_type = "CATMULL_CLARK"
    modifier.levels = 1
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    return hero


def make_textured_material(hero_name: str, name: str, color, roughness: float):
    paths = {
        "albedo": TEXTURES / f"{hero_name}_{name}_albedo.png",
        "roughness": TEXTURES / f"{hero_name}_{name}_roughness.png",
        "normal": TEXTURES / f"{hero_name}_{name}_normal.png",
    }
    if not all(path.exists() for path in paths.values()):
        raise FileNotFoundError(f"Missing {hero_name} {name} PBR maps; run prepareHeroTextureAtlases.py")

    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, 1.0)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    # The packed albedo already contains the design color; white avoids
    # multiplying that palette twice. Three.js can still tint custom presets.
    shader.inputs["Base Color"].default_value = (1, 1, 1, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Specular IOR Level"].default_value = 0.28
    shader.inputs["Coat Weight"].default_value = 0.03 if name in {"skin", "hair"} else 0.0

    albedo = bpy.data.images.load(str(paths["albedo"]), check_existing=True)
    albedo.pack()
    albedo_node = nodes.new("ShaderNodeTexImage")
    albedo_node.name = f"{name.title()} Albedo"
    albedo_node.image = albedo
    albedo_node.interpolation = "Linear"
    links.new(albedo_node.outputs["Color"], shader.inputs["Base Color"])

    rough_image = bpy.data.images.load(str(paths["roughness"]), check_existing=True)
    rough_image.colorspace_settings.name = "Non-Color"
    rough_image.pack()
    rough_node = nodes.new("ShaderNodeTexImage")
    rough_node.name = f"{name.title()} Roughness"
    rough_node.image = rough_image
    rough_node.image.colorspace_settings.name = "Non-Color"
    rough_node.location = (-500, -150)
    links.new(rough_node.outputs["Color"], shader.inputs["Roughness"])

    normal_image = bpy.data.images.load(str(paths["normal"]), check_existing=True)
    normal_image.colorspace_settings.name = "Non-Color"
    normal_image.pack()
    normal_node = nodes.new("ShaderNodeTexImage")
    normal_node.name = f"{name.title()} Fine Surface Normal"
    normal_node.image = normal_image
    normal_node.image.colorspace_settings.name = "Non-Color"
    normal_node.location = (-500, -360)
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.inputs["Strength"].default_value = 0.42
    normal_map.location = (-220, -340)
    links.new(normal_node.outputs["Color"], normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], shader.inputs["Normal"])
    return material


def apply_uvs_and_materials(hero_name: str, hero):
    bpy.ops.object.select_all(action="DESELECT")
    hero.select_set(True)
    bpy.context.view_layer.objects.active = hero
    if not hero.data.uv_layers:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(island_margin=0.018)
        bpy.ops.object.mode_set(mode="OBJECT")

    materials = {}
    for key in MATERIALS:
        color, roughness = PALETTE[hero_name][key]
        materials[key] = make_textured_material(hero_name, key, color, roughness)
    hero.data.materials.clear()
    keys = list(MATERIALS)
    for key in keys:
        hero.data.materials.append(materials[key])
    indices = {key: index for index, key in enumerate(keys)}
    for polygon in hero.data.polygons:
        polygon.material_index = indices[zone_for(hero_name, polygon.center.x, polygon.center.z)]
        polygon.use_smooth = True
    hero.data.update()


def add_root_animations(root, attack: str):
    clips = {
        "Idle": ([1, 13, 25, 37, 49], [0, 0.010, 0, 0.010, 0], [0, 0.005, 0, -0.005, 0]),
        "Walk": ([1, 7, 13, 19, 25], [0, 0.034, 0, 0.034, 0], [0, -0.018, 0, 0.018, 0]),
        "Run": ([1, 5, 9, 13, 17], [0, 0.058, 0, 0.058, 0], [0, -0.030, 0, 0.030, 0]),
        "Glide": ([1, 7, 13, 19, 25], [0, 0.014, 0, 0.014, 0], [0.085] * 5),
        "Shoot": ([1, 2, 4, 6, 7], [0, 0, 0, 0.010, 0], [0, -0.026, 0.020, 0, 0]),
    }
    clips[attack] = ([1, 3, 6, 9, 13], [0, 0.016, 0.006, 0, 0], [0, -0.035, -0.075, 0.026, 0])
    animation_data = root.animation_data_create()
    for clip_name, (frames, bob, pitch) in clips.items():
        action = bpy.data.actions.new(f"{root.name}_{clip_name}")
        animation_data.action = action
        for frame, height, lean in zip(frames, bob, pitch):
            root.location = (0, 0, height)
            root.rotation_euler = (lean, 0, 0)
            root.keyframe_insert(data_path="location", frame=frame, group="Root Motion")
            root.keyframe_insert(data_path="rotation_euler", frame=frame, group="Root Motion")
        animation_data.action = None
        track = animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 1, action)
        strip.action_frame_start = frames[0]
        strip.action_frame_end = frames[-1]
        strip.frame_start = 1
        strip.blend_type = "REPLACE"
    root.location = (0, 0, 0)
    root.rotation_euler = (0, 0, 0)


def make_detail_material(name, color, roughness=0.7):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, 1)
    material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    return material


def make_face_line(name, points, material, width):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 2
    curve.bevel_depth = width
    curve.bevel_resolution = 3
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, (x, y, z) in zip(spline.points, points):
        point.co = (x, y, z, 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return bpy.context.view_layer.objects.active


def make_face_oval(name, location, scale, material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.materials.append(material)
    return obj


def add_hero_details(name: str, root):
    ink = make_detail_material("facialInk", (0.025, 0.018, 0.017), 0.72)
    eye_white = make_detail_material("eyeWhite", (0.94, 0.91, 0.82), 0.38)
    scar = make_detail_material("scarWarmRed", (0.34, 0.045, 0.035), 0.82)
    details = []

    if name == "luffy":
        face_y = -0.105
        for side in (-1, 1):
            x = side * 0.048
            details.append(make_face_oval("Luffy_EyeWhite", (x, face_y, 1.735), (0.024, 0.006, 0.031), eye_white))
            details.append(make_face_oval("Luffy_Iris", (x + side * 0.003, face_y - 0.006, 1.734), (0.011, 0.004, 0.018), ink))
            details.append(make_face_line("Luffy_Brow", [(x - 0.027, face_y + 0.002, 1.771), (x, face_y - 0.002, 1.779), (x + 0.026, face_y + 0.002, 1.771)], ink, 0.0035))
        mouth_y = -0.110
        details.append(make_face_line("Luffy_Smile", [(-0.063, mouth_y, 1.692), (-0.045, mouth_y - 0.002, 1.674), (0, mouth_y - 0.003, 1.668), (0.045, mouth_y - 0.002, 1.674), (0.063, mouth_y, 1.692)], ink, 0.0045))
        details.append(make_face_line("Luffy_Scar", [(-0.082, face_y - 0.006, 1.721), (-0.074, face_y - 0.006, 1.708), (-0.064, face_y - 0.006, 1.720)], scar, 0.003))
        ribbon = make_detail_material("strawHatRibbon", (0.72, 0.075, 0.055), 0.78)
        points = [(-0.17, -0.19, 1.892), (-0.12, -0.20, 1.900), (-0.06, -0.205, 1.904), (0, -0.208, 1.905), (0.06, -0.205, 1.904), (0.12, -0.20, 1.900), (0.17, -0.19, 1.892)]
        details.append(make_face_line("Luffy_StrawHatRibbon", points, ribbon, 0.012))
    else:
        face_y = -0.245
        for side in (-1, 1):
            x = side * 0.048
            details.append(make_face_oval("Shanks_EyeWhite", (x, face_y, 1.795), (0.020, 0.005, 0.012), eye_white))
            details.append(make_face_oval("Shanks_Iris", (x, face_y - 0.005, 1.795), (0.008, 0.003, 0.008), ink))
            details.append(make_face_line("Shanks_Brow", [(x - 0.024, face_y - 0.002, 1.815), (x, face_y - 0.004, 1.821), (x + 0.022, face_y - 0.002, 1.815)], ink, 0.003))
        details.append(make_face_line("Shanks_Mouth", [(-0.042, face_y - 0.004, 1.739), (0, face_y - 0.005, 1.735), (0.042, face_y - 0.004, 1.739)], ink, 0.003))
        for offset in (-0.012, 0, 0.012):
            details.append(make_face_line("Shanks_ThreeScars", [(0.055 + offset, face_y - 0.009, 1.817), (0.065 + offset, face_y - 0.010, 1.794), (0.073 + offset, face_y - 0.008, 1.770)], scar, 0.0035))

    for obj in details:
        obj.parent = root
    return details


def add_preview_scene(output: Path):
    scene = bpy.context.scene
    engines = [item.identifier for item in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = next(engine for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES") if engine in engines)
    scene.render.resolution_x = scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "AgX"
    scene.world.use_nodes = True
    bg = next(node for node in scene.world.node_tree.nodes if node.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.018, 0.027, 0.042, 1)
    bg.inputs["Strength"].default_value = 0.65
    scene.render.filepath = str(output)
    target = Vector((0, 0, 1.0))
    bpy.ops.object.camera_add(location=(0, -4.8, 1.02))
    camera = bpy.context.object
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 2.55
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    for light_name, location, power, size, color in (
        ("Key", (-2.5, -3.7, 3.3), 520, 3.0, (1.0, 0.82, 0.68)),
        ("Fill", (2.8, -2.0, 1.9), 250, 3.8, (0.58, 0.75, 1.0)),
        ("Rim", (0.2, 2.0, 2.8), 420, 2.7, (0.35, 0.55, 1.0)),
    ):
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.name = light_name
        light.data.energy = power
        light.data.shape = "DISK"
        light.data.size = size
        light.data.color = color
        light.rotation_euler = (target - light.location).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.render.render(write_still=True)
    for obj in list(scene.objects):
        if obj.type in {"CAMERA", "LIGHT"}:
            bpy.data.objects.remove(obj, do_unlink=True)


def build(name: str, spec: dict):
    clear_scene()
    hero = import_and_normalize(name, spec["source"])
    apply_uvs_and_materials(name, hero)
    root = bpy.data.objects.new("PlayerRoot", None)
    bpy.context.collection.objects.link(root)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.12
    hero.parent = root
    details = add_hero_details(name, root)
    add_root_animations(root, spec["attack"])
    bpy.context.scene.frame_set(1)

    PREVIEWS.mkdir(parents=True, exist_ok=True)
    preview = PREVIEWS / f"{name}_textured.png"
    add_preview_scene(preview)

    EXPORTS.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    for obj in [hero, *details]:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.wm.save_as_mainfile(filepath=str(EXPORTS / f"{name}_textured.blend"))
    OUT_MODELS.mkdir(parents=True, exist_ok=True)
    out = OUT_MODELS / f"{name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
    )
    print(f"EXPORTED {out} ({out.stat().st_size:,} bytes)", flush=True)


def main():
    for name, spec in HEROES.items():
        build(name, spec)


if __name__ == "__main__":
    main()
