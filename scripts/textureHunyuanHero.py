"""Texture the user-provided Hunyuan Luffy mesh using the supplied illustration.

Run from the project root with Blender 5.3+:
  blender --background --factory-startup --python scripts/textureHunyuanHero.py
"""

from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "raw" / "luffy_hy3d_source.glb"
TEXTURES = ROOT / "exports" / "textures"
ALBEDO = TEXTURES / "luffy_reference_albedo.png"
ROUGHNESS = TEXTURES / "luffy_reference_roughness.png"
MASK = TEXTURES / "luffy_reference_projection_mask.png"
OUT = ROOT / "exports"


def make_pbr(name, color, roughness):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, 1.0)
    material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Roughness"].default_value = roughness
    return material


def make_projection_material():
    material = bpy.data.materials.new("Luffy_Reference_Projection_PBR")
    material.diffuse_color = (0.82, 0.58, 0.36, 1.0)
    material.use_nodes = True
    material.use_backface_culling = False
    if hasattr(material, "surface_render_method"):
        material.surface_render_method = "DITHERED"
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Roughness"].default_value = 0.82
    image = bpy.data.images.load(str(ALBEDO), check_existing=True)
    image.pack()
    albedo = nodes.new("ShaderNodeTexImage")
    albedo.name = "Reference Albedo"
    albedo.label = "User supplied character reference"
    albedo.image = image
    albedo.interpolation = "Linear"
    albedo.location = (-560, 100)
    links.new(albedo.outputs["Color"], shader.inputs["Base Color"])
    links.new(albedo.outputs["Alpha"], shader.inputs["Alpha"])

    rough_image = bpy.data.images.load(str(ROUGHNESS), check_existing=True)
    rough_image.pack()
    rough = nodes.new("ShaderNodeTexImage")
    rough.name = "Reference Roughness"
    rough.image = rough_image
    rough.image.colorspace_settings.name = "Non-Color"
    rough.location = (-560, -160)
    links.new(rough.outputs["Color"], shader.inputs["Roughness"])
    return material


def make_scene_materials():
    return [
        make_pbr("skin", (0.72, 0.40, 0.28), 0.62),
        make_pbr("hair", (0.025, 0.022, 0.028), 0.78),
        make_pbr("canvas", (0.78, 0.61, 0.28), 0.83),
        make_pbr("fabric", (0.52, 0.075, 0.064), 0.88),
        make_pbr("accent", (0.78, 0.53, 0.11), 0.84),
        make_pbr("pants", (0.075, 0.19, 0.43), 0.91),
        make_pbr("leather", (0.19, 0.105, 0.062), 0.72),
    ]


def zone_material(x, z):
    # The back and grazing-angle surfaces use coherent PBR color blocks. Fine
    # illustrated detail is projected only onto polygons that face the art.
    if z > 1.82 and x > 0.10:
        return 0  # raised hand on the image-right side
    if 1.56 < z < 1.82 and x > 0.23:
        return 3  # raised red sleeve
    if z > 1.78:
        return 2
    if z > 1.56:
        return 1
    if z > 1.42:
        return 0
    if z > 1.00:
        return 3
    if z > 0.50 and x > 0.29:
        return 4  # loose yellow sash tail
    if z > 0.88:
        return 4
    if z > 0.48:
        return 5
    if z > 0.12:
        return 0
    return 6


def import_hero():
    if not SOURCE.exists():
        raise FileNotFoundError(f"Copy the supplied model to {SOURCE}")
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    candidates = [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and len(obj.data.polygons) > 1000]
    if not candidates:
        raise RuntimeError("The supplied GLB has no high-resolution character mesh")
    hero = max(candidates, key=lambda obj: len(obj.data.polygons))
    for obj in list(bpy.context.scene.objects):
        if obj != hero:
            bpy.data.objects.remove(obj, do_unlink=True)

    # Normalize the downloaded mesh to a two-meter playable character while
    # preserving its reconstructed pose and moving the sole plane to z = 0.
    coords = [hero.matrix_world @ vertex.co for vertex in hero.data.vertices]
    low = Vector(tuple(min(point[axis] for point in coords) for axis in range(3)))
    high = Vector(tuple(max(point[axis] for point in coords) for axis in range(3)))
    height = high.z - low.z
    if height < 0.1:
        raise RuntimeError(f"Unexpected character bounds: {tuple(low)} to {tuple(high)}")
    scale = 2.0 / height
    for vertex in hero.data.vertices:
        vertex.co.x = (vertex.co.x + hero.location.x - (low.x + high.x) * 0.5) * scale
        vertex.co.y = (vertex.co.y + hero.location.y - (low.y + high.y) * 0.5) * scale
        vertex.co.z = (vertex.co.z + hero.location.z - low.z) * scale
    hero.location = (0.0, 0.0, 0.0)
    hero.rotation_euler = (0.0, 0.0, 0.0)
    hero.scale = (1.0, 1.0, 1.0)
    hero.data.name = "Luffy_Hunyuan_SculptMesh"
    hero.name = "Luffy_HighFidelityMesh"
    return hero


def apply_textures(hero):
    material_list = make_scene_materials()
    hero.data.materials.clear()
    for material in material_list:
        hero.data.materials.append(material)

    mesh = hero.data
    xs = [vertex.co.x for vertex in mesh.vertices]
    zs = [vertex.co.z for vertex in mesh.vertices]
    min_x, max_x = min(xs), max(xs)
    min_z, max_z = min(zs), max(zs)
    for poly in mesh.polygons:
        poly.use_smooth = True
        world_center = hero.matrix_world @ poly.center
        poly.material_index = zone_material(world_center.x, world_center.z)

    # Keep the texture in GLB and reduce residual faceting without changing the
    # generated sculpt's silhouette or adding a heavy subdivision pass.
    hero.data.update()
    hero.modifiers.new("SilhouetteNormals", "WEIGHTED_NORMAL")
    hero.modifiers[-1].keep_sharp = True


def add_reference_projection(hero):
    """Add the supplied painted finish as a front-facing decal on the 3D mesh."""
    image = bpy.data.images.load(str(ALBEDO), check_existing=True)
    image.pack()
    mask = bpy.data.images.load(str(MASK), check_existing=True)
    mask.colorspace_settings.name = "Non-Color"
    mask.pack()
    roughness = bpy.data.images.load(str(ROUGHNESS), check_existing=True)
    roughness.colorspace_settings.name = "Non-Color"
    roughness.pack()

    material = bpy.data.materials.new("luffy_reference_projection")
    material.use_nodes = True
    material.use_backface_culling = True
    if hasattr(material, "surface_render_method"):
        material.surface_render_method = "DITHERED"
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Roughness"].default_value = 0.82
    base = nodes.new("ShaderNodeTexImage")
    base.name = "Reference Albedo"
    base.image = image
    base.location = (-560, 120)
    links.new(base.outputs["Color"], shader.inputs["Base Color"])
    alpha = nodes.new("ShaderNodeTexImage")
    alpha.name = "Reference Silhouette"
    alpha.image = mask
    alpha.location = (-560, -80)
    links.new(alpha.outputs["Color"], shader.inputs["Alpha"])
    rough = nodes.new("ShaderNodeTexImage")
    rough.name = "Reference Roughness"
    rough.image = roughness
    rough.location = (-560, -280)
    links.new(rough.outputs["Color"], shader.inputs["Roughness"])

    # Align the alpha silhouette's bounds to the reconstructed mesh bounds.
    import numpy as np
    width, height = mask.size
    mask_pixels = np.asarray(mask.pixels[:], dtype=np.float32).reshape((height, width, 4))[:, :, 0]
    solid_y, solid_x = np.where(mask_pixels > 0.48)
    if len(solid_x) == 0:
        raise RuntimeError("Reference projection mask is empty")
    u0, u1 = solid_x.min() / (width - 1), solid_x.max() / (width - 1)
    v0, v1 = solid_y.min() / (height - 1), solid_y.max() / (height - 1)
    model_width = max(vertex.co.x for vertex in hero.data.vertices) - min(vertex.co.x for vertex in hero.data.vertices)
    model_height = max(vertex.co.z for vertex in hero.data.vertices) - min(vertex.co.z for vertex in hero.data.vertices)
    front_y = min(vertex.co.y for vertex in hero.data.vertices) - 0.004
    plane_width = model_width / max(1e-6, u1 - u0)
    plane_height = model_height / max(1e-6, v1 - v0)
    left = min(vertex.co.x for vertex in hero.data.vertices) - plane_width * u0
    bottom = min(vertex.co.z for vertex in hero.data.vertices) - plane_height * v0
    projection = bpy.data.meshes.new("ReferenceProjectionMesh")
    projection.from_pydata(
        [(left, front_y, bottom), (left + plane_width, front_y, bottom),
         (left + plane_width, front_y, bottom + plane_height), (left, front_y, bottom + plane_height)],
        [], [(0, 1, 2, 3)],
    )
    projection.materials.append(material)
    projection.uv_layers.new(name="UVMap")
    for loop, uv in zip(projection.uv_layers.active.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = uv
    decal = bpy.data.objects.new("Reference_Projection", projection)
    bpy.context.collection.objects.link(decal)
    decal.parent = hero
    decal.matrix_parent_inverse = hero.matrix_world.inverted()
    return decal


def add_root_animations(root):
    clips = {
        "Idle": ([1, 13, 25, 37, 49], [0.0, 0.012, 0.0, 0.012, 0.0], [0.0] * 5),
        "Walk": ([1, 7, 13, 19, 25], [0.0, 0.038, 0.0, 0.038, 0.0], [0.0, 0.025, 0.0, -0.025, 0.0]),
        "Run": ([1, 5, 9, 13, 17], [0.0, 0.065, 0.0, 0.065, 0.0], [0.0, 0.045, 0.0, -0.045, 0.0]),
        "Glide": ([1, 7, 13, 19, 25], [0.0, 0.018, 0.0, 0.018, 0.0], [0.12] * 5),
        "Shoot": ([1, 2, 4, 6, 7], [0.0, 0.0, 0.0, 0.0, 0.0], [0.0, -0.035, 0.025, 0.0, 0.0]),
        "LuffyPunch": ([1, 4, 7, 10, 13], [0.0, 0.02, 0.0, 0.0, 0.0], [0.0, -0.035, -0.08, 0.035, 0.0]),
    }
    animation_data = root.animation_data_create()
    for name, (frames, height, pitch) in clips.items():
        action = bpy.data.actions.new(f"PlayerRoot_{name}")
        animation_data.action = action
        for frame, bob, lean in zip(frames, height, pitch):
            root.location = (0.0, 0.0, bob)
            root.rotation_euler = (lean, 0.0, 0.0)
            root.keyframe_insert(data_path="location", frame=frame, group="Root Motion")
            root.keyframe_insert(data_path="rotation_euler", frame=frame, group="Root Motion")
        animation_data.action = None
        track = animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, action)
        strip.action_frame_start = frames[0]
        strip.action_frame_end = frames[-1]
        strip.frame_start = 1
        strip.frame_end = frames[-1]
        strip.blend_type = "REPLACE"
    root.location = (0.0, 0.0, 0.0)
    root.rotation_euler = (0.0, 0.0, 0.0)


def render_preview(hero):
    scene = bpy.context.scene
    available_engines = [item.identifier for item in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = next(name for name in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES") if name in available_engines)
    scene.render.resolution_x = scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.world.color = (0.018, 0.026, 0.045)
    target = Vector((0, 0, 1.0))
    bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 0, -0.025))
    floor = bpy.context.object
    floor.name = "PreviewFloor"
    floor_material = bpy.data.materials.new("PreviewFloorMaterial")
    floor_material.diffuse_color = (0.025, 0.038, 0.060, 1.0)
    floor.data.materials.append(floor_material)
    bpy.ops.object.camera_add(location=(0.0, -4.5, 1.0))
    camera = bpy.context.object
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 2.65
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    for name, location, power, size, color in (
        ("Key", (-2.7, -3.8, 3.6), 330, 3.2, (1.0, 0.78, 0.60)),
        ("Fill", (3.0, -2.0, 2.0), 150, 3.6, (0.55, 0.72, 1.0)),
        ("Rim", (-1.3, 2.6, 2.8), 260, 2.6, (0.34, 0.58, 1.0)),
    ):
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.name = name
        light.data.energy = power
        light.data.shape = "DISK"
        light.data.size = size
        light.data.color = color
        light.rotation_euler = (target - light.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(OUT / "luffy_hy3d_textured_preview.png")
    bpy.ops.render.render(write_still=True)
    for obj in list(scene.objects):
        if obj.name in {"PreviewFloor", "PreviewCamera", "Key", "Fill", "Rim"}:
            bpy.data.objects.remove(obj, do_unlink=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    hero = import_hero()
    apply_textures(hero)
    projection = add_reference_projection(hero)
    root = bpy.data.objects.new("PlayerRoot", None)
    bpy.context.collection.objects.link(root)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.15
    hero.parent = root
    hero.matrix_parent_inverse = root.matrix_world.inverted()
    projection.parent = root
    projection.matrix_parent_inverse = root.matrix_world.inverted()
    add_root_animations(root)
    render_preview(hero)
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    hero.select_set(True)
    projection.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "luffy_hy3d_textured.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "luffy_hy3d_textured.glb"),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
    )
    print(f"TEXTURED {OUT / 'luffy_hy3d_textured.glb'}", flush=True)


if __name__ == "__main__":
    main()
