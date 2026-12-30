"""Render local Blender inspection previews for generated GLB assets.

Example:
  blender --background --factory-startup --python scripts/renderModelPreviews.py -- public/models/pals/woolip.glb
"""

from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'work' / 'model-previews'


def render_model(path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene = bpy.context.scene
    # glTF core does not preserve Blender's collection hide flags. Recreate the
    # game's default equipment state in inspection renders so optional weapons,
    # armor tiers, and glider geometry do not obscure the character silhouette.
    if path.stem in ('player', 'shanks'):
        remove_optional = set()
        for obj in list(scene.objects):
            is_optional = (
                obj.name.startswith(('Weapon_', 'Armor_tier', 'ArmorShoulder'))
                or obj.name.startswith(('PickHandle', 'PickHead', 'SpearHead', 'SpearShaft', 'Musket_'))
                or obj.name.startswith(('CaptureSphere', 'MegaCaptureSphere', 'Glider'))
            )
            if not is_optional:
                continue
            keep_saber = path.stem == 'shanks' and obj.name.startswith(('Weapon_spear', 'Gryphon_', 'Saber'))
            if not keep_saber:
                remove_optional.update((obj, *obj.children_recursive))
        for obj in sorted(remove_optional, key=lambda item: len(item.children_recursive)):
            if obj.name in bpy.data.objects:
                bpy.data.objects.remove(obj, do_unlink=True)
    scene.render.engine = next(
        item.identifier for item in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items
        if item.identifier in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES')
    )
    scene.render.resolution_x = scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.world.color = (0.018, 0.026, 0.045)

    depsgraph = bpy.context.evaluated_depsgraph_get()
    corners = []
    for obj in scene.objects:
        if obj.type != 'MESH':
            continue
        evaluated = obj.evaluated_get(depsgraph)
        corners.extend(evaluated.matrix_world @ Vector(corner) for corner in evaluated.bound_box)
    if not corners:
        raise RuntimeError(f'No mesh geometry in {path}')
    minimum = Vector(tuple(min(point[axis] for point in corners) for axis in range(3)))
    maximum = Vector(tuple(max(point[axis] for point in corners) for axis in range(3)))
    center = (minimum + maximum) * 0.5
    extent = maximum - minimum

    bpy.ops.mesh.primitive_plane_add(size=max(20.0, extent.x * 10.0), location=(center.x, center.y, minimum.z - 0.025))
    floor = bpy.context.object
    floor.name = 'InspectionFloor'
    material = bpy.data.materials.new('InspectionFloorMat'); material.diffuse_color = (0.025, 0.038, 0.06, 1.0)
    floor.data.materials.append(material)

    bpy.ops.object.camera_add(location=(center.x + extent.x * 0.55, center.y - max(3.0, extent.length * 2.4), center.z + extent.z * 0.22))
    camera = bpy.context.object
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = max(extent.x, extent.z) * 1.42 + 0.3
    camera.rotation_euler = (center - camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = camera

    for name, offset, power, size, color in (
        ('Key', Vector((-2.7, -3.8, 3.6)), 330, 3.2, (1.0, 0.78, 0.60)),
        ('Fill', Vector((3.0, -2.0, 2.0)), 150, 3.6, (0.55, 0.72, 1.0)),
        ('Rim', Vector((-1.3, 2.6, 2.8)), 260, 2.6, (0.34, 0.58, 1.0))
    ):
        bpy.ops.object.light_add(type='AREA', location=center + offset)
        light = bpy.context.object; light.name = name
        light.data.energy = power; light.data.shape = 'DISK'; light.data.size = size; light.data.color = color
        light.rotation_euler = (center - light.location).to_track_quat('-Z', 'Y').to_euler()

    OUT.mkdir(parents=True, exist_ok=True)
    output = OUT / f'{path.stem}.png'
    scene.render.filepath = str(output)
    bpy.ops.render.render(write_still=True)
    print(f'RENDERED {path.name} -> {output}', flush=True)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if not args:
        raise SystemExit('Pass one or more GLB paths after --')
    for arg in args:
        render_model((ROOT / arg).resolve())


if __name__ == '__main__':
    main()
