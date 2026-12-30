"""Convert one downloaded FBX/GLB environment asset to a normalized local GLB.

Run with Blender's Python, for example:
  Blender --background --python tools/convert_local_environment_assets.py -- \
    --input "/path/to/Mountain01.fbx" \
    --output public/models/environment/local-assets/mountain/Mountain01.glb \
    --asset-id Mountain01 --kind mountain

The output is intentionally under a gitignored local asset directory. The script
keeps one LOD per input, bakes transforms, recenters the pivot to the bottom, and
sets safe stylized PBR base colors where the source has no usable texture links.
"""

import argparse
import os
import sys

import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--asset-id", required=True)
    parser.add_argument("--kind", default="foliage")
    return parser.parse_args(argv)


def import_source(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path, use_image_search=True)
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    else:
        raise ValueError("Expected an FBX, GLB, or glTF source")


def set_safe_materials(objects, kind):
    palettes = {
        "tree": (0.21, 0.37, 0.17), "foliage": (0.24, 0.42, 0.20),
        "rock": (0.35, 0.39, 0.43), "mountain": (0.29, 0.34, 0.39),
        "bridge": (0.38, 0.25, 0.14), "wood": (0.34, 0.21, 0.12),
        "mushroom": (0.64, 0.28, 0.18),
    }
    base = palettes.get(kind, palettes["foliage"])
    for obj in objects:
        for material in obj.data.materials:
            if material is None:
                continue
            name = material.name.lower()
            color = base
            if any(tag in name for tag in ("bark", "wood", "trunk")):
                color = (0.28, 0.17, 0.095)
            elif kind in ("tree", "foliage") and any(tag in name for tag in ("leaf", "pine", "atlas", "bush")):
                color = base
            if not material.use_nodes:
                material.use_nodes = True
            shader = next((node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
            if shader:
                shader.inputs["Base Color"].default_value = (*color, 1.0)
                shader.inputs["Roughness"].default_value = 0.84 if kind not in ("rock", "mountain") else 0.9


def main():
    args = parse_args()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    import_source(os.path.abspath(args.input))

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    lod0 = [obj for obj in meshes if "lod0" in obj.name.lower()]
    if lod0:
        keep = set(lod0)
        for obj in meshes:
            if obj not in keep:
                bpy.data.objects.remove(obj, do_unlink=True)
        meshes = lod0
    if not meshes:
        raise RuntimeError("No mesh objects were found in the source")

    # Bake source transforms before measuring; exported objects share a clean,
    # bottom-centred origin even when an FBX carries a non-zero scene transform.
    bpy.context.view_layer.update()
    world_bounds = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    center_x = (min(p.x for p in world_bounds) + max(p.x for p in world_bounds)) * 0.5
    center_y = (min(p.y for p in world_bounds) + max(p.y for p in world_bounds)) * 0.5
    bottom_z = min(p.z for p in world_bounds)
    for obj in meshes:
        obj.data.transform(obj.matrix_world)
        obj.matrix_world.identity()
        obj.data.transform(
            __import__("mathutils").Matrix.Translation(Vector((-center_x, -center_y, -bottom_z)))
        )
        obj.name = args.asset_id
        obj.data.name = args.asset_id + "_Mesh"
        obj.select_set(True)
    set_safe_materials(meshes, args.kind)
    bpy.context.view_layer.objects.active = meshes[0]
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(args.output), export_format="GLB",
        use_selection=True, export_apply=True, export_yup=True,
        export_materials="EXPORT", export_image_format="AUTO",
    )
    print("LOCAL_ENVIRONMENT_EXPORT", args.asset_id, args.output, "meshes", len(meshes))


if __name__ == "__main__":
    main()
