#!/usr/bin/env python3
"""Build reference-matched, shallow 3D character meshes from cleaned illustrations.

These front-facing extrusions preserve the supplied artwork and silhouette. They
are useful as art-direction/preview assets, not as full-volume third-person rigs.
"""

from pathlib import Path
import json
import math

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
CONCEPTS = ROOT / "concepts"
EXPORTS = ROOT / "exports"
EXPORTS.mkdir(exist_ok=True)


def new_material(name, color, image=None, front=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = color
    nodes = mat.node_tree.nodes
    bsdf = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = 0.88
    if image:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(image), check_existing=True)
        tex.interpolation = "Linear"
        bsdf.inputs["Base Color"].default_value = (0, 0, 0, 1)
        emission_socket = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
        if emission_socket:
            mat.node_tree.links.new(tex.outputs["Color"], emission_socket)
        strength_socket = bsdf.inputs.get("Emission Strength")
        if strength_socket:
            strength_socket.default_value = 1.0
        mat.node_tree.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "DITHERED"
    return mat


def make_armature(name, height):
    data = bpy.data.armatures.new(f"{name}_ReferenceArmature")
    arm = bpy.data.objects.new(f"{name}_ReferenceRig", data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bone = data.edit_bones.new("root")
    bone.head = (0, 0, 0)
    bone.tail = (0, 0, height * 0.55)
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.select_set(False)

    arm.animation_data_create()
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 49
    for clip_name, amplitudes in (
        ("Idle", (0.006, 0.004)),
        ("Walk", (0.022, 0.035)),
    ):
        bob, yaw = amplitudes
        action = bpy.data.actions.new(f"{name}_{clip_name}")
        arm.animation_data.action = action
        root = arm.pose.bones["root"]
        root.rotation_mode = "XYZ"
        for frame, phase in ((1, 0.0), (13, 1.0), (25, 0.0), (37, -1.0), (49, 0.0)):
            scene.frame_set(frame)
            root.location = (0, 0, bob * (1.0 + math.cos(phase * math.pi)) * 0.5)
            root.rotation_euler = (0, yaw * math.sin(phase * math.pi / 2), 0)
            root.keyframe_insert(data_path="location", frame=frame, group="root")
            root.keyframe_insert(data_path="rotation_euler", frame=frame, group="root")
        track = arm.animation_data.nla_tracks.new()
        track.name = clip_name
        track.strips.new(clip_name, 1, action)
    arm.animation_data.action = None
    scene.frame_set(1)
    return arm


def build_character(name, height, front_color):
    image_path = CONCEPTS / f"{name.lower()}_portrait_reference.png"
    contour_path = CONCEPTS / f"{name.lower()}_contours.json"
    info = json.loads(contour_path.read_text())
    width, image_height = info["size"]
    contours = info["contours"]
    flat_points = [point for contour in contours for point in contour]
    min_x = min(point[0] for point in flat_points)
    max_x = max(point[0] for point in flat_points)
    min_y = min(point[1] for point in flat_points)
    max_y = max(point[1] for point in flat_points)
    scale = height / (max_y - min_y)
    center_x = (min_x + max_x) * 0.5
    depth = 0.16

    vertices = []
    faces = []
    material_ids = []
    # Keep separate contour islands (for example the deliberately separated
    # lower hand or leg) as closed pieces in one mesh object.
    front_vertex_sources = []
    for contour in contours:
        points = [(int(px), int(py)) for px, py in contour]
        start = len(vertices) // 2
        for px, py in points:
            x = (px - center_x) * scale
            z = (max_y - py) * scale
            vertices.append((x, -depth * 0.5, z))
            vertices.append((x, depth * 0.5, z))
            front_vertex_sources.append((px, py))
        front = tuple(start * 2 + i * 2 for i in range(len(points)))
        back = tuple(start * 2 + i * 2 + 1 for i in range(len(points)))
        faces.append(front)
        material_ids.append(0)
        faces.append(tuple(reversed(back)))
        material_ids.append(1)
        for i in range(len(points)):
            j = (i + 1) % len(points)
            faces.append((front[i], front[j], back[j], back[i]))
            material_ids.append(1)

    mesh = bpy.data.meshes.new(f"{name}_ReferenceExtrusionMesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(f"{name}_ReferenceExtrusion", mesh)
    bpy.context.scene.collection.objects.link(obj)
    front_mat = new_material(
        f"{name}_IllustrationFront", (1, 1, 1, 1), image=image_path, front=True
    )
    back_mat = new_material(f"{name}_SideAndBack", front_color)
    mesh.materials.append(front_mat)
    mesh.materials.append(back_mat)
    for polygon, material_index in zip(mesh.polygons, material_ids):
        polygon.material_index = material_index
        polygon.use_smooth = False

    uv_layer = mesh.uv_layers.new(name="ReferenceUV")
    vertex_to_source = {}
    for contour in contours:
        for px, py in contour:
            vertex_to_source[(int(px), int(py))] = (px / width, 1.0 - py / image_height)
    for polygon in mesh.polygons:
        for loop_index in polygon.loop_indices:
            vertex_index = mesh.loops[loop_index].vertex_index
            source_index = vertex_index // 2
            if polygon.material_index == 0 and source_index < len(front_vertex_sources):
                px, py = front_vertex_sources[source_index]
                uv_layer.data[loop_index].uv = (px / width, 1.0 - py / image_height)
            else:
                uv_layer.data[loop_index].uv = (0.0, 0.0)

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    # Reset bottom-center origin after making the closed front/back surfaces.
    obj.location.z = 0
    group = obj.vertex_groups.new(name="root")
    group.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
    arm = make_armature(name, height)
    modifier = obj.modifiers.new("ReferenceRootSkin", "ARMATURE")
    modifier.object = arm
    obj.parent = arm

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = obj
    glb = EXPORTS / f"{name.lower()}_reference.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_skins=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )
    fbx = EXPORTS / f"{name.lower()}_reference.fbx"
    bpy.ops.export_scene.fbx(
        filepath=str(fbx),
        use_selection=True,
        object_types={"ARMATURE", "MESH"},
        axis_forward="-Z",
        axis_up="Y",
        add_leaf_bones=False,
        bake_anim=True,
        bake_anim_use_nla_strips=True,
        bake_anim_use_all_actions=False,
        bake_anim_simplify_factor=0.0,
        path_mode="COPY",
        embed_textures=True,
    )
    print(
        f"BUILT {name}: {len(contours)} contour islands, "
        f"{sum(len(contour) for contour in contours)} contour vertices, "
        f"height={height:.3f}m, glb={glb.stat().st_size}, fbx={fbx.stat().st_size}"
    )
    return obj, arm


def main():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    luffy, luffy_arm = build_character("Luffy", 1.80, (0.46, 0.18, 0.10, 1))
    luffy_arm.location.x = -1.1
    shanks, shanks_arm = build_character("Shanks", 1.95, (0.025, 0.035, 0.065, 1))
    shanks_arm.location.x = 1.1

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("ReferenceStudioWorld")
    world.use_nodes = True
    background_node = next(node for node in world.node_tree.nodes if node.type == "BACKGROUND")
    background_node.inputs["Color"].default_value = (0.12, 0.15, 0.20, 1)
    background_node.inputs["Strength"].default_value = 0.65
    scene.world = world

    light_data = bpy.data.lights.new("ReferenceStudioKey", "AREA")
    light_data.energy = 1500
    light_data.shape = "DISK"
    light_data.size = 5
    light = bpy.data.objects.new("ReferenceStudioKey", light_data)
    scene.collection.objects.link(light)
    light.location = (0, -3.5, 3.5)
    light.rotation_euler = (Vector((0, 0, 1.0)) - light.location).to_track_quat("-Z", "Y").to_euler()

    camera_data = bpy.data.cameras.new("ReferenceCamera")
    camera = bpy.data.objects.new("ReferenceCamera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = (0, -6, 2.2)
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 4.55
    camera.rotation_euler = (Vector((0, 0, 1.0)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    scene.frame_set(1)
    blend_path = EXPORTS / "character_reference_workbench.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), compress=True)
    scene.render.filepath = str(EXPORTS / "character_reference_preview.png")
    bpy.ops.render.render(write_still=True)
    print(f"SAVED {blend_path}")


if __name__ == "__main__":
    main()
