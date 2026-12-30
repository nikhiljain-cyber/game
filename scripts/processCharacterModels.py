#!/usr/bin/env python3
"""Turn Hunyuan white meshes into textured, rigged, game-scale GLB characters.

Run inside Blender with:
  blender --background --factory-startup --python scripts/processCharacterModels.py
"""

from pathlib import Path
import math
import os
import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "raw"
CONCEPTS = ROOT / "concepts"
EXPORTS = ROOT / "exports"
EXPORTS.mkdir(exist_ok=True)


def make_material(name, color, image_path=None):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.72
    if image_path:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(image_path), check_existing=True)
        tex.interpolation = "Linear"
        mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        mat.node_tree.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    else:
        bsdf.inputs["Base Color"].default_value = color
    return mat


def add_bone(arm_data, name, head, tail, parent=None):
    bone = arm_data.edit_bones.new(name)
    bone.head = head
    bone.tail = tail
    if parent:
        bone.parent = arm_data.edit_bones[parent]
    return bone


def create_luffy_rig(name, scene):
    data = bpy.data.armatures.new(f"{name}_ArmatureData")
    arm = bpy.data.objects.new(f"{name}_Rig", data)
    scene.collection.objects.link(arm)
    arm.show_in_front = True
    data.display_type = "STICK"
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    add_bone(data, "root", (0, 0, 0), (0, 0, .72))
    add_bone(data, "spine", (0, 0, .72), (0, 0, 1.05), "root")
    add_bone(data, "chest", (0, 0, 1.05), (0, 0, 1.34), "spine")
    add_bone(data, "neck", (0, 0, 1.34), (0, 0, 1.48), "chest")
    add_bone(data, "head", (0, 0, 1.48), (0, 0, 1.75), "neck")
    for side, sign in (("L", -1), ("R", 1)):
        knee = (sign * .15, -.01, .4)
        ankle = (sign * .14, -.02, .11)
        toe = (sign * .14, -.18, .07)
        add_bone(data, f"thigh.{side}", (0, 0, .72), knee, "root")
        add_bone(data, f"shin.{side}", knee, ankle, f"thigh.{side}")
        add_bone(data, f"foot.{side}", ankle, toe, f"shin.{side}")
    add_bone(data, "upper_arm.L", (-.22, 0, 1.28), (-.38, -.02, 1.05), "chest")
    add_bone(data, "forearm.L", (-.38, -.02, 1.05), (-.42, -.05, .86), "upper_arm.L")
    add_bone(data, "hand.L", (-.42, -.05, .86), (-.43, -.05, .76), "forearm.L")
    add_bone(data, "upper_arm.R", (.22, 0, 1.29), (.36, -.02, 1.52), "chest")
    add_bone(data, "forearm.R", (.36, -.02, 1.52), (.18, -.05, 1.65), "upper_arm.R")
    add_bone(data, "hand.R", (.18, -.05, 1.65), (.07, -.05, 1.72), "forearm.R")
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def create_shanks_rig(name, scene):
    data = bpy.data.armatures.new(f"{name}_ArmatureData")
    arm = bpy.data.objects.new(f"{name}_Rig", data)
    scene.collection.objects.link(arm)
    arm.show_in_front = True
    data.display_type = "STICK"
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    add_bone(data, "root", (0, 0, 0), (0, 0, .76))
    add_bone(data, "spine", (0, 0, .76), (0, 0, 1.08), "root")
    add_bone(data, "chest", (0, 0, 1.08), (0, 0, 1.37), "spine")
    add_bone(data, "neck", (0, 0, 1.37), (0, 0, 1.53), "chest")
    add_bone(data, "head", (0, 0, 1.53), (0, 0, 1.82), "neck")
    for side, sign in (("L", -1), ("R", 1)):
        knee = (sign * .14, -.01, .42)
        ankle = (sign * .13, -.03, .11)
        toe = (sign * .13, -.2, .07)
        add_bone(data, f"thigh.{side}", (0, 0, .76), knee, "root")
        add_bone(data, f"shin.{side}", knee, ankle, f"thigh.{side}")
        add_bone(data, f"foot.{side}", ankle, toe, f"shin.{side}")
    add_bone(data, "upper_arm.L", (-.22, 0, 1.33), (-.40, -.04, 1.12), "chest")
    add_bone(data, "forearm.L", (-.40, -.04, 1.12), (-.48, -.08, .98), "upper_arm.L")
    add_bone(data, "hand.L", (-.48, -.08, .98), (-.53, -.08, .94), "forearm.L")
    add_bone(data, "upper_arm.R", (.22, 0, 1.32), (.35, -.02, 1.17), "chest")
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def prune_skin_weights(mesh_obj, max_influences=4):
    groups = mesh_obj.vertex_groups
    keep = {group.index: set() for group in groups}
    rows = []
    for vertex in mesh_obj.data.vertices:
        weights = sorted(
            ((entry.weight, entry.group) for entry in vertex.groups if entry.weight > 1e-6),
            reverse=True,
        )[:max_influences]
        total = sum(weight for weight, _ in weights) or 1.0
        rows.append([(group_index, weight / total) for weight, group_index in weights])
        for _, group_index in weights:
            keep[group_index].add(vertex.index)
    for group in groups:
        remove = [
            vertex.index
            for vertex in mesh_obj.data.vertices
            if any(entry.group == group.index for entry in vertex.groups)
            and vertex.index not in keep[group.index]
        ]
        if remove:
            group.remove(remove)
    for vertex_index, weights in enumerate(rows):
        for group_index, weight in weights:
            groups[group_index].add([vertex_index], weight, "REPLACE")


def clean_mesh(mesh_obj):
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    bm.faces.ensure_lookup_table()
    seen = set()
    duplicates = []
    for face in bm.faces:
        signature = tuple(sorted(vertex.index for vertex in face.verts))
        if signature in seen:
            duplicates.append(face)
        else:
            seen.add(signature)
    if duplicates:
        bmesh.ops.delete(bm, geom=duplicates, context="FACES")

    # Single-image reconstruction can create isolated specks from background
    # details such as rigging, lightning, or distant ship trim. Preserve real
    # limbs (which remain large, connected islands) and remove only tiny scraps.
    bm.verts.ensure_lookup_table()
    unseen = set(bm.verts)
    components = []
    while unseen:
        seed = unseen.pop()
        stack = [seed]
        component = [seed]
        while stack:
            vert = stack.pop()
            for edge in vert.link_edges:
                other = edge.other_vert(vert)
                if other in unseen:
                    unseen.remove(other)
                    component.append(other)
                    stack.append(other)
        components.append(component)
    minimum_component = max(100, int(len(bm.verts) * 0.0015))
    tiny_components = [
        component for component in components if len(component) < minimum_component
    ]
    small_islands = [vert for component in tiny_components for vert in component]
    if small_islands:
        bmesh.ops.delete(bm, geom=small_islands, context="VERTS")

    boundary_edges = [edge for edge in bm.edges if edge.is_boundary]
    if boundary_edges:
        bmesh.ops.holes_fill(bm, edges=boundary_edges, sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh_obj.data)
    bm.free()
    mesh_obj.data.update()
    mesh_obj.data.validate(verbose=True, clean_customdata=False)
    return len(duplicates), len(tiny_components)


def make_animation(arm, scene, name, walk_strength=0.38, idle_strength=0.02):
    arm.animation_data_clear()
    arm.animation_data_create()
    scene.frame_start = 1
    scene.frame_end = 49
    idle = bpy.data.actions.new(f"{name}_Idle")
    arm.animation_data.action = idle
    for frame in (1, 25, 49):
        phase = math.sin(2 * math.pi * (frame - 1) / 48)
        scene.frame_set(frame)
        for bone in arm.pose.bones:
            bone.rotation_mode = "XYZ"
            bone.location = (0, 0, 0)
            bone.rotation_euler = (0, 0, 0)
        arm.pose.bones["root"].location = (
            0, 0, .012 * (1 - math.cos(2 * math.pi * (frame - 1) / 48)) / 2
        )
        arm.pose.bones["spine"].rotation_euler.z = idle_strength * .6 * phase
        arm.pose.bones["chest"].rotation_euler = (.008 * phase, 0, idle_strength * phase)
        arm.pose.bones["head"].rotation_euler.z = -.02 * phase
        for bone_name in ("root", "spine", "chest", "head"):
            bone = arm.pose.bones[bone_name]
            bone.keyframe_insert(data_path="location", frame=frame, group=bone_name)
            bone.keyframe_insert(data_path="rotation_euler", frame=frame, group=bone_name)

    walk = bpy.data.actions.new(f"{name}_Walk")
    arm.animation_data.action = walk
    for index, frame in enumerate((1, 13, 25, 37, 49)):
        phase = math.sin(2 * math.pi * index / 4)
        scene.frame_set(frame)
        for bone in arm.pose.bones:
            bone.location = (0, 0, 0)
            bone.rotation_euler = (0, 0, 0)
        arm.pose.bones["root"].location = (
            0, 0, .035 * (1 - math.cos(2 * math.pi * index / 4)) / 2
        )
        arm.pose.bones["thigh.L"].rotation_euler.x = walk_strength * phase
        arm.pose.bones["thigh.R"].rotation_euler.x = -walk_strength * phase
        arm.pose.bones["shin.L"].rotation_euler.x = max(0, -phase) * .42
        arm.pose.bones["shin.R"].rotation_euler.x = max(0, phase) * .42
        if "upper_arm.L" in arm.pose.bones:
            arm.pose.bones["upper_arm.L"].rotation_euler.x = -.2 * phase
        if "upper_arm.R" in arm.pose.bones:
            arm.pose.bones["upper_arm.R"].rotation_euler.x = .2 * phase
        arm.pose.bones["chest"].rotation_euler.z = -.025 * phase
        for bone_name in (
            "root", "thigh.L", "thigh.R", "shin.L", "shin.R",
            "upper_arm.L", "upper_arm.R", "chest",
        ):
            if bone_name not in arm.pose.bones:
                continue
            bone = arm.pose.bones[bone_name]
            bone.keyframe_insert(data_path="location", frame=frame, group=bone_name)
            bone.keyframe_insert(data_path="rotation_euler", frame=frame, group=bone_name)

    arm.animation_data.action = None
    for track_name, action in (("Idle", idle), ("Walk", walk)):
        track = arm.animation_data.nla_tracks.new()
        track.name = track_name
        strip = track.strips.new(track_name, 1, action)
        strip.blend_type = "REPLACE"


def process_character(name, height, portrait, palette, is_luffy=False):
    scene = bpy.context.scene
    raw_path = RAW / f"{name.lower()}_01.glb"
    if not raw_path.is_file():
        raise FileNotFoundError(raw_path)
    before_import = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(raw_path))
    imported = [obj for obj in bpy.context.scene.objects if obj not in before_import]
    mesh_obj = next(obj for obj in imported if obj.type == "MESH")
    for imported_obj in imported:
        if imported_obj.type == "EMPTY" and not imported_obj.children:
            bpy.data.objects.remove(imported_obj, do_unlink=True)
    mesh_obj.name = f"{name}_Character"
    matrix_world = mesh_obj.matrix_world.copy()
    mesh_obj.parent = None
    for vertex in mesh_obj.data.vertices:
        vertex.co = matrix_world @ vertex.co
    mesh_obj.location = (0, 0, 0)
    mesh_obj.rotation_euler = (0, 0, 0)
    mesh_obj.scale = (1, 1, 1)

    xs = [v.co.x for v in mesh_obj.data.vertices]
    ys = [v.co.y for v in mesh_obj.data.vertices]
    zs = [v.co.z for v in mesh_obj.data.vertices]
    xmin, xmax = min(xs), max(xs)
    ymin, ymax = min(ys), max(ys)
    zmin, zmax = min(zs), max(zs)
    scale = height / (zmax - zmin)
    for vertex in mesh_obj.data.vertices:
        vertex.co.x = (vertex.co.x - (xmin + xmax) / 2) * scale
        vertex.co.y = (vertex.co.y - (ymin + ymax) / 2) * scale
        vertex.co.z = (vertex.co.z - zmin) * scale
    mesh_obj.data.update()

    front = make_material(f"{name}_Front_Illustration", (.8, .8, .8, 1), portrait)
    materials = [front]
    for suffix, color in palette:
        materials.append(make_material(f"{name}_{suffix}", color))
    mesh_obj.data.materials.clear()
    for material in materials:
        mesh_obj.data.materials.append(material)

    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh_obj.data)
    bm.free()
    mesh_obj.data.update()

    xlo = min(v.co.x for v in mesh_obj.data.vertices)
    xhi = max(v.co.x for v in mesh_obj.data.vertices)
    uv_layer = mesh_obj.data.uv_layers.new(name="CharacterUV")
    for polygon in mesh_obj.data.polygons:
        if polygon.normal.y < -0.24:
            polygon.material_index = 0
        else:
            z_ratio = polygon.center.z / height
            if is_luffy:
                polygon.material_index = (
                    3 if z_ratio > .92 else
                    2 if z_ratio > .78 else
                    1 if z_ratio > .48 else
                    4 if z_ratio > .24 else
                    5 if z_ratio > .16 else
                    6 if z_ratio > .07 else 7
                )
            else:
                polygon.material_index = (
                    2 if z_ratio > .83 else
                    1 if z_ratio > .38 else
                    4 if z_ratio > .18 else
                    5 if z_ratio > .07 else 6
                )
        for loop_index in polygon.loop_indices:
            vertex = mesh_obj.data.vertices[mesh_obj.data.loops[loop_index].vertex_index]
            uv_layer.data[loop_index].uv = (
                (vertex.co.x - xlo) / (xhi - xlo),
                vertex.co.z / height,
            )
    for polygon in mesh_obj.data.polygons:
        polygon.use_smooth = True

    decimate = mesh_obj.modifiers.new("HeroMesh_15k", "DECIMATE")
    decimate.ratio = min(1.0, 15000 / max(1, len(mesh_obj.data.polygons)))
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    duplicate_faces, small_islands_removed = clean_mesh(mesh_obj)

    arm = create_luffy_rig(name, scene) if is_luffy else create_shanks_rig(name, scene)
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    prune_skin_weights(mesh_obj)
    make_animation(arm, scene, name, walk_strength=.38 if is_luffy else .32)

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    out_path = EXPORTS / f"{name.lower()}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_apply=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_skins=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )
    fbx_path = EXPORTS / f"{name.lower()}.fbx"
    bpy.ops.export_scene.fbx(
        filepath=str(fbx_path),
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
        f"READY {name}: {out_path} | vertices={len(mesh_obj.data.vertices)} "
        f"faces={len(mesh_obj.data.polygons)} "
        f"triangles={sum(len(p.vertices)-2 for p in mesh_obj.data.polygons)} "
        f"height={mesh_obj.dimensions.z:.3f}m "
        f"groups={len(mesh_obj.vertex_groups)} "
        f"max_influences={max(len(v.groups) for v in mesh_obj.data.vertices)} "
        f"duplicate_faces_removed={duplicate_faces} "
        f"tiny_islands_removed={small_islands_removed} "
        f"glb_bytes={out_path.stat().st_size} "
        f"fbx_bytes={fbx_path.stat().st_size}"
    )
    return mesh_obj, arm


def main():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    luffy_palette = [
        ("Cloth_Red", (.48, .035, .025, 1)),
        ("Hair", (.018, .012, .01, 1)),
        ("Hat", (.72, .42, .11, 1)),
        ("Shorts", (.035, .11, .36, 1)),
        ("Sash", (.84, .52, .06, 1)),
        ("Skin", (.62, .34, .22, 1)),
        ("Sandals", (.18, .075, .035, 1)),
    ]
    shanks_palette = [
        ("Cloak", (.018, .028, .055, 1)),
        ("Hair", (.39, .025, .035, 1)),
        ("Shirt", (.82, .81, .75, 1)),
        ("Trousers", (.19, .105, .075, 1)),
        ("Skin", (.58, .3, .2, 1)),
        ("Sandals", (.11, .06, .035, 1)),
    ]
    luffy, luffy_arm = process_character(
        "Luffy", 1.8, CONCEPTS / "luffy_portrait_manual.png", luffy_palette, True
    )
    luffy_arm.location.x = -1.35
    shanks, shanks_arm = process_character(
        "Shanks", 1.95, CONCEPTS / "shanks_portrait.png", shanks_palette, False
    )
    shanks_arm.location.x = 1.35

    world = bpy.data.worlds.new("CharacterStudioWorld")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (.18, .21, .27, 1)
    bg.inputs["Strength"].default_value = .7
    scene.world = world
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    light_data = bpy.data.lights.new("StudioKey", "AREA")
    light_data.energy = 1800
    light_data.shape = "DISK"
    light_data.size = 6
    light = bpy.data.objects.new("StudioKey", light_data)
    scene.collection.objects.link(light)
    light.location = (0, -4, 4)
    light.rotation_euler = (math.radians(25), 0, 0)
    camera_data = bpy.data.cameras.new("CharacterPreviewCamera")
    camera = bpy.data.objects.new("CharacterPreviewCamera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = (0, -8, 2.8)
    target = Vector((0, 0, .95))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 50
    scene.camera = camera
    scene.frame_set(1)
    blend_path = EXPORTS / "character_workbench.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), compress=True)
    print(f"SAVED {blend_path} | bytes={blend_path.stat().st_size}")


if __name__ == "__main__":
    main()
