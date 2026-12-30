"""Build the two hand-authored hero GLBs from smooth, ring-based meshes.

Run from the project root with Blender 5.3+:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/heroArtPipeline.py
"""

from pathlib import Path
import math
import shutil
import sys

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import buildModels as legacy  # reuses the project's PBR texture and NLA export helpers

OUT = ROOT / 'public' / 'models'
AUTHORING = OUT / 'authoring'
BACKUPS = AUTHORING / 'backups'
PREVIEW = ROOT / 'work' / 'hero-previews'


def _catmull(a, b, c, d, t):
    return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)


def _recalc(mesh):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    if bm.faces:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True


def _mesh_object(name, vertices, faces, material, parent, subsurf=0, solidify=0.0):
    mesh = bpy.data.meshes.new(name + '_QuadMesh')
    mesh.from_pydata(vertices, [], faces)
    _recalc(mesh)
    legacy._assign_projected_uvs(mesh)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if solidify:
        modifier = obj.modifiers.new('Garment edge thickness', 'SOLIDIFY')
        modifier.thickness = solidify
        modifier.offset = 0.0
    if subsurf:
        modifier = obj.modifiers.new('Silhouette refinement', 'SUBSURF')
        modifier.levels = subsurf
        modifier.render_levels = subsurf
    legacy.parent_preserve_world(obj, parent)
    return obj


def organic_loft(name, stations, material, parent, sides=20, samples=5, subsurf=1):
    """Sweep a tapered, smooth quad surface through artist-authored radius stations."""
    points = [(Vector(p), float(rx), float(ry)) for p, rx, ry in stations]
    rings = []
    for i in range(len(points) - 1):
        p0, p1, p2, p3 = points[max(0, i - 1)], points[i], points[i + 1], points[min(len(points) - 1, i + 2)]
        for step in range(samples):
            t = step / samples
            rings.append((_catmull(p0[0], p1[0], p2[0], p3[0], t), _catmull(p0[1], p1[1], p2[1], p3[1], t), _catmull(p0[2], p1[2], p2[2], p3[2], t)))
    rings.append(points[-1])
    vertices, faces = [], []
    for i, (center, rx, ry) in enumerate(rings):
        tangent = (rings[min(i + 1, len(rings) - 1)][0] - rings[max(0, i - 1)][0]).normalized()
        reference = Vector((0, 1, 0)) if abs(tangent.dot(Vector((0, 1, 0)))) < 0.91 else Vector((1, 0, 0))
        u = tangent.cross(reference).normalized()
        v = tangent.cross(u).normalized()
        for j in range(sides):
            theta = math.tau * j / sides
            q = center + u * (rx * math.cos(theta)) + v * (ry * math.sin(theta))
            vertices.append(tuple(q))
    for i in range(len(rings) - 1):
        for j in range(sides):
            a = i * sides + j
            b = (i + 1) * sides + j
            c = (i + 1) * sides + (j + 1) % sides
            d = i * sides + (j + 1) % sides
            faces.append((a, d, c, b))
    vertices.extend((tuple(rings[0][0]), tuple(rings[-1][0])))
    bottom, top = len(vertices) - 2, len(vertices) - 1
    for j in range(sides):
        faces.append((bottom, (j + 1) % sides, j))
        start = (len(rings) - 1) * sides
        faces.append((top, start + j, start + (j + 1) % sides))
    obj = _mesh_object(name, vertices, faces, material, parent, subsurf=subsurf)
    legacy._assign_ring_uvs(obj.data, sides, len(rings))
    return obj


def ellipsoid(name, center, radii, material, parent, segments=24, rings=16, deform=None):
    cx, cy, cz = center
    rx, ry, rz = radii
    vertices, faces = [], []
    for row in range(rings + 1):
        phi = math.pi * row / rings
        for col in range(segments):
            theta = math.tau * col / segments
            x, y, z = math.sin(phi) * math.cos(theta), math.sin(phi) * math.sin(theta), math.cos(phi)
            if deform:
                x, y, z = deform(x, y, z)
            vertices.append((cx + x * rx, cy + y * ry, cz + z * rz))
    for row in range(rings):
        for col in range(segments):
            a = row * segments + col
            b = row * segments + (col + 1) % segments
            c = (row + 1) * segments + (col + 1) % segments
            d = (row + 1) * segments + col
            faces.append((a, b, c, d))
    return _mesh_object(name, vertices, faces, material, parent, subsurf=1)


def cloth_patch(name, corners, material, parent, bulge=0.035, thickness=0.025, steps=8, folds=0.0):
    a, b, c, d = [Vector(p) for p in corners]
    vertices, faces = [], []
    for row in range(steps + 1):
        v = row / steps
        for col in range(steps + 1):
            u = col / steps
            p = a.lerp(b, u).lerp(d.lerp(c, u), v)
            # Y-negative is the character's front. Preserve the sign so front
            # shirt panels bulge toward the camera and cape cloth bulges back.
            p.y += bulge * math.sin(math.pi * u) * math.sin(math.pi * v)
            p.x += folds * math.sin(math.pi * 4 * u + 0.65 * v) * v * v
            p.y += folds * 0.42 * math.cos(math.pi * 3 * u + 1.8 * v) * v
            vertices.append(tuple(p))
    for row in range(steps):
        for col in range(steps):
            i = row * (steps + 1) + col
            faces.append((i, i + 1, i + steps + 2, i + steps + 1))
    return _mesh_object(name, vertices, faces, material, parent, subsurf=1, solidify=thickness)


def annular_band(name, center, z, outer, inner, height, material, parent, segments=40, wave=0.0):
    cx, cy = center
    vertices, faces = [], []
    for rx, ry, zz in ((outer[0], outer[1], z - height / 2), (outer[0], outer[1], z + height / 2),
                       (inner[0], inner[1], z + height / 2), (inner[0], inner[1], z - height / 2)):
        for i in range(segments):
            a = math.tau * i / segments
            wave_z = wave * math.cos(2 * a)
            vertices.append((cx + rx * math.cos(a), cy + ry * math.sin(a), zz + wave_z))
    for layer in range(4):
        nxt = (layer + 1) % 4
        for i in range(segments):
            j = (i + 1) % segments
            faces.append((layer * segments + i, layer * segments + j, nxt * segments + j, nxt * segments + i))
    return _mesh_object(name, vertices, faces, material, parent, subsurf=1)


def curved_blade(name, stations, material, parent):
    """A swept, flattened diamond section produces a real curved saber profile."""
    parsed = [(Vector(p), float(width), float(thickness)) for p, width, thickness in stations]
    vertices, faces = [], []
    for i, (center, width, thick) in enumerate(parsed):
        tangent = (parsed[min(i + 1, len(parsed) - 1)][0] - parsed[max(0, i - 1)][0]).normalized()
        side = Vector((1, 0, 0))
        side = (side - tangent * side.dot(tangent)).normalized()
        normal = tangent.cross(side).normalized()
        vertices.extend((tuple(center + side * width), tuple(center + normal * thick), tuple(center - side * width), tuple(center - normal * thick)))
    for i in range(len(parsed) - 1):
        for j in range(4):
            a = i * 4 + j
            b = i * 4 + (j + 1) % 4
            faces.append((a, b, b + 4, a + 4))
    faces.extend(((0, 3, 2, 1), tuple(range((len(parsed) - 1) * 4, len(parsed) * 4))))
    return _mesh_object(name, vertices, faces, material, parent, subsurf=1)


def make_materials(variant):
    legacy.TEXTURE_SIZE = 512
    palette = ({
        'Skin': '#efc5a0', 'Fabric': '#c53d32', 'Accent': '#e7ba3f', 'Pants': '#315f9c',
        'Leather': '#70462c', 'Canvas': '#d5b768', 'Hair': '#17171a', 'Shirt': '#efc5a0',
        'Cape': '#c53d32'
    } if variant == 'luffy' else {
        'Skin': '#efc5a0', 'Fabric': '#111a2c', 'Accent': '#97403a', 'Pants': '#49372f',
        'Leather': '#4f3325', 'Canvas': '#b79a68', 'Hair': '#a83b35', 'Shirt': '#e9dfca',
        'Cape': '#111a2c'
    })
    detail = {}
    for index, key in enumerate(('Fabric', 'Pants', 'Leather', 'Canvas', 'Shirt', 'Cape')):
        detail[key] = legacy.make_detail_images(4281 + index * 17 + (901 if variant == 'shanks' else 0), 'fine_cloth', legacy.color_from_hex(palette[key]))
    mats = {
        key: legacy.make_material(key, legacy.color_from_hex(color),
            roughness={'Skin': 0.62, 'Fabric': 0.78, 'Accent': 0.6, 'Pants': 0.88, 'Leather': 0.68, 'Canvas': 0.85, 'Hair': 0.94, 'Shirt': 0.88, 'Cape': 0.8}.get(key, 0.7),
            metalness=0.02 if key == 'Accent' else 0.0,
            detail_images=detail.get(key))
        for key, color in palette.items()
    }
    mats['Brass'] = legacy.make_material('Brass', legacy.color_from_hex('#d9aa52'), 0.3, 0.78)
    mats['Steel'] = legacy.make_material('Steel', legacy.color_from_hex('#b7c6d4'), 0.25, 0.84)
    mats['Dark'] = legacy.make_material('EyeDark', legacy.color_from_hex('#21151a'), 0.3)
    mats['White'] = legacy.make_material('EyeWhite', legacy.color_from_hex('#fff4e2'), 0.2)
    mats['Fur'] = legacy.make_material('ShortsHemFur', legacy.color_from_hex('#f1e7d2'), 0.94)
    mats['Haki'] = legacy.make_material('HakiEmissive', legacy.color_from_hex('#d20f3c'), 0.28, 0.12, emission=legacy.color_from_hex('#b40025'))
    mats['FaceScar'] = legacy.make_material(
        'FaceScar', legacy.color_from_hex('#874f43' if variant == 'luffy' else '#702b2e'), 0.78
    )
    skin_bsdf = next(n for n in mats['Skin'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    subsurface = skin_bsdf.inputs.get('Subsurface Weight')
    if subsurface:
        subsurface.default_value = 0.07
    hair_bsdf = next(n for n in mats['Hair'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    specular = hair_bsdf.inputs.get('Specular IOR Level')
    if specular:
        specular.default_value = 0.22
    return mats


def add_face(name, parent, mats, variant):
    # A tapered jaw and broad brow are formed as one continuous quad loft.
    organic_loft(name + '_Face', [
        ((0, -0.02, 1.43), 0.11, 0.11), ((0, -0.015, 1.50), 0.17, 0.15),
        ((0, -0.015, 1.63), 0.20, 0.17), ((0, -0.005, 1.77), 0.19, 0.16),
        ((0, 0.005, 1.85), 0.13, 0.13)
    ], mats['Skin'], parent, sides=24, samples=5, subsurf=2)
    for side in (-1, 1):
        ellipsoid(name + '_Ear', (side * 0.195, -0.015, 1.63), (0.045, 0.045, 0.07), mats['Skin'], parent)
        ellipsoid(name + '_EyeWhite', (side * 0.087, -0.169, 1.695), (0.052, 0.025, 0.037), mats['White'], parent)
        ellipsoid(name + '_Iris', (side * 0.087, -0.192, 1.695), (0.022, 0.012, 0.026), mats['Accent'] if variant == 'shanks' else mats['Dark'], parent)
        ellipsoid(name + '_Pupil', (side * 0.087, -0.202, 1.696), (0.010, 0.008, 0.017), mats['Dark'], parent, segments=16, rings=10)
        ellipsoid(name + '_Catchlight', (side * 0.079, -0.208, 1.708), (0.007, 0.006, 0.009), mats['White'], parent, segments=12, rings=8)
        organic_loft(name + '_Brow', [((side * 0.035, -0.181, 1.748), 0.01, 0.009), ((side * 0.11, -0.17, 1.765), 0.017, 0.012), ((side * 0.15, -0.15, 1.746), 0.006, 0.005)], mats['Hair'], parent, sides=8, samples=4, subsurf=1)
    organic_loft(name + '_Nose', [((0, -0.15, 1.70), 0.028, 0.025), ((0, -0.205, 1.655), 0.035, 0.026), ((0, -0.198, 1.635), 0.022, 0.02)], mats['Skin'], parent, sides=12, samples=4, subsurf=1)
    organic_loft(name + '_Smile', [((-0.10, -0.145, 1.585), 0.007, 0.006), ((0, -0.177, 1.565), 0.009, 0.007), ((0.10, -0.145, 1.585), 0.007, 0.006)], mats['Dark'], parent, sides=8, samples=4, subsurf=0)
    if variant == 'luffy':
        organic_loft('Luffy_UnderEyeScar', [((-0.13, -0.168, 1.645), 0.009, 0.008), ((-0.12, -0.184, 1.62), 0.012, 0.009), ((-0.10, -0.18, 1.605), 0.006, 0.006)], mats['FaceScar'], parent, sides=8, samples=4, subsurf=0)
    else:
        for x in (-0.155, -0.105, -0.055):
            organic_loft('Shanks_ParallelScar', [((x - 0.018, -0.151, 1.79), 0.008, 0.006), ((x, -0.187, 1.735), 0.011, 0.007), ((x + 0.018, -0.164, 1.675), 0.007, 0.005)], mats['FaceScar'], parent, sides=8, samples=3, subsurf=0)
        stubble = legacy.make_material('ShanksStubble', legacy.color_from_hex('#754d42'), 0.86)
        for i in range(5):
            x = -0.10 + i * 0.05
            organic_loft('Shanks_StubbleMark', [((x, -0.115, 1.515), 0.004, 0.004), ((x + 0.012, -0.153, 1.49), 0.005, 0.004), ((x + 0.02, -0.136, 1.47), 0.002, 0.002)], stubble, parent, sides=6, samples=2, subsurf=0)


def add_hair(parent, mats, variant):
    organic_loft('HairCap', [((0, 0.02, 1.76), 0.16, 0.13), ((0, 0.015, 1.83), 0.22, 0.17), ((0, 0.025, 1.91), 0.205, 0.16), ((0, 0.045, 1.95), 0.12, 0.10)], mats['Hair'], parent, sides=24, samples=5, subsurf=2)
    if variant == 'luffy':
        locks = [
            ((-0.17, -0.10, 1.84), (-0.22, -0.13, 1.73), (-0.18, -0.13, 1.65)),
            ((-0.12, -0.14, 1.89), (-0.16, -0.17, 1.79), (-0.13, -0.17, 1.70)),
            ((-0.055, -0.16, 1.92), (-0.07, -0.19, 1.82), (-0.02, -0.19, 1.74)),
            ((0.02, -0.16, 1.92), (0.05, -0.19, 1.82), (0.11, -0.16, 1.75)),
            ((0.11, -0.13, 1.89), (0.17, -0.16, 1.79), (0.18, -0.13, 1.69)),
            ((-0.18, 0.01, 1.86), (-0.23, 0.03, 1.76), (-0.20, 0.06, 1.66)),
            ((0.17, 0.00, 1.86), (0.23, 0.02, 1.75), (0.19, 0.06, 1.66))
        ]
    else:
        locks = [
            ((-0.17, -0.10, 1.85), (-0.20, -0.15, 1.78), (-0.16, -0.17, 1.70)),
            ((-0.09, -0.14, 1.91), (-0.10, -0.18, 1.82), (-0.04, -0.18, 1.75)),
            ((0.00, -0.15, 1.92), (0.04, -0.18, 1.83), (0.10, -0.15, 1.77)),
            ((0.11, -0.11, 1.89), (0.18, -0.13, 1.80), (0.20, -0.10, 1.72)),
            ((-0.16, 0.05, 1.86), (-0.20, 0.10, 1.78), (-0.18, 0.13, 1.72))
        ]
    for i, path in enumerate(locks):
        organic_loft(f'HairStrand_{i:02d}', [(path[0], 0.075, 0.052), (path[1], 0.052, 0.040), (path[2], 0.002, 0.002)], mats['Hair'], parent, sides=12, samples=5, subsurf=1)


def add_hand(prefix, wrist, side, material, parent, raised=False):
    wx, wy, wz = wrist
    ellipsoid(prefix + '_Palm', (wx, wy, wz - (0.015 if not raised else -0.02)), (0.075, 0.048, 0.10), material, parent, segments=20, rings=12)
    for finger in range(4):
        x = wx + (finger - 1.5) * 0.034
        length = 0.10 + (0.012 if finger in (1, 2) else 0.0)
        organic_loft(prefix + '_Finger', [((x, wy - 0.008, wz - 0.065), 0.022, 0.022), ((x + side * 0.008, wy - 0.035, wz - 0.12), 0.018, 0.018), ((x + side * 0.013, wy - 0.045, wz - 0.065 - length), 0.009, 0.009)], material, parent, sides=10, samples=4, subsurf=1)
    organic_loft(prefix + '_Thumb', [((wx - side * 0.065, wy - 0.015, wz - 0.02), 0.024, 0.022), ((wx - side * 0.105, wy - 0.052, wz - 0.065), 0.018, 0.017), ((wx - side * 0.095, wy - 0.068, wz - 0.12), 0.009, 0.009)], material, parent, sides=10, samples=4, subsurf=1)


def add_sandal(prefix, side, group, mats):
    x = side * 0.16
    # These sweeps travel along Y, so the first radius is vertical (Z) and the
    # second radius is foot width (X). The old values made narrow, tall wedges.
    organic_loft(prefix + '_FootVolume', [((x, 0.03, 0.17), 0.055, 0.078), ((x, -0.10, 0.17), 0.060, 0.105), ((x, -0.25, 0.155), 0.05, 0.095)], mats['Skin'], group, sides=18, samples=5, subsurf=1)
    organic_loft(prefix + '_SandalSole', [((x, 0.08, 0.045), 0.026, 0.10), ((x, -0.10, 0.04), 0.031, 0.13), ((x, -0.30, 0.045), 0.026, 0.11)], mats['Leather'], group, sides=20, samples=5, subsurf=1)
    organic_loft(prefix + '_ToeStrap', [((x - 0.10, -0.26, 0.10), 0.020, 0.020), ((x, -0.16, 0.135), 0.028, 0.023), ((x + 0.10, -0.26, 0.10), 0.020, 0.020)], mats['Leather'], group, sides=10, samples=4, subsurf=1)
    for toe in range(5):
        offset = (toe - 2) * 0.037
        length = 0.055 if toe == 0 else 0.04
        organic_loft(prefix + '_Toe', [((x + offset, -0.18, 0.115), 0.022, 0.020), ((x + offset, -0.235, 0.105), 0.018, 0.016), ((x + offset, -0.24 - length, 0.10), 0.006, 0.006)], mats['Skin'], group, sides=10, samples=4, subsurf=1)


def add_saber(group, mats, variant):
    # Gryphon: curved, tapered blade, guard and individually wrapped grip.
    organic_loft('SaberGrip', [((0.48, -0.24, 0.93), 0.04, 0.035), ((0.53, -0.25, 1.12), 0.042, 0.035), ((0.57, -0.25, 1.29), 0.035, 0.03)], mats['Leather'], group, sides=14, samples=4, subsurf=1)
    for i in range(5):
        z = 0.97 + i * 0.065
        organic_loft('SaberGripWrap', [((0.445, -0.282, z), 0.009, 0.008), ((0.55, -0.282, z + 0.025), 0.009, 0.008)], mats['Accent'] if variant == 'shanks' else mats['Leather'], group, sides=8, samples=2, subsurf=0)
    organic_loft('SaberGuard', [((0.43, -0.25, 1.25), 0.032, 0.026), ((0.53, -0.29, 1.28), 0.035, 0.026), ((0.64, -0.25, 1.25), 0.022, 0.018)], mats['Brass'], group, sides=12, samples=4, subsurf=1)
    curved_blade('Gryphon_CurvedBlade', [((0.55, -0.25, 1.28), 0.055, 0.022), ((0.55, -0.24, 1.54), 0.065, 0.02), ((0.52, -0.23, 1.82), 0.048, 0.015), ((0.46, -0.21, 2.08), 0.002, 0.002)], mats['Steel'], group)


def build_hero(variant):
    legacy.clear_scene()
    mats = make_materials(variant)
    root = legacy.make_group('PlayerRoot')
    body = legacy.make_group('Body', root, (0, 0, 0.94))
    head = legacy.make_group('Head', root, (0, 0, 1.50))
    left_arm = legacy.make_group('ArmL', root, (-0.36, 0, 1.46))
    right_arm = legacy.make_group('ArmR', root, (0.36, 0, 1.46))
    left_leg = legacy.make_group('LegL', root, (-0.16, 0, 0.82))
    right_leg = legacy.make_group('LegR', root, (0.16, 0, 0.82))
    scarf = legacy.make_group('Scarf', root)
    cape = legacy.make_group('Cape', root)
    backpack = legacy.make_group('Backpack', root)

    # Continuous upper-body anatomy with layered cloth shells on top.
    organic_loft('Torso_Continuous', [
        ((0, 0, 0.73), 0.18, 0.13), ((0, 0, 0.88), 0.255, 0.16),
        ((0, 0, 1.07), 0.30, 0.18), ((0, 0, 1.26), 0.355, 0.20),
        ((0, 0.012, 1.44), 0.365, 0.18), ((0, 0.012, 1.56), 0.20, 0.135)
    ], mats['Skin'], body, sides=28, samples=6, subsurf=2)
    if variant == 'luffy':
        cloth_patch('Vest_LeftTailoredPanel', [(-0.31, -0.155, 1.01), (-0.17, -0.205, 1.04), (-0.12, -0.175, 1.47), (-0.27, -0.13, 1.51)], mats['Fabric'], body, bulge=-0.055, folds=0.02)
        cloth_patch('Vest_RightTailoredPanel', [(0.17, -0.205, 1.04), (0.31, -0.155, 1.01), (0.27, -0.13, 1.51), (0.12, -0.175, 1.47)], mats['Fabric'], body, bulge=-0.055, folds=0.02)
        annular_band('Sash_WovenWrap', (0, 0), 0.89, (0.31, 0.18), (0.265, 0.14), 0.115, mats['Accent'], body)
        cloth_patch('Sash_TrailingTail', [(0.19, -0.16, 0.94), (0.34, -0.13, 0.90), (0.53, -0.12, 0.48), (0.36, -0.14, 0.52)], mats['Accent'], body, bulge=-0.02)
        for z in (1.34, 1.20, 1.08):
            ellipsoid('VestButton', (-0.145, -0.217, z), (0.024, 0.012, 0.027), mats['Brass'], body, segments=14, rings=10)
        # Fine red-brown crossed chest scar, built as tapered surface strokes.
        scar = legacy.make_material('LuffyChestScar', legacy.color_from_hex('#8e4d47'), 0.82)
        organic_loft('ChestScar_LeftStroke', [((-0.105, -0.198, 1.44), 0.012, 0.006), ((0, -0.216, 1.28), 0.014, 0.007), ((0.11, -0.202, 1.12), 0.008, 0.006)], scar, body, sides=8, samples=5, subsurf=0)
        organic_loft('ChestScar_RightStroke', [((0.105, -0.198, 1.44), 0.012, 0.006), ((0, -0.216, 1.28), 0.014, 0.007), ((-0.11, -0.202, 1.12), 0.008, 0.006)], scar, body, sides=8, samples=5, subsurf=0)
    else:
        cloth_patch('Shirt_LeftFront', [(-0.27, -0.145, 1.04), (-0.16, -0.205, 1.02), (-0.12, -0.175, 1.44), (-0.25, -0.125, 1.48)], mats['Shirt'], body, bulge=-0.048, folds=0.018)
        cloth_patch('Shirt_RightFront', [(0.16, -0.205, 1.02), (0.27, -0.145, 1.04), (0.25, -0.125, 1.48), (0.12, -0.175, 1.44)], mats['Shirt'], body, bulge=-0.048, folds=0.018)
        for z in (1.38, 1.27, 1.16, 1.05):
            ellipsoid('ShirtBrassButton', (0.17, -0.215, z), (0.018, 0.012, 0.021), mats['Brass'], body, segments=12, rings=8)
        # A properly layered tall collar and weighted cloak panels.
        cloth_patch('Cloak_CollarLeft', [(-0.28, 0.09, 1.43), (-0.06, -0.17, 1.48), (-0.19, 0.06, 1.93), (-0.39, 0.12, 1.82)], mats['Cape'], cape, bulge=0.07, thickness=0.04, folds=0.035)
        cloth_patch('Cloak_CollarRight', [(0.06, -0.17, 1.48), (0.28, 0.09, 1.43), (0.39, 0.12, 1.82), (0.19, 0.06, 1.93)], mats['Cape'], cape, bulge=0.07, thickness=0.04, folds=0.035)
        cloth_patch('Cloak_LeftFlowingTail', [(-0.29, 0.12, 1.50), (-0.04, 0.18, 1.48), (-0.12, 0.34, 0.15), (-0.65, 0.27, 0.26)], mats['Cape'], cape, bulge=0.10, thickness=0.05, steps=12, folds=0.10)
        cloth_patch('Cloak_RightFlowingTail', [(0.04, 0.18, 1.48), (0.29, 0.12, 1.50), (0.65, 0.27, 0.26), (0.12, 0.34, 0.15)], mats['Cape'], cape, bulge=0.10, thickness=0.05, steps=12, folds=0.085)

    # Articulated limbs are tapered lofts, with five modeled fingers per hand.
    if variant == 'luffy':
        organic_loft('Left_RedSleeve', [((-0.34, 0, 1.47), 0.145, 0.135), ((-0.43, -0.03, 1.65), 0.12, 0.115), ((-0.38, -0.09, 1.84), 0.092, 0.085)], mats['Fabric'], left_arm, sides=18)
        organic_loft('Left_Forearm', [((-0.38, -0.09, 1.83), 0.092, 0.085), ((-0.33, -0.12, 1.96), 0.082, 0.078), ((-0.27, -0.14, 2.02), 0.064, 0.06)], mats['Skin'], left_arm, sides=18)
        add_hand('Luffy_LeftHand', (-0.27, -0.14, 2.02), -1, mats['Skin'], left_arm, raised=True)
        organic_loft('Right_RedSleeve', [((0.34, 0, 1.47), 0.14, 0.13), ((0.43, -0.025, 1.30), 0.115, 0.105), ((0.50, -0.08, 1.13), 0.09, 0.082)], mats['Fabric'], right_arm, sides=18)
        organic_loft('Right_Forearm', [((0.50, -0.08, 1.14), 0.09, 0.082), ((0.53, -0.12, 1.02), 0.078, 0.07), ((0.54, -0.15, 0.94), 0.06, 0.055)], mats['Skin'], right_arm, sides=18)
        add_hand('Luffy_RightHand', (0.54, -0.15, 0.94), 1, mats['Skin'], right_arm)
    else:
        # Shanks' left arm is absent below the shoulder; his right hand reaches the saber.
        organic_loft('Shanks_RightWhiteSleeve', [((0.34, 0, 1.47), 0.145, 0.13), ((0.45, -0.02, 1.30), 0.12, 0.105), ((0.52, -0.08, 1.13), 0.09, 0.078), ((0.53, -0.14, 1.03), 0.07, 0.06)], mats['Shirt'], right_arm, sides=18)
        add_hand('Shanks_SaberHand', (0.53, -0.14, 1.03), 1, mats['Skin'], right_arm)
        # Keep a left shoulder silhouette under the cape without a forearm/hand.
        organic_loft('Shanks_LeftShoulder', [((-0.25, 0, 1.47), 0.12, 0.11), ((-0.37, -0.01, 1.43), 0.075, 0.07), ((-0.405, -0.01, 1.40), 0.008, 0.008)], mats['Shirt'], left_arm, sides=16)

    # Clothing trousers/shorts, calves, ankles, five toes and sandal straps.
    for side, leg in ((-1, left_leg), (1, right_leg)):
        x = side * 0.16
        if variant == 'luffy':
            organic_loft('Blue_RolledShorts', [((x, 0, 0.91), 0.155, 0.16), ((x, -0.01, 0.77), 0.17, 0.17), ((x + side * 0.015, -0.025, 0.58), 0.145, 0.15)], mats['Pants'], leg, sides=20)
            annular_band('Shorts_FleeceCuff', (x + side * 0.015, -0.025), 0.58, (0.15, 0.155), (0.122, 0.127), 0.07, mats['Fur'], leg)
            organic_loft('Bare_Calf', [((x + side * 0.015, -0.02, 0.55), 0.11, 0.115), ((x + side * 0.018, -0.025, 0.38), 0.10, 0.105), ((x + side * 0.02, -0.045, 0.18), 0.075, 0.075)], mats['Skin'], leg, sides=18)
        else:
            organic_loft('Brown_TailoredTrousers', [((x, 0, 0.92), 0.17, 0.17), ((x + side * 0.01, 0, 0.73), 0.16, 0.16), ((x + side * 0.01, -0.02, 0.49), 0.13, 0.14), ((x + side * 0.015, -0.04, 0.25), 0.10, 0.11)], mats['Pants'], leg, sides=20)
            annular_band('Trousers_Cuff', (x + side * 0.015, -0.04), 0.25, (0.105, 0.115), (0.078, 0.085), 0.055, mats['Accent'], leg)
        organic_loft('Ankle', [((x, -0.05, 0.20), 0.078, 0.075), ((x, -0.08, 0.14), 0.082, 0.075)], mats['Skin'], leg, sides=16)
        add_sandal('Sandal', side, leg, mats)

    # The head and hair use a tapered facial loft and individual swept locks.
    add_face('Hero', head, mats, variant)
    add_hair(head, mats, variant)
    if variant == 'luffy':
        annular_band('StrawHat_WovenBrim', (0, 0), 2.015, (0.53, 0.43), (0.24, 0.20), 0.055, mats['Canvas'], head, wave=0.024)
        organic_loft('StrawHat_Crown', [((0, 0.005, 2.02), 0.25, 0.21), ((0, 0.008, 2.12), 0.255, 0.215), ((0, 0.012, 2.29), 0.20, 0.17)], mats['Canvas'], head, sides=28, samples=6, subsurf=2)
        annular_band('StrawHat_RedRibbon', (0, 0), 2.105, (0.258, 0.218), (0.239, 0.199), 0.06, mats['Fabric'], head)

    # Scarf and backpack hooks remain independently animated and toggleable.
    if variant == 'luffy':
        cloth_patch('Sash_WindTail', [(0.14, 0.16, 1.05), (0.34, 0.15, 1.00), (0.66, 0.10, 0.72), (0.50, 0.08, 0.78)], mats['Accent'], scarf, bulge=-0.04, thickness=0.025)
    else:
        organic_loft('Hip_Scabbard', [((0.32, 0.22, 0.72), 0.055, 0.05), ((0.43, 0.20, 0.98), 0.05, 0.045), ((0.51, 0.18, 1.38), 0.038, 0.035)], mats['Leather'], body, sides=16)
        organic_loft('Hip_Saber_Hilt', [((0.50, 0.15, 1.27), 0.032, 0.03), ((0.54, 0.13, 1.43), 0.034, 0.03), ((0.57, 0.12, 1.54), 0.026, 0.024)], mats['Leather'], body, sides=12)
        organic_loft('Hip_Saber_Guard', [((0.42, 0.12, 1.40), 0.024, 0.02), ((0.54, 0.11, 1.42), 0.03, 0.022), ((0.65, 0.12, 1.40), 0.02, 0.018)], mats['Brass'], body, sides=10)
        cloth_patch('Belt_Sash', [(-0.25, 0.15, 0.94), (0.25, 0.15, 0.94), (0.24, 0.14, 1.04), (-0.24, 0.14, 1.04)], mats['Leather'], backpack, bulge=0.02, thickness=0.03)

    # Tool nodes keep runtime equipment swapping intact; each is a curved loft or authored surface.
    weapons = {}
    for weapon in ('pickaxe_stone', 'pickaxe_iron', 'spear', 'musket', 'sphere', 'mega_sphere'):
        weapons[weapon] = legacy.make_group('Weapon_' + weapon, right_arm, (0, 0, 0))
    for weapon in ('pickaxe_stone', 'pickaxe_iron'):
        mat = mats['Steel'] if weapon.endswith('iron') else mats['Brass']
        organic_loft('PickHandle', [((0.48, -0.32, 0.66), 0.032, 0.03), ((0.52, -0.32, 1.02), 0.028, 0.027), ((0.56, -0.32, 1.43), 0.022, 0.022)], mats['Leather'], weapons[weapon], sides=12)
        curved_blade('PickHead', [((0.34, -0.32, 1.34), 0.10, 0.025), ((0.52, -0.32, 1.39), 0.14, 0.03), ((0.72, -0.32, 1.31), 0.08, 0.02)], mat, weapons[weapon])
    if variant == 'shanks':
        add_saber(weapons['spear'], mats, variant)
    else:
        organic_loft('SpearShaft', [((0.50, -0.30, 0.58), 0.03, 0.03), ((0.50, -0.30, 1.18), 0.027, 0.027), ((0.50, -0.30, 1.82), 0.022, 0.022)], mats['Leather'], weapons['spear'], sides=12)
        curved_blade('SpearHead', [((0.50, -0.30, 1.72), 0.08, 0.02), ((0.50, -0.30, 1.92), 0.06, 0.015), ((0.50, -0.30, 2.12), 0.002, 0.002)], mats['Steel'], weapons['spear'])
    organic_loft('Musket_Stock', [((0.42, -0.30, 0.82), 0.07, 0.065), ((0.51, -0.30, 1.08), 0.055, 0.05), ((0.55, -0.30, 1.25), 0.04, 0.04)], mats['Leather'], weapons['musket'], sides=14)
    organic_loft('Musket_Barrel', [((0.55, -0.30, 1.13), 0.035, 0.035), ((0.55, -0.30, 1.43), 0.03, 0.03), ((0.55, -0.30, 1.72), 0.024, 0.024)], mats['Steel'], weapons['musket'], sides=12)
    ellipsoid('CaptureSphere', (0.50, -0.38, 1.02), (0.135, 0.135, 0.135), mats['Accent'], weapons['sphere'])
    ellipsoid('MegaCaptureSphere', (0.50, -0.38, 1.02), (0.15, 0.15, 0.15), mats['Steel'], weapons['mega_sphere'])
    for weapon, obj in weapons.items():
        obj.hide_viewport = weapon != 'pickaxe_stone'
        obj.hide_render = weapon != 'pickaxe_stone'

    armor_groups = {}
    for tier in (1, 2, 3):
        group = legacy.make_group(f'Armor_tier{tier}', root)
        armor_groups[tier] = group
        armor_mat = mats['Leather'] if tier == 1 else (mats['Steel'] if tier == 2 else mats['Brass'])
        for side in (-1, 1):
            cloth_patch('ArmorShoulder', [(side * 0.20, -0.10, 1.50), (side * 0.47, -0.04, 1.49), (side * 0.43, -0.02, 1.37), (side * 0.18, -0.08, 1.38)], armor_mat, group, bulge=-0.06, thickness=0.035)
        group.hide_viewport = group.hide_render = True

    glider = legacy.make_group('Glider', root, (0, 0, 0))
    cloth_patch('Glider_LeftCanvas', [(0, 0.32, 1.55), (-1.18, 0.36, 1.60), (-0.86, 0.34, 1.34), (0, 0.30, 1.42)], mats['Canvas'], glider, bulge=0.08, thickness=0.025)
    cloth_patch('Glider_RightCanvas', [(0, 0.32, 1.55), (1.18, 0.36, 1.60), (0.86, 0.34, 1.34), (0, 0.30, 1.42)], mats['Canvas'], glider, bulge=0.08, thickness=0.025)
    glider.hide_viewport = glider.hide_render = True
    muzzle = legacy.make_group('Muzzle', root, (0.55, -0.55, 1.28))

    # Small pose offsets break the mirrored toy stance while preserving the
    # existing clips' named control groups for runtime locomotion.
    left_leg.location.x -= 0.018
    left_leg.location.y -= 0.105
    right_leg.location.x += 0.018
    right_leg.location.y += 0.075
    left_leg.rotation_euler.z = -0.065
    right_leg.rotation_euler.z = 0.055
    left_leg.rotation_euler.y = -0.07
    right_leg.rotation_euler.y = 0.07
    body.rotation_euler.x = 0.035
    head.rotation_euler.z = 0.025 if variant == 'luffy' else -0.018
    root.scale.z = 1.16 if variant == 'shanks' else 1.04

    # Keep optional equipment as real animated parent nodes in glTF. Blender's
    # exporter drops unanimated empty collections, which used to leave their
    # child meshes permanently visible and made PlayerModel unable to toggle
    # weapons, armor, and the glider after load.
    head.scale = (0.84, 0.86, 0.80)
    body.scale.x = 1.025
    body.scale.z = 1.08
    left_leg.scale.z = right_leg.scale.z = 1.12
    animated = [
        root, body, head, left_arm, right_arm, left_leg, right_leg, scarf, cape, backpack, glider,
        *weapons.values(), *armor_groups.values()
    ]
    legacy.join_group_meshes(animated)
    # Single-part optional items bypass Blender's mesh join and otherwise keep
    # generic names that the Three.js equipment resolver cannot recognize.
    for weapon_group in weapons.values():
        for child in weapon_group.children:
            if child.type == 'MESH':
                child.name = f'{weapon_group.name}_Mesh'
    legacy.player_clip_poses(animated, variant)
    return root


def make_emberkit_materials():
    legacy.TEXTURE_SIZE = 512
    orange = legacy.color_from_hex('#f97316')
    cream = legacy.color_from_hex('#fef08a')
    dark = legacy.color_from_hex('#34202a')
    mats = {
        'Fur': legacy.make_material('Emberkit_Fur', orange, 0.84, detail_images=legacy.make_detail_images(13513, 'organic', orange)),
        'Cream': legacy.make_material('Emberkit_Cream', cream, 0.78, detail_images=legacy.make_detail_images(13517, 'organic', cream)),
        'Eye': legacy.make_material('Emberkit_Eye', dark, 0.2, 0.02),
        'White': legacy.make_material('Emberkit_Catchlight', (1.0, 0.96, 0.83), 0.18),
        'Ember': legacy.make_material('Emberkit_EmberGlow', legacy.color_from_hex('#ff4500'), 0.3, 0.0, emission=legacy.color_from_hex('#ff4500'))
    }
    bsdf = next(n for n in mats['Ember'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    strength = bsdf.inputs.get('Emission Strength')
    if strength:
        strength.default_value = 1.25
    return mats


def creature_clip_poses(groups):
    """Author quadruped motion clips with planted alternating foot timing."""
    clips = {
        'Idle': [1, 9, 17, 25, 33], 'Walk': [1, 5, 9, 13, 17],
        'Run': [1, 4, 7, 10, 13], 'Dash': [1, 3, 5, 7, 9],
        'Attack': [1, 3, 6, 9, 13], 'AttackBite': [1, 3, 6, 9, 13],
        'Kindling': [1, 6, 11, 16, 21],
        'Follow': [1, 5, 9, 13, 17], 'Hit': [1, 3, 6, 9, 13],
        'Exhausted': [1, 9, 17, 25, 33], 'HappyBond': [1, 4, 7, 10, 13]
    }
    leg_phase = {'LegFL': 0.0, 'LegFR': math.pi, 'LegBL': math.pi, 'LegBR': 0.0}
    for clip, frames in clips.items():
        for obj in groups:
            base_loc = obj.location.copy()
            base_rot = obj.rotation_euler.copy()
            animation = obj.animation_data_create()
            action = bpy.data.actions.new(f'{obj.name}_{clip}')
            animation.action = action
            for frame in frames:
                phase = math.tau * (frame - frames[0]) / max(1, frames[-1] - frames[0])
                s, c = math.sin(phase), math.cos(phase)
                loc = Vector((0, 0, 0))
                rot = [0.0, 0.0, 0.0]
                if clip in ('Walk', 'Run', 'Dash', 'Follow') and obj.name in leg_phase:
                    rate = 1.0 if clip in ('Walk', 'Follow') else 1.35
                    rot[0] = math.sin(phase * rate + leg_phase[obj.name]) * (0.34 if clip in ('Walk', 'Follow') else 0.52)
                elif clip == 'Idle':
                    if obj.name == 'Body': loc.z = 0.012 * s
                    if obj.name == 'Head': rot[2] = 0.045 * math.sin(phase * 0.5)
                    if obj.name == 'Tail': rot[2] = 0.16 * s
                elif clip in ('Walk', 'Run', 'Dash', 'Follow'):
                    if obj.name == 'Body':
                        loc.z = (0.02 if clip in ('Run', 'Dash') else 0.008) * (1.0 - c)
                        rot[0] = 0.035 if clip == 'Dash' else 0.012 * s
                    elif obj.name == 'Head': rot[0] = -0.035 * s
                    elif obj.name == 'Tail': rot[2] = 0.2 * s
                elif clip in ('Attack', 'AttackBite'):
                    hit = max(0.0, math.sin(phase))
                    if obj.name == 'Body': loc.y = -0.12 * hit; rot[0] = -0.09 * hit
                    elif obj.name == 'Head': rot[0] = 0.42 * hit
                    elif obj.name == 'Tail': rot[2] = -0.18 * hit
                elif clip == 'Kindling':
                    if obj.name == 'Head': rot[0] = 0.16 * max(0.0, s)
                    if obj.name == 'Tail': rot[2] = 0.28 * s
                    if obj.name == 'Body': loc.z = 0.016 * max(0.0, s)
                elif clip == 'Hit':
                    if obj.name == 'Body': rot[2] = 0.18 * s; loc.x = -0.045 * abs(s)
                    if obj.name == 'Head': rot[2] = -0.12 * s
                    if obj.name == 'Tail': rot[2] = -0.25 * s
                elif clip == 'Exhausted':
                    if obj.name == 'Body': loc.z = -0.06 * abs(s); rot[0] = 0.05
                    if obj.name == 'Head': rot[0] = 0.18 + 0.025 * s
                    if obj.name == 'Tail': rot[2] = -0.10 + 0.035 * s
                elif clip == 'HappyBond':
                    if obj.name == 'Body': loc.z = 0.07 * max(0.0, s)
                    if obj.name == 'Head': rot[2] = 0.06 * s
                    if obj.name == 'Tail': rot[2] = 0.32 * s
                    if obj.name in leg_phase: rot[0] = 0.12 * max(0.0, s + leg_phase[obj.name] / math.pi - 1.0)
                obj.location = base_loc + loc
                obj.rotation_euler = (base_rot.x + rot[0], base_rot.y + rot[1], base_rot.z + rot[2])
                obj.keyframe_insert(data_path='location', frame=frame, group='Creature Motion')
                obj.keyframe_insert(data_path='rotation_euler', frame=frame, group='Creature Motion')
            animation.action = None
            track = animation.nla_tracks.new(); track.name = clip
            strip = track.strips.new(clip, 1, action); strip.name = clip
            strip.action_frame_start = frames[0]; strip.action_frame_end = frames[-1]
            strip.frame_start = 1; strip.frame_end = frames[-1]; strip.blend_type = 'REPLACE'
            obj.location = base_loc; obj.rotation_euler = base_rot


def build_emberkit():
    """High-readability four-legged Fire starter with a single ember plume tail."""
    legacy.clear_scene()
    mats = make_emberkit_materials()
    root = legacy.make_group('EmberkitRoot')
    body = legacy.make_group('Body', root, (0, 0.02, 0.52))
    head = legacy.make_group('Head', root, (0, -0.36, 0.68))
    tail = legacy.make_group('Tail', root, (0, 0.32, 0.54))
    legs = []

    organic_loft('Emberkit_Body', [
        ((0, 0.39, 0.52), 0.13, 0.10), ((0, 0.20, 0.53), 0.205, 0.145),
        ((0, -0.02, 0.55), 0.235, 0.16), ((0, -0.22, 0.60), 0.18, 0.145),
        ((0, -0.34, 0.64), 0.105, 0.095)
    ], mats['Fur'], body, sides=24, samples=6, subsurf=2)
    ellipsoid('Emberkit_BellyMark', (0, -0.20, 0.48), (0.115, 0.065, 0.15), mats['Cream'], body)

    organic_loft('Emberkit_Head', [
        ((0, -0.26, 0.65), 0.13, 0.14), ((0, -0.39, 0.69), 0.19, 0.17),
        ((0, -0.52, 0.68), 0.17, 0.145), ((0, -0.61, 0.61), 0.105, 0.09),
        ((0, -0.65, 0.57), 0.045, 0.05)
    ], mats['Fur'], head, sides=24, samples=6, subsurf=2)
    ellipsoid('Emberkit_Muzzle', (0, -0.64, 0.565), (0.095, 0.075, 0.058), mats['Cream'], head)
    ellipsoid('Emberkit_Nose', (0, -0.704, 0.585), (0.028, 0.018, 0.021), mats['Eye'], head, segments=16, rings=10)
    for side in (-1, 1):
        # The original eye centers sat behind the muzzle-side surface of the
        # head loft and disappeared in real-time views. Move the iris cluster
        # forward onto the visible face plane.
        ellipsoid('Emberkit_EyeWhite', (side * 0.095, -0.646, 0.718), (0.035, 0.024, 0.039), mats['White'], head, segments=20, rings=12)
        ellipsoid('Emberkit_Eye', (side * 0.095, -0.666, 0.718), (0.019, 0.012, 0.027), mats['Eye'], head, segments=16, rings=10)
        ellipsoid('Emberkit_Catchlight', (side * 0.089, -0.678, 0.732), (0.006, 0.005, 0.008), mats['White'], head, segments=12, rings=8)
        organic_loft('Emberkit_FlameEar', [
            ((side * 0.12, -0.39, 0.79), 0.085, 0.075),
            ((side * 0.17, -0.43, 0.90), 0.062, 0.052),
            ((side * 0.135, -0.48, 1.00), 0.032, 0.028),
            ((side * 0.095, -0.50, 0.94), 0.003, 0.003)
        ], mats['Ember'], head, sides=14, samples=5, subsurf=1)
        # Fine warm markings sit on the fur surface and stay cheap in the GLB.
        organic_loft('Emberkit_CheekMark', [
            ((side * 0.16, -0.62, 0.65), 0.006, 0.004),
            ((side * 0.205, -0.60, 0.635), 0.009, 0.005),
            ((side * 0.16, -0.62, 0.62), 0.004, 0.003)
        ], mats['Ember'], head, sides=8, samples=4, subsurf=0)

    for side, fore_aft, label in ((-1, -1, 'FL'), (1, -1, 'FR'), (-1, 1, 'BL'), (1, 1, 'BR')):
        x, y = side * 0.16, fore_aft * 0.22
        leg = legacy.make_group('Leg' + label, root, (x, y, 0.47))
        organic_loft('Emberkit_Leg', [
            ((x, y, 0.49), 0.085, 0.074), ((x + side * 0.012, y - 0.018, 0.34), 0.072, 0.063),
            ((x + side * 0.008, y - 0.045, 0.20), 0.055, 0.052), ((x + side * 0.01, y - 0.09, 0.125), 0.042, 0.055)
        ], mats['Fur'], leg, sides=16, samples=5, subsurf=1)
        ellipsoid('Emberkit_Paw', (x + side * 0.01, y - 0.115, 0.105), (0.065, 0.085, 0.045), mats['Cream'], leg, segments=20, rings=12)
        legs.append(leg)

    organic_loft('Emberkit_Tail', [
        ((0, 0.28, 0.54), 0.085, 0.078), ((0.025, 0.48, 0.59), 0.075, 0.068),
        ((0.045, 0.63, 0.72), 0.068, 0.062), ((0.025, 0.76, 0.86), 0.055, 0.05)
    ], mats['Fur'], tail, sides=18, samples=5, subsurf=1)
    organic_loft('Emberkit_TailFlame', [
        ((0.025, 0.72, 0.82), 0.055, 0.052), ((0.00, 0.83, 0.91), 0.082, 0.062),
        ((-0.045, 0.91, 1.06), 0.055, 0.042), ((0.025, 0.88, 1.13), 0.002, 0.002)
    ], mats['Ember'], tail, sides=16, samples=5, subsurf=1)

    animated = [root, body, head, tail, *legs]
    legacy.join_group_meshes(animated)
    creature_clip_poses(animated)
    return root


def render_preview(path, variant, target_z=1.12):
    scene = bpy.context.scene
    engine_items = [item.identifier for item in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    scene.render.engine = next(name for name in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES') if name in engine_items)
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = str(path)
    scene.world.color = (0.018, 0.026, 0.045)
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    # Remove runtime-switched gear from the studio render. The GLB has already
    # been exported and keeps the named nodes PlayerModel needs for equipment.
    remove_roots = {'Glider', 'Armor_tier1', 'Armor_tier2', 'Armor_tier3'}
    remove_roots.update(name for name in (obj.name for obj in scene.objects) if name.startswith('Weapon_') and not (variant == 'shanks' and name == 'Weapon_spear'))
    remove_objects = set()
    if variant == 'shanks':
        for obj in scene.objects:
            if obj.name == 'Weapon_spear' or obj.name.startswith('Gryphon_') or obj.name.startswith('Saber'):
                obj.hide_render = False
    for obj in list(scene.objects):
        if obj.name in remove_roots:
            remove_objects.add(obj)
            remove_objects.update(obj.children_recursive)
    for obj in sorted(remove_objects, key=lambda o: len(o.children_recursive)):
        try:
            bpy.data.objects.remove(obj, do_unlink=True)
        except RuntimeError:
            pass
    bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, 0.035))
    floor = bpy.context.object
    floor.name = 'PreviewFloor'
    floor_mat = legacy.make_material('PreviewFloor', legacy.color_from_hex('#111a28'), 0.88)
    floor.data.materials.append(floor_mat)
    bpy.ops.object.camera_add(location=(2.2, -5.4, 2.25))
    camera = bpy.context.object
    camera.name = 'PreviewCamera'
    camera.data.lens = 55
    camera.rotation_euler = (Vector((0, 0, target_z)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = camera
    for name, loc, power, size, color in (
        ('Key', (-3.5, -4.0, 5.0), 340, 4.0, (1.0, 0.79, 0.62)),
        ('Fill', (4.0, -2.0, 2.7), 140, 3.5, (0.54, 0.72, 1.0)),
        ('Rim', (-2.0, 2.8, 3.2), 280, 2.8, (0.34, 0.58, 1.0))
    ):
        bpy.ops.object.light_add(type='AREA', location=loc)
        light = bpy.context.object
        light.name = name
        light.data.energy = power
        light.data.shape = 'DISK'
        light.data.size = size
        light.data.color = color
        light.rotation_euler = (Vector((0, 0, 1.1)) - light.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'AgX'
    bpy.ops.render.render(write_still=True)
    # Preview-only objects are removed before the authoring scene is saved.
    bpy.data.objects.remove(camera, do_unlink=True)
    bpy.data.objects.remove(floor, do_unlink=True)
    for obj in list(scene.objects):
        if obj.name in {'Key', 'Fill', 'Rim'}:
            bpy.data.objects.remove(obj, do_unlink=True)


def main():
    AUTHORING.mkdir(parents=True, exist_ok=True)
    BACKUPS.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)
    (OUT / 'pals').mkdir(parents=True, exist_ok=True)
    for variant, filename in (('luffy', 'player.glb'), ('shanks', 'shanks.glb')):
        blend_path = AUTHORING / f'{variant}.blend'
        glb_path = OUT / filename
        for source, backup_name in ((blend_path, f'{variant}-before-organic-pass.blend'), (glb_path, f'{variant}-before-organic-pass.glb')):
            backup = BACKUPS / backup_name
            if source.exists() and not backup.exists():
                shutil.copy2(source, backup)
        build_hero(variant)
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
        legacy.export_glb(glb_path)
        preview_path = PREVIEW / f'{variant}.png'
        render_preview(preview_path, variant)
        print(f'BUILT {variant}: {OUT / filename} | {blend_path} | {preview_path}', flush=True)

    creature_blend = AUTHORING / 'emberkit.blend'
    creature_glb = OUT / 'pals' / 'emberkit.glb'
    for source, backup_name in (
        (creature_blend, 'emberkit-before-organic-pass.blend'),
        (creature_glb, 'emberkit-before-organic-pass.glb')
    ):
        backup = BACKUPS / backup_name
        if source.exists() and not backup.exists():
            shutil.copy2(source, backup)
    build_emberkit()
    bpy.ops.wm.save_as_mainfile(filepath=str(creature_blend))
    legacy.export_glb(creature_glb)
    preview_path = PREVIEW / 'emberkit.png'
    render_preview(preview_path, 'emberkit', target_z=0.58)
    print(f'BUILT emberkit: {creature_glb} | {creature_blend} | {preview_path}', flush=True)


if __name__ == '__main__':
    main()
