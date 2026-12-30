"""Create a lightweight biped rig and gameplay clips for the supplied hero GLBs.

Run with:
  blender --background --factory-startup --python scripts/rigHeroModels.py -- exports/Luffy.glb work/rigged/Luffy.glb

The source GLBs are never overwritten. Mesh vertex groups are assigned from the
distance to a small humanoid bone layout, which is more predictable for these
single-mesh, already-posed assets than Blender's automatic heat weights.
"""

from pathlib import Path
import sys
import math

import bpy
from mathutils import Vector, Euler


def args_after_separator():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) != 2:
        raise SystemExit('Pass source and output GLB paths after --')
    root = Path(__file__).resolve().parents[1]
    return (root / args[0]).resolve(), (root / args[1]).resolve()


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.actions, bpy.data.armatures, bpy.data.meshes):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def segment_distance(point, start, end):
    axis = end - start
    denom = axis.length_squared
    t = 0.0 if denom < 1e-12 else max(0.0, min(1.0, (point - start).dot(axis) / denom))
    return (point - (start + axis * t)).length


def build_rig(mesh_obj):
    corners = [mesh_obj.matrix_world @ Vector(corner) for corner in mesh_obj.bound_box]
    lo = Vector(tuple(min(p[i] for p in corners) for i in range(3)))
    hi = Vector(tuple(max(p[i] for p in corners) for i in range(3)))
    h = max(0.01, hi.z - lo.z)
    cx, cy = (lo.x + hi.x) * 0.5, (lo.y + hi.y) * 0.5
    width = hi.x - lo.x
    b = lambda x, z, depth=0.0: Vector((cx + x * width, cy + depth * h, lo.z + z * h))

    bone_specs = {
        'root': (b(0, 0.02), b(0, 0.24), None, 0.35, False),
        'pelvis': (b(0, 0.42), b(0, 0.52), 'root', 0.19, True),
        'spine': (b(0, 0.49), b(0, 0.68), 'pelvis', 0.20, True),
        'chest': (b(0, 0.65), b(0, 0.80), 'spine', 0.20, True),
        'neck': (b(0, 0.78), b(0, 0.86), 'chest', 0.11, True),
        'head': (b(0, 0.84), b(0, 1.00), 'neck', 0.18, True),
    }
    # Blender's front is -Y; a character's right side is therefore -X.
    for side, sign in (('L', 1), ('R', -1)):
        bone_specs.update({
            f'clavicle.{side}': (b(0.02 * sign, 0.77), b(0.23 * sign, 0.74), 'chest', 0.14, True),
            f'upper_arm.{side}': (b(0.22 * sign, 0.74), b(0.34 * sign, 0.51), f'clavicle.{side}', 0.13, True),
            f'forearm.{side}': (b(0.34 * sign, 0.51), b(0.43 * sign, 0.37), f'upper_arm.{side}', 0.12, True),
            f'hand.{side}': (b(0.43 * sign, 0.39), b(0.44 * sign, 0.30, -0.025), f'forearm.{side}', 0.105, True),
            f'thigh.{side}': (b(0.13 * sign, 0.46), b(0.15 * sign, 0.27), 'pelvis', 0.15, True),
            f'shin.{side}': (b(0.15 * sign, 0.28), b(0.17 * sign, 0.085), f'thigh.{side}', 0.12, True),
            f'foot.{side}': (b(0.17 * sign, 0.09), b(0.17 * sign, 0.025, -0.12), f'shin.{side}', 0.105, True),
        })

    arm_data = bpy.data.armatures.new(f'{mesh_obj.name}_Skeleton')
    arm = bpy.data.objects.new(f'{mesh_obj.name}_Rig', arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    edit_bones = {}
    for name, (head, tail, parent, radius, deform) in bone_specs.items():
        bone = arm_data.edit_bones.new(name)
        bone.head = head
        bone.tail = tail
        bone.use_deform = deform
        bone.head_radius = bone.tail_radius = radius
        edit_bones[name] = bone
    for name, (_, _, parent, _, _) in bone_specs.items():
        if parent:
            edit_bones[name].parent = edit_bones[parent]
            edit_bones[name].use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.show_in_front = True

    groups = {name: mesh_obj.vertex_groups.new(name=name) for name, spec in bone_specs.items() if spec[4]}
    segments = [(name, spec[0], spec[1], spec[3]) for name, spec in bone_specs.items() if spec[4]]
    vertices = mesh_obj.data.vertices
    # Assign up to three nearby deform bones with smooth Gaussian falloff.
    for vertex in vertices:
        point = mesh_obj.matrix_world @ vertex.co
        candidates = []
        for name, start, end, radius in segments:
            distance = segment_distance(point, start, end)
            candidates.append((distance, name, radius))
        candidates.sort(key=lambda item: item[0])
        candidates = candidates[:3]
        raw = [(name, math.exp(-((distance / max(radius, 0.04)) ** 2) * 0.5)) for distance, name, radius in candidates]
        total = sum(weight for _, weight in raw) or 1.0
        for name, weight in raw:
            groups[name].add([vertex.index], weight / total, 'REPLACE')

    mesh_obj.parent = arm
    mesh_obj.matrix_parent_inverse = arm.matrix_world.inverted()
    modifier = mesh_obj.modifiers.new('Hero Skin', 'ARMATURE')
    modifier.object = arm
    modifier.use_deform_preserve_volume = True
    return arm, bone_specs


def pose_values(kind, phase=0.0):
    # Rotations are local radians: x swings limbs forward/back; z leans arms.
    p = {}
    cyc = math.sin(phase * math.tau)
    if kind == 'Idle':
        p.update({'spine': (0.0, 0.0, 0.0), 'chest': (0.018 * cyc, 0.0, 0.008 * cyc), 'head': (0.0, 0.0, 0.012 * cyc)})
    elif kind in ('Walk', 'Sprint'):
        amount = 0.48 if kind == 'Walk' else 0.88
        p.update({'pelvis': (0.035 * cyc, 0.0, 0.0), 'spine': (-0.045 if kind == 'Sprint' else -0.015, 0.0, 0.0),
                  'thigh.L': (amount * cyc, 0.0, 0.0), 'thigh.R': (-amount * cyc, 0.0, 0.0),
                  'shin.L': (max(0.0, -cyc) * 0.60, 0.0, 0.0), 'shin.R': (max(0.0, cyc) * 0.60, 0.0, 0.0),
                  'upper_arm.L': (-amount * cyc * 0.72, 0.0, -0.08), 'upper_arm.R': (amount * cyc * 0.72, 0.0, 0.08),
                  'forearm.L': (-0.18, 0.0, 0.0), 'forearm.R': (-0.18, 0.0, 0.0)})
    elif kind == 'Mine':
        p.update({'spine': (-0.08, 0.0, 0.08), 'chest': (0.12, 0.0, 0.04), 'upper_arm.R': (-1.08, 0.0, 0.12),
                  'forearm.R': (-0.68, 0.0, 0.02), 'upper_arm.L': (-0.82, 0.0, -0.12), 'forearm.L': (-0.62, 0.0, -0.02)})
    elif kind == 'Melee':
        p.update({'spine': (-0.12, 0.0, 0.08), 'chest': (0.06, 0.0, 0.0), 'upper_arm.R': (-1.30, 0.0, 0.18),
                  'forearm.R': (-0.58, 0.0, 0.0), 'thigh.L': (-0.12, 0.0, 0.0), 'thigh.R': (0.18, 0.0, 0.0)})
    elif kind == 'Chop':
        p.update({'spine': (-0.12, 0.0, 0.0), 'chest': (0.16, 0.0, 0.0), 'upper_arm.R': (-1.25, 0.0, 0.14),
                  'forearm.R': (-0.72, 0.0, 0.02), 'upper_arm.L': (-1.10, 0.0, -0.14), 'forearm.L': (-0.58, 0.0, -0.02)})
    elif kind == 'SpearThrust':
        p.update({'root': (0.0, 0.0, 0.0), 'spine': (-0.18, 0.0, 0.0), 'chest': (-0.06, 0.0, 0.0),
                  'upper_arm.R': (-1.02, 0.0, 0.20), 'forearm.R': (-0.15, 0.0, 0.0),
                  'upper_arm.L': (-0.35, 0.0, -0.22), 'forearm.L': (-0.44, 0.0, 0.0),
                  'thigh.L': (-0.18, 0.0, 0.0), 'thigh.R': (0.24, 0.0, 0.0)})
    elif kind == 'RifleFire':
        p.update({'spine': (-0.08, 0.0, 0.0), 'upper_arm.R': (-0.82, 0.0, 0.08), 'forearm.R': (-0.32, 0.0, 0.0),
                  'upper_arm.L': (-0.90, 0.0, -0.18), 'forearm.L': (-0.18, 0.0, 0.0), 'chest': (0.06, 0.0, 0.0)})
    elif kind == 'RifleReload':
        p.update({'spine': (0.0, 0.0, 0.05), 'upper_arm.R': (-0.65, 0.0, 0.2), 'forearm.R': (-1.0, 0.0, 0.05),
                  'upper_arm.L': (-0.98, 0.0, -0.22), 'forearm.L': (-0.92, 0.0, 0.0)})
    elif kind == 'Harvest':
        p.update({'spine': (-0.42, 0.0, 0.0), 'chest': (-0.08, 0.0, 0.0), 'upper_arm.R': (-0.62, 0.0, 0.18),
                  'upper_arm.L': (-0.30, 0.0, -0.12), 'thigh.L': (0.12, 0.0, 0.0), 'thigh.R': (0.12, 0.0, 0.0)})
    elif kind == 'Throw':
        p.update({'spine': (-0.08, 0.0, -0.12), 'chest': (0.0, 0.0, -0.08), 'upper_arm.R': (-1.2, 0.0, 0.28),
                  'forearm.R': (-0.55, 0.0, 0.1)})
    elif kind == 'Interact':
        p.update({'spine': (-0.08, 0.0, 0.0), 'upper_arm.R': (-0.74, 0.0, 0.28), 'forearm.R': (-0.42, 0.0, 0.0)})
    elif kind == 'Build':
        p.update({'spine': (-0.10, 0.0, 0.0), 'upper_arm.R': (-1.22, 0.0, 0.14), 'forearm.R': (-0.74, 0.0, 0.0),
                  'upper_arm.L': (-0.82, 0.0, -0.14), 'forearm.L': (-0.55, 0.0, 0.0)})
    elif kind == 'Roll':
        p.update({'root': (math.tau * phase, 0.0, 0.0), 'spine': (0.12, 0.0, 0.0), 'head': (-0.1, 0.0, 0.0),
                  'thigh.L': (0.55, 0.0, 0.0), 'thigh.R': (-0.55, 0.0, 0.0), 'upper_arm.L': (-0.72, 0.0, -0.3), 'upper_arm.R': (-0.72, 0.0, 0.3)})
    elif kind == 'Jump':
        p.update({'root': (0.0, 0.0, 0.0), 'spine': (-0.12, 0.0, 0.0), 'thigh.L': (-0.44, 0.0, 0.0), 'thigh.R': (-0.44, 0.0, 0.0),
                  'shin.L': (0.64, 0.0, 0.0), 'shin.R': (0.64, 0.0, 0.0), 'upper_arm.L': (-0.88, 0.0, -0.22), 'upper_arm.R': (-0.88, 0.0, 0.22)})
    elif kind == 'Fall':
        p.update({'spine': (0.18, 0.0, 0.0), 'upper_arm.L': (-1.1, 0.0, -0.55), 'upper_arm.R': (-1.1, 0.0, 0.55),
                  'thigh.L': (0.28, 0.0, 0.0), 'thigh.R': (-0.28, 0.0, 0.0)})
    elif kind == 'Glide':
        p.update({'spine': (0.12, 0.0, 0.0), 'upper_arm.L': (-0.12, 0.0, -0.80), 'upper_arm.R': (-0.12, 0.0, 0.80),
                  'forearm.L': (-0.16, 0.0, 0.0), 'forearm.R': (-0.16, 0.0, 0.0), 'thigh.L': (-0.18, 0.0, 0.0), 'thigh.R': (-0.18, 0.0, 0.0)})
    elif kind == 'Ride':
        p.update({'spine': (0.08, 0.0, 0.0), 'thigh.L': (-1.02, 0.0, 0.0), 'thigh.R': (-1.02, 0.0, 0.0),
                  'shin.L': (1.12, 0.0, 0.0), 'shin.R': (1.12, 0.0, 0.0), 'upper_arm.L': (-0.52, 0.0, -0.1),
                  'upper_arm.R': (-0.52, 0.0, 0.1), 'forearm.L': (-0.20, 0.0, 0.0), 'forearm.R': (-0.20, 0.0, 0.0)})
    elif kind == 'Hit':
        p.update({'spine': (0.22, 0.0, -0.18), 'chest': (0.12, 0.0, -0.10), 'head': (0.12, 0.0, 0.12),
                  'upper_arm.L': (-0.82, 0.0, -0.45), 'upper_arm.R': (-0.64, 0.0, 0.38)})
    elif kind == 'Faint':
        p.update({'spine': (0.62, 0.0, 0.0), 'chest': (0.24, 0.0, 0.0), 'head': (0.4, 0.0, 0.0),
                  'thigh.L': (0.72, 0.0, 0.0), 'thigh.R': (0.72, 0.0, 0.0), 'shin.L': (0.88, 0.0, 0.0), 'shin.R': (0.88, 0.0, 0.0),
                  'upper_arm.L': (-0.35, 0.0, -0.12), 'upper_arm.R': (-0.35, 0.0, 0.12)})
    return p


def add_action(arm, name, samples, loop=False):
    arm.animation_data_create()
    if arm.animation_data.action:
        arm.animation_data.action = None
    action = bpy.data.actions.new(name)
    arm.animation_data.action = action
    for frame, values in samples:
        for bone in arm.pose.bones:
            bone.rotation_mode = 'XYZ'
            bone.rotation_euler = values.get(bone.name, (0.0, 0.0, 0.0))
            bone.location = (0.0, 0.0, 0.0)
            bone.keyframe_insert(data_path='rotation_euler', frame=frame, group=bone.name)
            if bone.name == 'root' and name == 'Jump':
                lift = 0.12 if frame == 8 else (0.05 if frame == 16 else 0.0)
                bone.location.z = lift
                bone.keyframe_insert(data_path='location', frame=frame, group=bone.name)
    # Blender 5.3 stores channels in layered Action slots rather than exposing
    # the legacy Action.fcurves collection. The clips include matching first
    # and last poses, and the runtime mixer handles loop repetition.
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, action)
    strip.blend_type = 'REPLACE'
    strip.extrapolation = 'NOTHING'
    return action


def create_clips(arm):
    configs = {
        'Idle': [(1, 0.0), (13, 0.25), (25, 0.5)],
        'Walk': [(1, 0.0), (7, 0.25), (13, 0.5), (19, 0.75), (25, 1.0)],
        'Sprint': [(1, 0.0), (5, 0.25), (9, 0.5), (13, 0.75), (17, 1.0)],
    }
    for name, phases in configs.items():
        add_action(arm, name, [(frame, pose_values(name, phase)) for frame, phase in phases], loop=True)
    timed = {
        'Melee': [(1, {}), (4, {'spine': (-0.12, 0, -0.1), 'upper_arm.R': (-1.42, 0, -0.22), 'forearm.R': (-0.7, 0, 0)}), (7, pose_values('Melee')), (12, {})],
        'Mine': [(1, {}), (5, {'spine': (-0.10, 0, 0.06), 'upper_arm.R': (-1.25, 0, 0.14), 'forearm.R': (-0.70, 0, 0), 'upper_arm.L': (-0.90, 0, -0.14)}), (8, pose_values('Mine')), (13, {})],
        'Chop': [(1, {}), (5, {'spine': (-0.12, 0, -0.12), 'upper_arm.R': (-1.46, 0, 0.22), 'upper_arm.L': (-1.30, 0, -0.18)}), (9, pose_values('Chop')), (14, {})],
        'SpearThrust': [(1, {}), (4, {'spine': (-0.12, 0, -0.10), 'upper_arm.R': (-1.20, 0, 0.30), 'forearm.R': (-0.55, 0, 0.05)}), (7, pose_values('SpearThrust')), (11, {})],
        'RifleFire': [(1, pose_values('RifleFire')), (3, {'spine': (0.12, 0, 0), 'upper_arm.R': (-0.74, 0, 0.08), 'forearm.R': (-0.30, 0, 0), 'upper_arm.L': (-0.84, 0, -0.16), 'chest': (0.12, 0, 0)}), (8, pose_values('RifleFire'))],
        'RifleReload': [(1, pose_values('RifleFire')), (8, pose_values('RifleReload')), (15, {'upper_arm.R': (-0.35, 0, 0.1), 'forearm.R': (-1.1, 0, 0.0), 'upper_arm.L': (-0.75, 0, -0.16)}), (22, {})],
        'Harvest': [(1, {}), (6, pose_values('Harvest')), (12, {})],
        'Throw': [(1, {}), (5, pose_values('Throw')), (8, {'spine': (0.06, 0, 0.12), 'upper_arm.R': (-0.32, 0, 0.08), 'forearm.R': (-0.08, 0, 0)}), (13, {})],
        'Interact': [(1, {}), (6, pose_values('Interact')), (15, {})],
        'Build': [(1, {}), (5, pose_values('Build')), (9, {'upper_arm.R': (-0.70, 0, 0.14), 'forearm.R': (-0.90, 0, 0)}), (13, pose_values('Build')), (18, {})],
        'Roll': [(1, pose_values('Roll', 0.0)), (4, pose_values('Roll', 0.25)), (7, pose_values('Roll', 0.5)), (10, pose_values('Roll', 0.75)), (13, pose_values('Roll', 1.0))],
        'Jump': [(1, {}), (5, {'spine': (0.20, 0, 0), 'thigh.L': (0.45, 0, 0), 'thigh.R': (0.45, 0, 0), 'upper_arm.L': (-0.8, 0, -0.22), 'upper_arm.R': (-0.8, 0, 0.22)}), (8, pose_values('Jump')), (16, pose_values('Jump')), (24, {})],
        'Fall': [(1, pose_values('Fall')), (24, pose_values('Fall'))],
        'Glide': [(1, pose_values('Glide')), (24, pose_values('Glide'))],
        'Ride': [(1, pose_values('Ride')), (24, pose_values('Ride'))],
        'Hit': [(1, {}), (4, pose_values('Hit')), (9, {})],
        'Faint': [(1, {}), (12, pose_values('Faint')), (24, pose_values('Faint'))],
    }
    for name, samples in timed.items():
        add_action(arm, name, samples)
    arm.animation_data.action = None
    return list(configs) + list(timed)


def main():
    source, output = args_after_separator()
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(source))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH' and len(obj.data.vertices) > 100]
    if not meshes:
        raise RuntimeError(f'No character mesh found in {source}')
    mesh = max(meshes, key=lambda obj: len(obj.data.vertices))
    for obj in list(bpy.context.scene.objects):
        if obj != mesh:
            bpy.data.objects.remove(obj, do_unlink=True)
    arm, _ = build_rig(mesh)
    clips = create_clips(arm)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); mesh.select_set(True); bpy.context.view_layer.objects.active = arm
    output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(output), export_format='GLB', use_selection=True,
        export_animations=True, export_nla_strips=True, export_current_frame=False,
        export_skins=True, export_yup=True, export_texcoords=True, export_normals=True,
        export_materials='EXPORT', export_image_format='AUTO',
    )
    print(f'RIGGED {source.name}: {len(mesh.data.vertices)} vertices, {len(clips)} clips -> {output}', flush=True)


if __name__ == '__main__':
    main()
