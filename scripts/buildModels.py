"""Build local, stylized PBR GLB models for PalCraft using Blender.

Run from the project root:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python scripts/buildModels.py -- --limit 4
Remove --limit 4 to build every Pal plus the player model.
"""

import bpy
import bmesh
import json
import math
import os
import random
import sys
from pathlib import Path
from mathutils import Euler, Matrix, Vector


ROOT_DIR = Path(__file__).resolve().parents[1]
DATA_PATH = ROOT_DIR / 'data' / 'pals.json'
OUTPUT_DIR = ROOT_DIR / 'public' / 'models'
TEXTURE_SIZE = 256
SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))


def args_after_separator():
    if '--' not in sys.argv:
        return []
    return sys.argv[sys.argv.index('--') + 1:]


def parse_args(values):
    out = {'limit': 0, 'skip_player': False, 'player_only': False}
    i = 0
    while i < len(values):
        if values[i] == '--limit' and i + 1 < len(values):
            out['limit'] = max(0, int(values[i + 1])); i += 2
        elif values[i] == '--skip-player':
            out['skip_player'] = True; i += 1
        elif values[i] == '--player-only':
            out['player_only'] = True; i += 1
        else:
            raise ValueError(f'Unknown argument: {values[i]}')
    return out


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.images, bpy.data.actions):
        for item in list(datablocks):
            if item.users == 0:
                datablocks.remove(item)


def color_from_hex(value):
    value = str(value or '#808080').lstrip('#')
    if len(value) != 6:
        value = '808080'
    return tuple(int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def make_detail_images(seed, style='organic', base_color=(1.0, 1.0, 1.0)):
    """Generate a seamless greyscale albedo and tangent normal map."""
    random.seed(seed)
    heights = [[0.0] * TEXTURE_SIZE for _ in range(TEXTURE_SIZE)]
    for y in range(TEXTURE_SIZE):
        for x in range(TEXTURE_SIZE):
            fine = style == 'fine_cloth'
            wave = math.sin(x * (0.22 if fine else 0.43) + math.sin(y * 0.18) * 0.8) * (0.018 if fine else 0.07)
            if style == 'scales':
                scale = math.sin((x + (TEXTURE_SIZE / 2 if (y // 8) % 2 else 0)) * math.pi / 8) * math.cos(y * math.pi / 8)
                wave += max(0.0, scale) * 0.055
            elif style == 'feather':
                wave += math.sin(x * 0.24 + y * 0.16) * 0.04
            elif fine:
                wave += math.sin(x * 0.075 + y * 0.025) * 0.010 + math.sin(y * 0.21) * 0.004
            elif style == 'stone':
                wave += math.sin(x * 0.11) * math.cos(y * 0.12) * 0.05
            else:
                wave += math.sin(x * 0.22) * math.sin(y * 0.17) * 0.035
            noise = 0.008 if fine else 0.03
            heights[y][x] = max(0.0, min(1.0, 0.5 + wave + (random.random() - 0.5) * noise))

    albedo = bpy.data.images.new(f'Detail_{seed}_Albedo', width=TEXTURE_SIZE, height=TEXTURE_SIZE, alpha=True)
    albedo_pixels = []
    for y in range(TEXTURE_SIZE):
        for x in range(TEXTURE_SIZE):
            h = heights[y][x]
            v = 0.78 + h * 0.36
            albedo_pixels.extend((min(1.0, base_color[0] * v), min(1.0, base_color[1] * v), min(1.0, base_color[2] * v), 1.0))
    albedo.pixels.foreach_set(albedo_pixels)
    albedo.pack()

    normal = bpy.data.images.new(f'Detail_{seed}_Normal', width=TEXTURE_SIZE, height=TEXTURE_SIZE, alpha=True)
    normal.colorspace_settings.name = 'Non-Color'
    normal_pixels = []
    for y in range(TEXTURE_SIZE):
        for x in range(TEXTURE_SIZE):
            dx = heights[y][(x + 1) % TEXTURE_SIZE] - heights[y][(x - 1) % TEXTURE_SIZE]
            dy = heights[(y + 1) % TEXTURE_SIZE][x] - heights[(y - 1) % TEXTURE_SIZE][x]
            nx, ny, nz = -dx * 0.8, -dy * 0.8, 1.0
            mag = math.sqrt(nx * nx + ny * ny + nz * nz)
            normal_pixels.extend((nx / mag * 0.5 + 0.5, ny / mag * 0.5 + 0.5, nz / mag * 0.5 + 0.5, 1.0))
    normal.pixels.foreach_set(normal_pixels)
    normal.pack()
    return albedo, normal


def make_material(name, color, roughness=0.72, metalness=0.0, emission=None, detail_images=None):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metalness
    if emission:
        socket = bsdf.inputs.get('Emission Color') or bsdf.inputs.get('Emission')
        if socket:
            socket.default_value = (*emission, 1.0)
        strength = bsdf.inputs.get('Emission Strength')
        if strength:
            strength.default_value = 0.35
    if detail_images:
        albedo, normal = detail_images
        tex = nodes.new('ShaderNodeTexImage'); tex.image = albedo; tex.label = 'Procedural surface grain'
        tex.location = (-520, 80); links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if emission:
            emission_socket = bsdf.inputs.get('Emission Color') or bsdf.inputs.get('Emission')
            if emission_socket:
                links.new(tex.outputs['Color'], emission_socket)
        normal_tex = nodes.new('ShaderNodeTexImage'); normal_tex.image = normal; normal_tex.label = 'Procedural micro normals'
        normal_tex.location = (-520, -180)
        normal_node = nodes.new('ShaderNodeNormalMap'); normal_node.location = (-230, -160)
        links.new(normal_tex.outputs['Color'], normal_node.inputs['Color'])
        links.new(normal_node.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


def make_group(name, parent=None, location=(0.0, 0.0, 0.0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.location = location
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj


def parent_preserve_world(obj, parent):
    bpy.context.view_layer.update()
    world = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_basis = parent.matrix_world.inverted() @ world


def add_rotation(base, offset):
    return (base.x + offset[0], base.y + offset[1], base.z + offset[2])


def add_sphere(name, location, scale, mat, group, ico=False, subdivisions=2):
    # Keep rounded anatomy smoothly shaded across the whole roster. The old
    # low-subdivision ico option made cores, cheeks, and armor read as cheap
    # faceted placeholders. A small deformation keeps large forms from looking
    # like identical mathematical balls while preserving clean silhouettes.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=24, radius=1.0, location=location)
    obj = bpy.context.object; obj.name = name; obj.scale = scale
    organic = any(key in name for key in ('Body', 'Skull', 'Leg', 'Paw', 'Muzzle', 'Shoulder', 'Cheek', 'Tail', 'Wing', 'Plate', 'Segment', 'Boulder', 'Thigh'))
    if organic:
        for vert in obj.data.vertices:
            x, y, z = vert.co
            vert.co.x *= 1.0 + 0.045 * z + 0.018 * y
            vert.co.y *= 1.0 + 0.035 * x
            vert.co.z += 0.018 * x * y
    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.data.materials.append(mat)
    parent_preserve_world(obj, group)
    return obj


def _assign_projected_uvs(mesh):
    """Give authored surface meshes a stable two-axis UV map when no sweep UV exists."""
    if not mesh.vertices:
        return
    coords = [vert.co for vert in mesh.vertices]
    mins = [min(point[axis] for point in coords) for axis in range(3)]
    maxs = [max(point[axis] for point in coords) for axis in range(3)]
    axes = sorted(range(3), key=lambda axis: maxs[axis] - mins[axis], reverse=True)[:2]
    ranges = [max(1e-6, maxs[axis] - mins[axis]) for axis in axes]
    if not mesh.uv_layers:
        mesh.uv_layers.new(name='UVMap')
    layer = mesh.uv_layers.active.data
    for loop in mesh.loops:
        point = coords[loop.vertex_index]
        layer[loop.index].uv = (
            (point[axes[0]] - mins[axes[0]]) / ranges[0],
            (point[axes[1]] - mins[axes[1]]) / ranges[1]
        )


def _assign_ring_uvs(mesh, sides, rings):
    """Map a loft's circumference and length without stretching textures across its caps."""
    if not mesh.uv_layers:
        mesh.uv_layers.new(name='UVMap')
    layer = mesh.uv_layers.active.data
    ring_vertices = sides * rings
    for polygon in mesh.polygons:
        vertex_ids = [mesh.loops[index].vertex_index for index in polygon.loop_indices]
        side_ids = [vertex_id % sides for vertex_id in vertex_ids if vertex_id < ring_vertices]
        crosses_seam = 0 in side_ids and sides - 1 in side_ids
        for loop_index, vertex_id in zip(polygon.loop_indices, vertex_ids):
            if vertex_id < ring_vertices:
                ring, side = divmod(vertex_id, sides)
                u = 1.0 if crosses_seam and side == 0 else side / sides
                v = ring / max(1, rings - 1)
            else:
                ring = 0 if vertex_id == ring_vertices else rings - 1
                u, v = 0.5, ring / max(1, rings - 1)
            layer[loop_index].uv = (u, v)


def add_swept_form(name, start, end, radius_start, radius_end, mat, group, sides=18):
    """Create a rounded, gently tapered quad sweep along an arbitrary axis."""
    start, end = Vector(start), Vector(end)
    axis = end - start
    if axis.length < 1e-5:
        return add_sphere(name, tuple(start), (radius_start,) * 3, mat, group)
    tangent = axis.normalized()
    reference = Vector((0, 1, 0)) if abs(tangent.dot(Vector((0, 1, 0)))) < 0.92 else Vector((1, 0, 0))
    u = tangent.cross(reference).normalized()
    v = tangent.cross(u).normalized()
    profile = ((0.0, 0.64), (0.055, 0.92), (0.18, 1.025), (0.5, 1.0), (0.82, 1.025), (0.945, 0.92), (1.0, 0.64))
    vertices, faces = [], []
    for t, soft_edge in profile:
        center = start.lerp(end, t)
        radius = max(0.002, (radius_start * (1.0 - t) + radius_end * t) * soft_edge)
        for side in range(sides):
            angle = math.tau * side / sides
            point = center + u * (radius * math.cos(angle)) + v * (radius * math.sin(angle))
            vertices.append(tuple(point))
    for ring in range(len(profile) - 1):
        for side in range(sides):
            a = ring * sides + side
            b = ring * sides + (side + 1) % sides
            c = (ring + 1) * sides + (side + 1) % sides
            d = (ring + 1) * sides + side
            faces.append((a, b, c, d))
    vertices.extend((tuple(start), tuple(end)))
    start_cap, end_cap = len(vertices) - 2, len(vertices) - 1
    for side in range(sides):
        nxt = (side + 1) % sides
        faces.append((start_cap, nxt, side))
        last = (len(profile) - 1) * sides
        faces.append((end_cap, last + side, last + nxt))
    mesh = bpy.data.meshes.new(f'{name}_OrganicSweep')
    mesh.from_pydata(vertices, [], faces); mesh.update()
    _recalc_mesh_normals(mesh)
    _assign_ring_uvs(mesh, sides, len(profile))
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    parent_preserve_world(obj, group)
    return obj


def _catmull(a, b, c, d, t):
    return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)


def add_organic_loft(name, stations, mat, group, sides=24, samples=5):
    """Build a smooth, non-spherical body volume from editable profile stations."""
    points = [(Vector(position), float(rx), float(ry)) for position, rx, ry in stations]
    rings = []
    for index in range(len(points) - 1):
        p0, p1, p2, p3 = points[max(0, index - 1)], points[index], points[index + 1], points[min(len(points) - 1, index + 2)]
        for step in range(samples):
            t = step / samples
            rings.append((_catmull(p0[0], p1[0], p2[0], p3[0], t), _catmull(p0[1], p1[1], p2[1], p3[1], t), _catmull(p0[2], p1[2], p2[2], p3[2], t)))
    rings.append(points[-1])
    vertices, faces = [], []
    for index, (center, rx, ry) in enumerate(rings):
        tangent = rings[min(index + 1, len(rings) - 1)][0] - rings[max(0, index - 1)][0]
        if tangent.length < 1e-6:
            tangent = Vector((0, 0, 1))
        else:
            tangent.normalize()
        reference = Vector((0, 1, 0)) if abs(tangent.dot(Vector((0, 1, 0)))) < 0.92 else Vector((1, 0, 0))
        u = tangent.cross(reference).normalized(); v = tangent.cross(u).normalized()
        for side in range(sides):
            angle = math.tau * side / sides
            vertices.append(tuple(center + u * (rx * math.cos(angle)) + v * (ry * math.sin(angle))))
    for ring in range(len(rings) - 1):
        for side in range(sides):
            a = ring * sides + side
            b = ring * sides + (side + 1) % sides
            c = (ring + 1) * sides + (side + 1) % sides
            d = (ring + 1) * sides + side
            # Ring frames are right handed (u x v = tangent); preserve
            # outward side normals across the loft.
            faces.append((a, b, c, d))
    vertices.extend((tuple(rings[0][0]), tuple(rings[-1][0])))
    cap0, cap1 = len(vertices) - 2, len(vertices) - 1
    for side in range(sides):
        faces.append((cap0, (side + 1) % sides, side))
        last = (len(rings) - 1) * sides
        faces.append((cap1, last + side, last + (side + 1) % sides))
    mesh = bpy.data.meshes.new(f'{name}_ProfileMesh')
    mesh.from_pydata(vertices, [], faces); mesh.update()
    _recalc_mesh_normals(mesh)
    _assign_ring_uvs(mesh, sides, len(rings))
    obj = bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    parent_preserve_world(obj, group)
    return obj


def _recalc_mesh_normals(mesh):
    """Normalize generated mesh winding before smooth shading/export."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    if bm.faces:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True


def add_cylinder(name, location, radius, depth, mat, group, vertices=12, rotation=(0.0, 0.0, 0.0), radius2=None):
    axis = Euler(rotation, 'XYZ').to_matrix() @ Vector((0, 0, 1))
    center = Vector(location)
    return add_swept_form(name, center - axis * depth * 0.5, center + axis * depth * 0.5,
                          radius, radius if radius2 is None else radius2, mat, group, sides=max(16, vertices * 2))


def add_between(name, a, b, radius, mat, group, vertices=10):
    start, end = Vector(a), Vector(b)
    return add_swept_form(name, start, end, radius, radius * 0.88, mat, group, sides=max(16, vertices * 2))


def add_torus(name, location, major_radius, minor_radius, mat, group, major_segments=24, minor_segments=8):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=major_segments, minor_segments=minor_segments,
        major_radius=major_radius, minor_radius=minor_radius, location=location
    )
    obj = bpy.context.object; obj.name = name; obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    parent_preserve_world(obj, group)
    return obj


def add_panel(name, vertices, mat, group):
    mesh = bpy.data.meshes.new(f'{name}_Geometry')
    mesh.from_pydata(vertices, [], [tuple(range(len(vertices)))])
    mesh.materials.append(mat)
    mesh.update()
    _assign_projected_uvs(mesh)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    parent_preserve_world(obj, group)
    return obj


def join_group_meshes(groups):
    """Reduce each animated group to one multi-material mesh node."""
    for group in groups:
        meshes = [child for child in group.children if child.type == 'MESH']
        if len(meshes) < 2:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        for obj in meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.join()
        joined = bpy.context.view_layer.objects.active
        joined.name = f'{group.name}_Mesh'


def add_eye_pair(head_group, dark, iris, shine, z=1.22, forward=-0.24, spread=0.19, size=0.10):
    for side in (-1, 1):
        add_sphere('EyeSocket', (side * spread, forward - 0.01, z), (size * 1.10, size * 0.54, size * 0.92), dark, head_group)
        add_sphere('Iris', (side * spread, forward - 0.065, z), (size * 0.62, size * 0.40, size * 0.62), iris, head_group)
        add_sphere('Pupil', (side * spread, forward - 0.092, z), (size * 0.27, size * 0.26, size * 0.34), dark, head_group)
        add_sphere('EyeGlint', (side * spread - 0.014, forward - 0.12, z + 0.022), (size * 0.13, size * 0.10, size * 0.13), shine, head_group)


def create_pal_groups(root, arch):
    groups = {'Root': root, 'Body': make_group('Body', root)}
    groups['Head'] = make_group('Head', root, (0.0, -0.65 if arch.startswith('quadruped') or arch == 'serpent' else -0.14, 1.14 if arch != 'floating' else 1.45))
    for key in ('LegFrontL', 'LegFrontR', 'LegBackL', 'LegBackR', 'WingL', 'WingR', 'Tail'):
        groups[key] = make_group(key, root)
    return groups


def add_horns_and_face(head, mats, tier, seed, arch, head_y, head_z):
    add_eye_pair(head, mats['dark'], mats['iris'], mats['shine'], z=head_z + 0.02, forward=head_y - 0.40, spread=0.16 if arch != 'golem' else 0.20, size=0.080 if arch != 'golem' else 0.088)
    rng = random.Random(seed * 91 + 7)
    if arch == 'avian':
        add_cylinder('Beak', (0.0, head_y - 0.46, head_z - 0.12), 0.18, 0.42, mats['accent'], head, vertices=7, rotation=(math.pi / 2, 0.0, 0.0), radius2=0.015)
    for side in (-1, 1):
        if arch != 'avian':
            horn_height = 0.32 + min(tier, 6) * 0.055
            add_cylinder('CrestHorn', (side * (0.20 + rng.random() * 0.04), head_y + 0.04, head_z + 0.36 + horn_height * 0.35), 0.13, horn_height, mats['accent'] if tier >= 3 else mats['secondary'], head, vertices=8, rotation=(0.20, side * -0.16, side * 0.12), radius2=0.015)
            add_sphere('CheekPlate', (side * 0.31, head_y - 0.10, head_z - 0.16), (0.13, 0.18, 0.15), mats['secondary'], head, ico=tier >= 4, subdivisions=1)


def build_pal(pal):
    clear_scene()
    seed = int(pal.get('id', 1))
    arch = pal.get('bodyArchetype', 'quadruped')
    tier = int(pal.get('tier', 1))
    scale = float(pal.get('scale', 1.0))
    primary = color_from_hex(pal.get('palette', {}).get('primary'))
    secondary = color_from_hex(pal.get('palette', {}).get('secondary'))
    accent = color_from_hex(pal.get('palette', {}).get('accent'))
    texture_style = 'scales' if tier >= 3 else ('stone' if arch == 'golem' else ('feather' if arch == 'avian' else 'organic'))
    details_primary = make_detail_images(seed, texture_style, primary)
    details_secondary = make_detail_images(seed + 101, texture_style, secondary)
    details_accent = make_detail_images(seed + 203, texture_style, accent)
    root = make_group('PalRoot')
    mats = {
        'primary': make_material('PrimarySkin', primary, 0.72, 0.03, detail_images=details_primary),
        'secondary': make_material('SecondarySkin', secondary, 0.68, 0.07, detail_images=details_secondary),
        'accent': make_material('ElementalAccent', accent, 0.32, 0.24, emission=accent, detail_images=details_accent),
        'dark': make_material('EyeDark', (0.035, 0.045, 0.065), 0.28, 0.06),
        'iris': make_material('Iris', accent, 0.22, 0.15, emission=accent),
        'shine': make_material('EyeHighlight', (0.96, 0.99, 1.0), 0.16, 0.0, emission=(0.7, 0.8, 1.0))
    }
    g = create_pal_groups(root, arch)
    heavy = arch in ('quadruped-heavy', 'golem')
    body_mat = mats['primary']
    body_size = (0.68, 0.90 if heavy else 0.78, 0.62 if heavy else 0.54)
    if arch == 'serpent':
        body_size = (0.46, 1.02, 0.50)
    if arch == 'floating':
        body_size = (0.61, 0.65, 0.66)
    if arch == 'avian':
        body_size = (0.55, 0.70, 0.62)
    morph = random.Random(seed * 37 + 11)
    body_size = (
        body_size[0] * (0.88 + morph.random() * 0.24),
        body_size[1] * (0.88 + morph.random() * 0.24),
        body_size[2] * (0.90 + morph.random() * 0.20)
    )
    body_z = 0.85 if arch.startswith('quadruped') or arch == 'serpent' else (1.22 if arch == 'floating' else 1.02)
    if arch in ('quadruped', 'quadruped-heavy', 'serpent', 'avian'):
        body_stations = [
            ((0.0, 0.58, body_z - 0.10), body_size[2] * 0.48, body_size[0] * 0.50),
            ((0.0, 0.32, body_z), body_size[2] * 0.86, body_size[0] * 0.82),
            ((0.0, 0.00, body_z), body_size[2], body_size[0]),
            ((0.0, -0.30, body_z + 0.06), body_size[2] * 0.88, body_size[0] * 0.84),
            ((0.0, -0.50, body_z + 0.12), body_size[2] * 0.48, body_size[0] * 0.56)
        ]
    else:
        body_stations = [
            ((0, 0, 0.43), body_size[0] * 0.28, body_size[1] * 0.24),
            ((0, 0, 0.65), body_size[0] * 0.54, body_size[1] * 0.46),
            ((0, 0, body_z), body_size[0] * 0.80, body_size[1] * 0.72),
            ((0, 0, body_z + 0.23), body_size[0], body_size[1] * 0.76),
            ((0, 0, body_z + 0.43), body_size[0] * 0.82, body_size[1] * 0.60),
            ((0, 0, body_z + 0.62), body_size[0] * 0.44, body_size[1] * 0.36)
        ]
    add_organic_loft('BodyMass', body_stations, body_mat, g['Body'], sides=28, samples=6)

    # Distinct palettes and anatomy replace the old universal floating chest
    # plate/core pair that made the roster feel like paint-swapped toys.

    if arch == 'serpent':
        for i in range(6):
            y = 0.32 + i * 0.31; z = 0.82 - i * 0.045; r = max(0.16, 0.40 - i * 0.035)
            add_sphere('CoilSegment', (0.0, y, z), (r, 0.31, r * 0.86), mats['primary'] if i % 2 == 0 else mats['secondary'], g['Body'], ico=True, subdivisions=1)
            add_cylinder('BackSpine', (0.0, y, z + r * 0.7), 0.10, 0.28, mats['accent'] if i % 2 else mats['secondary'], g['Body'], vertices=7, radius2=0.01)
    elif arch == 'golem':
        for side in (-1, 1):
            add_sphere('ShoulderBoulder', (side * 0.55, -0.10, 1.12), (0.38, 0.38, 0.40), mats['secondary'], g['Body'], ico=True, subdivisions=1)
            add_sphere('KneeBoulder', (side * 0.39, -0.08, 0.36), (0.28, 0.30, 0.29), mats['accent'], g['Body'], ico=True, subdivisions=1)
    else:
        # Short dorsal ridges break up the broad back and give each species a custom crest line.
        for i in range(3 + min(tier, 3)):
            y = 0.30 + i * 0.16
            add_cylinder('DorsalCrest', (0.0, y, body_z + body_size[2] * 0.72), 0.11, 0.24 + tier * 0.025, mats['accent'] if i % 2 else mats['secondary'], g['Body'], vertices=7, rotation=(0.10, 0.0, 0.0), radius2=0.008)

    if arch in ('quadruped', 'quadruped-heavy', 'golem'):
        leg_w = 0.18 if heavy else 0.12
        positions = [(0.43, -0.55, 'LegFrontL'), (-0.43, -0.55, 'LegFrontR'), (0.43, 0.52, 'LegBackL'), (-0.43, 0.52, 'LegBackR')]
        for x, y, key in positions:
            group = g[key]
            leg_depth = 0.23 if heavy else 0.18
            add_organic_loft('UpperLeg', [
                ((x, y, 0.91), leg_w * 0.68, leg_depth * 0.68),
                ((x, y - 0.015, 0.70), leg_w, leg_depth),
                ((x, y - 0.035, 0.42), leg_w * 0.82, leg_depth * 0.80),
                ((x, y - 0.06, 0.19), leg_w * 0.48, leg_depth * 0.52)
            ], mats['secondary'], group, sides=18, samples=4)
            add_organic_loft('Paw', [
                ((x, y + 0.08, 0.145), 0.040, leg_w * 0.62),
                ((x, y - 0.015, 0.135), 0.072, leg_w * 1.08),
                ((x, y - 0.14, 0.12), 0.044, leg_w * 0.80),
                ((x, y - 0.18, 0.12), 0.006, leg_w * 0.18)
            ], mats['accent'], group, sides=18, samples=4)
            for claw in (-1, 1):
                add_cylinder('Claw', (x + claw * leg_w * 0.42, y - 0.245, 0.12), 0.030, 0.10, mats['dark'], group, vertices=7, rotation=(math.pi / 2, 0.0, 0.0), radius2=0.006)
    elif arch in ('biped', 'avian'):
        for x, key in [(-0.24, 'LegFrontL'), (0.24, 'LegFrontR')]:
            add_organic_loft('Thigh', [
                ((x, -0.02, 0.95), 0.14, 0.15), ((x, -0.025, 0.72), 0.20, 0.23),
                ((x, -0.04, 0.43), 0.15, 0.18), ((x, -0.08, 0.20), 0.07, 0.10)
            ], mats['secondary'], g[key], sides=18, samples=4)
            add_organic_loft('Foot', [
                ((x, -0.03, 0.16), 0.045, 0.13), ((x, -0.16, 0.15), 0.085, 0.20),
                ((x, -0.32, 0.12), 0.040, 0.15), ((x, -0.36, 0.12), 0.006, 0.04)
            ], mats['accent'], g[key], sides=18, samples=4)
        if arch == 'biped':
            for x, key in [(-0.62, 'WingL'), (0.62, 'WingR')]:
                add_between('ArmUpper', (x * 0.55, -0.13, 1.27), (x, -0.30, 0.91), 0.14, mats['secondary'], g[key])
                add_sphere('Palm', (x, -0.31, 0.88), (0.16, 0.13, 0.14), mats['accent'], g[key])
        else:
            for side, key in [(-1, 'WingL'), (1, 'WingR')]:
                add_sphere('WingShoulder', (side * 0.49, 0.03, 1.18), (0.38, 0.35, 0.20), mats['secondary'], g[key])
                add_sphere('WingFan', (side * 0.95, 0.02, 1.35), (0.58, 0.30, 0.17), mats['primary'], g[key])
                for feather in range(4):
                    add_sphere('FlightFeather', (side * (0.76 + feather * 0.16), -0.05, 1.18 - feather * 0.045), (0.26, 0.18, 0.095), mats['accent'] if feather == 0 else mats['secondary'], g[key])
    elif arch == 'floating':
        for side in (-1, 1):
            add_sphere('OrbitCrystal', (side * 0.92, 0.0, 1.46), (0.20, 0.22, 0.40), mats['accent'], g['Body'], ico=True, subdivisions=1)
            add_between('OrbitLink', (side * 0.54, 0.0, 1.34), (side * 0.79, 0.0, 1.43), 0.045, mats['secondary'], g['Body'], vertices=8)

    # Tail, fan or scythe based on the body archetype.
    if arch != 'golem':
        tail = g['Tail']
        tail_len = (1.0 if arch == 'serpent' else 0.72) * (0.88 + (seed % 7) * 0.035)
        add_between('TailStem', (0.0, 0.46, body_z - 0.08), (0.0, 0.46 + tail_len, body_z + 0.17), 0.12 if arch != 'serpent' else 0.18, mats['secondary'], tail)
        add_organic_loft('TailTip', [
            ((0.0, 0.40 + tail_len, body_z + 0.16), 0.10, 0.12),
            ((0.0, 0.51 + tail_len, body_z + 0.20), 0.18, 0.17),
            ((0.0, 0.66 + tail_len, body_z + 0.25), 0.09, 0.08),
            ((0.0, 0.72 + tail_len, body_z + 0.27), 0.003, 0.003)
        ], mats['accent'], tail, sides=18, samples=4)

    # Head group uses a pivot above the chest; species details are attached around it.
    head_z = 1.23 if arch.startswith('quadruped') or arch == 'serpent' else (1.68 if arch == 'floating' else 1.56)
    head_y = -0.73 if arch.startswith('quadruped') or arch == 'serpent' else -0.12
    head_y += (morph.random() - 0.5) * 0.12
    head_z += (morph.random() - 0.5) * 0.08
    head_scale = (0.40, 0.43, 0.38) if arch != 'golem' else (0.49, 0.44, 0.44)
    head_scale = tuple(component * (0.88 + morph.random() * 0.24) for component in head_scale)
    add_organic_loft('Skull', [
        ((0.0, head_y + 0.18, head_z - 0.04), head_scale[2] * 0.72, head_scale[0] * 0.72),
        ((0.0, head_y + 0.04, head_z), head_scale[2], head_scale[0]),
        ((0.0, head_y - 0.16, head_z - 0.015), head_scale[2] * 0.90, head_scale[0] * 0.92),
        ((0.0, head_y - 0.28, head_z - 0.07), head_scale[2] * 0.45, head_scale[0] * 0.52)
    ], mats['primary'] if arch != 'golem' else mats['secondary'], g['Head'], sides=24, samples=5)
    if arch != 'avian':
        add_sphere('Muzzle', (0.0, head_y - 0.33, head_z - 0.12), (0.24, 0.27, 0.19), mats['secondary'], g['Head'])
        add_sphere('Nose', (0.0, head_y - 0.55, head_z - 0.09), (0.08, 0.06, 0.055), mats['dark'], g['Head'])
    add_horns_and_face(g['Head'], mats, tier, seed, arch, head_y, head_z)
    for side in (-1, 1):
        add_organic_loft('Ear', [
            ((side * 0.25, head_y + 0.02, head_z + 0.16), 0.10, 0.08),
            ((side * 0.33, head_y - 0.01, head_z + 0.30), 0.13, 0.09),
            ((side * 0.38, head_y - 0.03, head_z + 0.45), 0.065, 0.045),
            ((side * 0.40, head_y - 0.04, head_z + 0.53), 0.003, 0.003)
        ], mats['secondary'], g['Head'], sides=14, samples=4)

    # Named starter species receive silhouettes that do not come from palette swaps.
    slug = str(pal.get('slug', '')).lower()
    if slug == 'woolip':
        for i in range(13):
            angle = (i / 13) * math.tau
            x = math.cos(angle) * 0.48
            y = 0.02 + math.sin(angle) * 0.52
            z = 0.86 + (0.05 if i % 2 else -0.04)
            add_sphere('WoolCurl', (x, y, z), (0.18, 0.22, 0.19), mats['secondary'] if i % 3 == 0 else mats['primary'], g['Body'], ico=True, subdivisions=1)
        for side in (-1, 1):
            add_cylinder('CurledHorn', (side * 0.23, -0.68, 1.57), 0.10, 0.42, mats['accent'], g['Head'], vertices=9, rotation=(0.35, side * -0.18, side * 0.15), radius2=0.01)
        add_sphere('ForeheadMark', (0, -1.0, 1.35), (0.10, 0.05, 0.13), mats['accent'], g['Head'], ico=True, subdivisions=1)
    elif slug == 'emberkit':
        # Swept flame mane and a layered ember tail create a readable fire silhouette.
        for i in range(5):
            x = (i - 2) * 0.20
            add_cylinder('FlameMane', (x, 0.18 + abs(i - 2) * 0.07, 1.49 - abs(i - 2) * 0.04), 0.12, 0.54 - abs(i - 2) * 0.06,
                         mats['accent'] if i % 2 == 0 else mats['secondary'], g['Body'], vertices=7,
                         rotation=(0.22, 0.0, (i - 2) * -0.18), radius2=0.012)
        for i in range(3):
            add_cylinder('TailFlame', ((i - 1) * 0.10, 1.12 + i * 0.06, body_z + 0.19 + i * 0.06), 0.15 - i * 0.025, 0.50 - i * 0.06,
                         mats['accent'], g['Tail'], vertices=7, rotation=(0.35, 0.0, (i - 1) * 0.2), radius2=0.008)
        for side in (-1, 1):
            add_sphere('EarFlare', (side * 0.34, -0.71, 1.62), (0.13, 0.18, 0.24), mats['accent'], g['Head'], ico=True, subdivisions=1)
    elif slug == 'pebblego':
        # Offset slate plates, a faceted brow, and knuckle stones distinguish the starter golem.
        for i in range(5):
            x = (i - 2) * 0.24
            add_sphere('SlateBackPlate', (x, 0.32 + (i % 2) * 0.10, 1.57 - abs(i - 2) * 0.07),
                       (0.20, 0.28, 0.31), mats['accent'] if i == 2 else mats['primary'], g['Body'], ico=True, subdivisions=1)
        for side in (-1, 1):
            add_sphere('KnuckleStone', (side * 0.89, -0.47, 0.83), (0.27, 0.26, 0.25), mats['accent'], g['Body'], ico=True, subdivisions=1)
            add_cylinder('CrownShard', (side * 0.24, -0.54, 1.97), 0.16, 0.48, mats['accent'], g['Head'], vertices=6,
                         rotation=(0.16, side * -0.30, side * 0.12), radius2=0.008)

    # Alpha and high-tier silhouettes gain layered shoulder plates and a crown.
    if tier >= 4 or pal.get('isAlphaBoss'):
        for side in (-1, 1):
            add_sphere('ShoulderArmor', (side * 0.62, -0.25, body_z + 0.22), (0.30, 0.34, 0.25), mats['accent'], g['Body'], ico=True, subdivisions=1)
            add_cylinder('ShoulderSpur', (side * 0.70, -0.22, body_z + 0.48), 0.12, 0.42, mats['accent'], g['Body'], vertices=7, rotation=(0.12, side * 0.35, 0.0), radius2=0.01)

    # Root scale is retained by the JS loader, so these assets stay normalized to a shared rig height.
    g['Root'].location = (0.0, 0.0, 0.0)
    animation_groups = list(g.values())
    join_group_meshes(animation_groups)
    make_pal_animations(animation_groups, arch)
    return root


def pose_for(name, clip, phase, arch):
    loc = (0.0, 0.0, 0.0)
    rot = (0.0, 0.0, 0.0)
    s = math.sin(phase)
    if clip == 'Idle':
        if name == 'Root': loc = (0.0, 0.0, 0.025 * (1.0 - math.cos(phase)) * 0.5)
        elif name == 'Body': rot = (0.018 * s, 0.0, 0.01 * s)
        elif name == 'Head': rot = (0.018 * math.sin(phase * 0.5), 0.0, 0.025 * s)
        elif name == 'Tail': rot = (0.0, 0.0, 0.10 * s)
        elif name.startswith('Wing'): rot = (0.0, 0.08 * s, 0.0)
    elif clip in ('Walk', 'Run'):
        amp = 0.42 if clip == 'Walk' else 0.75
        if name == 'Root': loc = (0.0, 0.0, (0.035 if clip == 'Walk' else 0.075) * (1.0 - math.cos(phase * 2.0)) * 0.5)
        elif name == 'Body': rot = (0.045 if clip == 'Run' else 0.025, 0.0, 0.035 * math.cos(phase))
        elif name == 'Head': rot = (-0.02, 0.0, 0.035 * math.sin(phase))
        elif name.startswith('LegFrontL') or name.startswith('LegBackR'): rot = (amp * s, 0.0, 0.0)
        elif name.startswith('LegFrontR') or name.startswith('LegBackL'): rot = (-amp * s, 0.0, 0.0)
        elif name == 'Tail': rot = (0.0, 0.0, 0.18 * math.sin(phase * 0.5))
        elif name.startswith('Wing'):
            rot = (0.0, (0.12 if arch == 'avian' else 0.0) + 0.16 * s, 0.0)
    elif clip == 'Fly':
        if name == 'Root': loc = (0.0, 0.0, 0.10 + 0.06 * math.sin(phase))
        elif name == 'Body': rot = (0.0, 0.0, 0.06 * math.sin(phase))
        elif name.startswith('WingL'): rot = (0.0, 0.68 * math.sin(phase), 0.0)
        elif name.startswith('WingR'): rot = (0.0, -0.68 * math.sin(phase), 0.0)
        elif name.startswith('LegFront') or name.startswith('LegBack'): rot = (0.35, 0.0, 0.0)
    elif clip in ('Attack', 'AttackBite', 'AttackSlam', 'AttackCast', 'AttackLunge'):
        lunge = max(0.0, math.sin(phase))
        strike = math.sin(phase * 0.5) ** 2
        if clip == 'AttackBite':
            if name == 'Root': loc = (0.0, -0.28 * lunge, 0.08 * lunge)
            elif name == 'Body': rot = (-0.22 * lunge, 0.0, 0.0)
            elif name == 'Head': rot = (0.58 * strike, 0.0, 0.04 * math.sin(phase))
            elif name.startswith('LegFrontL'): rot = (0.56 * lunge, 0.0, -0.12 * lunge)
            elif name.startswith('LegFrontR'): rot = (0.56 * lunge, 0.0, 0.12 * lunge)
            elif name == 'Tail': rot = (0.0, 0.0, -0.38 * lunge)
        elif clip == 'AttackSlam':
            if name == 'Root': loc = (0.0, -0.06 * lunge, 0.20 * strike)
            elif name == 'Body': rot = (-0.55 * lunge, 0.0, 0.0)
            elif name == 'Head': rot = (0.30 * lunge, 0.0, 0.0)
            elif name.startswith('WingL'): rot = (0.0, 1.22 * strike, -0.18 * strike)
            elif name.startswith('WingR'): rot = (0.0, -1.22 * strike, 0.18 * strike)
            elif name.startswith('LegFront'): rot = (0.38 * lunge, 0.0, 0.0)
        elif clip == 'AttackCast':
            if name == 'Root': loc = (0.0, 0.0, 0.16 * math.sin(phase))
            elif name == 'Body': rot = (0.08 * math.sin(phase), 0.0, 0.18 * math.sin(phase))
            elif name == 'Head': rot = (-0.18 * strike, 0.0, 0.0)
            elif name.startswith('WingL'): rot = (0.0, 1.12 * math.sin(phase), -0.20 * strike)
            elif name.startswith('WingR'): rot = (0.0, -1.12 * math.sin(phase), 0.20 * strike)
            elif name == 'Tail': rot = (0.0, 0.0, 0.25 * math.sin(phase))
        elif clip == 'AttackLunge':
            if name == 'Root': loc = (0.0, -0.34 * lunge, 0.06 * lunge)
            elif name == 'Body': rot = (-0.38 * lunge, 0.0, -0.18 * strike)
            elif name == 'Head': rot = (0.23 * lunge, 0.0, 0.12 * strike)
            elif name.startswith('WingL'): rot = (0.0, 0.95 * strike, 0.0)
            elif name.startswith('WingR'): rot = (0.0, -0.95 * strike, 0.0)
            elif name == 'Tail': rot = (0.0, 0.0, -0.28 * lunge)
        else:
            if name == 'Root': loc = (0.0, 0.0, 0.22 * lunge)
            elif name == 'Body': rot = (-0.32 * lunge, 0.0, 0.025 * math.sin(phase * 2.0))
            elif name == 'Head': rot = (0.25 * lunge, 0.0, 0.0)
            elif name.startswith('LegFrontL') or name.startswith('LegFrontR'): rot = (0.72 * lunge, 0.0, 0.0)
            elif name.startswith('WingL'): rot = (0.0, 0.82 * lunge, 0.0)
            elif name.startswith('WingR'): rot = (0.0, -0.82 * lunge, 0.0)
            elif name == 'Tail': rot = (0.0, 0.0, -0.2 * lunge)
    return loc, rot


def add_nla_clip(obj, clip, arch, frames):
    original_loc, original_rot = obj.location.copy(), obj.rotation_euler.copy()
    animation = obj.animation_data_create()
    action = bpy.data.actions.new(f'{obj.name}_{clip}')
    animation.action = action
    duration = frames[-1]
    for frame in frames:
        phase = 2.0 * math.pi * (frame - 1) / max(1, duration - 1)
        loc_offset, rot_offset = pose_for(obj.name, clip, phase, arch)
        obj.location = original_loc + Vector(loc_offset)
        obj.rotation_euler = add_rotation(original_rot, rot_offset)
        obj.keyframe_insert(data_path='location', frame=frame, group='Motion')
        obj.keyframe_insert(data_path='rotation_euler', frame=frame, group='Motion')
    animation.action = None
    track = animation.nla_tracks.new(); track.name = clip
    strip = track.strips.new(clip, 1, action); strip.name = clip
    strip.action_frame_start = frames[0]; strip.action_frame_end = frames[-1]
    strip.frame_start = 1; strip.frame_end = frames[-1]
    strip.blend_type = 'REPLACE'
    obj.location = original_loc; obj.rotation_euler = original_rot


def make_pal_animations(groups, arch):
    attack = 'AttackSlam' if arch in ('quadruped-heavy', 'golem') else ('AttackBite' if arch in ('quadruped', 'serpent') else ('AttackCast' if arch in ('avian', 'floating') else 'AttackLunge'))
    clips = [('Idle', [1, 13, 25, 37, 49]), ('Walk', [1, 7, 13, 19, 25]), ('Run', [1, 5, 9, 13, 17]), ('Attack', [1, 3, 5, 7, 9]), (attack, [1, 3, 5, 7, 9])]
    if arch in ('avian', 'floating'):
        clips.append(('Fly', [1, 7, 13, 19, 25]))
    for clip, frames in clips:
        for obj in groups:
            add_nla_clip(obj, clip, arch, frames)


def build_player(variant='luffy'):
    global TEXTURE_SIZE
    TEXTURE_SIZE = 512
    clear_scene()
    root = make_group('PlayerRoot')
    variant = 'shanks' if variant == 'shanks' else 'luffy'
    colors = {
        'luffy': {'Skin': '#efc5a0', 'Fabric': '#c43d32', 'Accent': '#e4b83f', 'Pants': '#2e5d9a', 'Leather': '#6c452c', 'Canvas': '#d6b767', 'Hair': '#191719', 'Shirt': '#efc5a0'},
        'shanks': {'Skin': '#efc5a0', 'Fabric': '#172b43', 'Accent': '#a44232', 'Pants': '#493a32', 'Leather': '#563522', 'Canvas': '#b79a68', 'Hair': '#a84338', 'Shirt': '#e9dfca'}
    }[variant]
    details = {
        name: make_detail_images(9173 + index * 13 + (701 if variant == 'shanks' else 0), 'fine_cloth', color_from_hex(color))
        if name in ('Fabric', 'Pants', 'Leather', 'Canvas', 'Shirt') else None
        for index, (name, color) in enumerate(colors.items())
    }
    mats = {
        'Skin': make_material('Skin', color_from_hex(colors['Skin']), 0.66, 0.0, detail_images=details['Skin']),
        'Fabric': make_material('Fabric', color_from_hex(colors['Fabric']), 0.82, 0.0, detail_images=details['Fabric']),
        'Accent': make_material('Accent', color_from_hex(colors['Accent']), 0.54, 0.04, detail_images=details['Accent']),
        'Pants': make_material('Pants', color_from_hex(colors['Pants']), 0.88, 0.0, detail_images=details['Pants']),
        'Leather': make_material('Leather', color_from_hex(colors['Leather']), 0.68, 0.05, detail_images=details['Leather']),
        'Canvas': make_material('Canvas', color_from_hex(colors['Canvas']), 0.88, 0.0, detail_images=details['Canvas']),
        'Shirt': make_material('Shirt', color_from_hex(colors['Shirt']), 0.90, 0.0, detail_images=details['Shirt']),
        'Brass': make_material('Brass', color_from_hex('#d9a84e'), 0.32, 0.78),
        'Steel': make_material('Steel', color_from_hex('#aab4c0'), 0.28, 0.82),
        'Crystal': make_material('Crystal', color_from_hex('#38bdf8'), 0.20, 0.38, emission=color_from_hex('#0284c7')),
        'Hair': make_material('Hair', color_from_hex(colors['Hair']), 0.78, 0.0, detail_images=details['Hair']),
        'Fur': make_material('ShortsHemFur', color_from_hex('#f4eee2'), 0.96, 0.0),
        'Dark': make_material('EyeDark', (0.025, 0.032, 0.045), 0.26, 0.0),
        'White': make_material('EyeWhite', (0.96, 0.98, 1.0), 0.18, 0.0, emission=(0.45, 0.52, 0.65))
    }
    body = make_group('Body', root, (0.0, 0.0, 0.94))
    head = make_group('Head', root, (0.0, -0.02, 1.46))
    arms = [make_group('ArmL', root, (-0.35, -0.02, 1.45)), make_group('ArmR', root, (0.35, -0.02, 1.45))]
    legs = [make_group('LegL', root, (-0.15, 0.0, 0.83)), make_group('LegR', root, (0.15, 0.0, 0.83))]
    scarf = make_group('Scarf', root)
    cape = make_group('Cape', root)
    backpack = make_group('Backpack', root)

    add_sphere('Pelvis', (0.0, 0.0, 0.88), (0.27, 0.22, 0.23), mats['Pants'], body)
    add_sphere('LongCoatTorso', (0.0, -0.02, 1.20), (0.38, 0.24, 0.48), mats['Fabric'], body)
    chest_mat = mats['Skin'] if variant == 'luffy' else mats['Shirt']
    add_sphere('OpenChest', (0.0, -0.238, 1.24), (0.155 if variant == 'luffy' else 0.16, 0.045, 0.245 if variant == 'luffy' else 0.28), chest_mat, body)
    if variant == 'luffy':
        for z in (1.22, 1.15):
            for side in (-1, 1):
                add_between('AbdominalDefinition', (side * 0.018, -0.289, z), (side * 0.105, -0.272, z - 0.012), 0.006, mats['Leather'], body, vertices=6)
        add_between('ChestScar', (-0.045, -0.295, 1.29), (0.025, -0.296, 1.23), 0.008, mats['Leather'], body, vertices=6)
        add_between('JacketFold', (-0.25, -0.19, 1.19), (-0.19, -0.22, 1.04), 0.012, mats['Accent'], body, vertices=6)
        add_between('JacketFold', (0.25, -0.19, 1.19), (0.19, -0.22, 1.04), 0.012, mats['Accent'], body, vertices=6)
        add_panel('LeftShortJacketTail', [(-0.22, 0.12, 1.43), (-0.37, 0.10, 1.32), (-0.29, 0.13, 0.88), (-0.10, 0.15, 0.94)], mats['Fabric'], cape)
        add_panel('RightShortJacketTail', [(0.18, 0.12, 1.42), (0.36, 0.10, 1.32), (0.30, 0.13, 0.88), (0.08, 0.15, 0.94)], mats['Fabric'], cape)
        add_sphere('YellowSash', (0.0, 0.0, 0.91), (0.34, 0.245, 0.105), mats['Accent'], body)
        add_panel('SashRibbon', [(0.19, -0.24, 0.97), (0.34, -0.21, 0.91), (0.62, -0.15, 0.62), (0.44, -0.16, 0.70)], mats['Accent'], body)
    else:
        add_panel('LeftCoatTail', [(-0.22, 0.12, 1.43), (-0.39, 0.10, 1.30), (-0.42, 0.13, 0.26), (-0.10, 0.15, 0.43)], mats['Fabric'], cape)
        add_panel('RightCoatTail', [(0.18, 0.12, 1.42), (0.38, 0.10, 1.32), (0.32, 0.13, 0.36), (0.08, 0.15, 0.44)], mats['Fabric'], cape)
        add_panel('CapeLeft', [(-0.25, 0.17, 1.53), (-0.02, 0.24, 1.48), (-0.08, 0.22, 0.22), (-0.54, 0.16, 0.30)], mats['Fabric'], cape)
        add_panel('CapeRight', [(0.02, 0.24, 1.48), (0.25, 0.17, 1.53), (0.54, 0.16, 0.30), (0.08, 0.22, 0.22)], mats['Fabric'], cape)
        add_panel('ShirtCollarLeft', [(-0.18, -0.25, 1.49), (0.0, -0.29, 1.35), (-0.04, -0.30, 1.24), (-0.22, -0.25, 1.39)], mats['Shirt'], body)
        add_panel('ShirtCollarRight', [(0.18, -0.25, 1.49), (0.0, -0.29, 1.35), (0.04, -0.30, 1.24), (0.22, -0.25, 1.39)], mats['Shirt'], body)
        add_between('ShirtFold', (-0.16, -0.295, 1.16), (-0.10, -0.298, 1.04), 0.012, mats['Canvas'], body, vertices=6)
        add_between('ShirtFold', (0.15, -0.295, 1.17), (0.09, -0.298, 1.07), 0.012, mats['Canvas'], body, vertices=6)
    add_panel('LeftCoatLapel', [(-0.27, -0.205, 1.54), (-0.05, -0.258, 1.36), (-0.13, -0.250, 1.08), (-0.32, -0.155, 1.28)], mats['Fabric'], body)
    add_panel('RightCoatLapel', [(0.27, -0.205, 1.54), (0.05, -0.258, 1.36), (0.13, -0.250, 1.08), (0.32, -0.155, 1.28)], mats['Fabric'], body)
    for button_z in (1.37, 1.22, 1.07):
        add_sphere('BrassCoatButton', (0.055, -0.305, button_z), (0.025, 0.018, 0.025), mats['Brass'], body)
    add_sphere('ChestClasp', (0.0, -0.31, 1.46), (0.07, 0.035, 0.08), mats['Brass'], body, ico=True, subdivisions=1)
    for side, group in zip((-1, 1), arms):
        sleeve_mat = mats['Fabric'] if variant == 'luffy' else mats['Shirt']
        forearm_mat = mats['Skin'] if variant == 'luffy' else mats['Shirt']
        add_between('UpperArm', (side * 0.36, -0.02, 1.39), (side * 0.42, -0.14, 1.12), 0.108, sleeve_mat, group)
        add_between('Forearm', (side * 0.42, -0.14, 1.12), (side * 0.45, -0.28, 0.96), 0.084, forearm_mat, group)
        add_torus('SleeveCuff', (side * 0.45, -0.28, 0.96), 0.083, 0.014, mats['Accent'] if variant == 'luffy' else mats['Canvas'], group, major_segments=16, minor_segments=6)
        add_sphere('Hand', (side * 0.45, -0.30, 0.94), (0.082, 0.09, 0.082), mats['Skin'], group)
    for side, group in zip((-1, 1), legs):
        add_sphere('Thigh', (side * 0.15, 0.0, 0.65), (0.16, 0.19, 0.30), mats['Pants'], group)
        if variant == 'luffy':
            # Luffy's reference outfit has exposed calves and a soft white
            # fleece edge at the bottom of the blue shorts.
            add_between('BareCalf', (side * 0.15, 0.0, 0.46), (side * 0.15, -0.015, 0.19), 0.106, mats['Skin'], group, vertices=14)
            add_torus('ShortsFurCuff', (side * 0.15, 0.0, 0.49), 0.145, 0.045, mats['Fur'], group)
        else:
            add_between('Shin', (side * 0.15, 0.0, 0.48), (side * 0.15, -0.015, 0.20), 0.115, mats['Pants'], group, vertices=12)
        add_sphere('Knee', (side * 0.15, -0.015, 0.48), (0.125, 0.14, 0.12), mats['Pants'], group)
        add_sphere('BareFoot', (side * 0.15, -0.12, 0.16), (0.145, 0.245, 0.075), mats['Skin'], group)
        add_sphere('SandalSole', (side * 0.15, -0.11, 0.085), (0.16, 0.26, 0.045), mats['Leather'], group)
        add_between('SandalStrap', (side * 0.15 - 0.11, -0.29, 0.20), (side * 0.15 + 0.11, -0.29, 0.20), 0.028, mats['Leather'], group, vertices=8)
    add_sphere('Face', (0.0, -0.09, 1.66), (0.215, 0.19, 0.245), mats['Skin'], head)
    add_sphere('Jaw', (0.0, -0.12, 1.51), (0.17, 0.15, 0.13), mats['Skin'], head)
    if variant == 'luffy':
        add_panel('LuffySmileMouth', [(-0.082, -0.291, 1.573), (0.082, -0.291, 1.573), (0.096, -0.288, 1.604), (-0.096, -0.288, 1.604)], mats['Dark'], head)
        add_panel('LuffySmileTeeth', [(-0.062, -0.297, 1.586), (0.062, -0.297, 1.586), (0.07, -0.294, 1.602), (-0.07, -0.294, 1.602)], mats['White'], head)
    for side in (-1, 1):
        add_sphere('Ear', (side * 0.205, -0.075, 1.66), (0.052, 0.045, 0.072), mats['Skin'], head)
    add_sphere('Nose', (0.0, -0.275, 1.655), (0.035, 0.045, 0.050), mats['Skin'], head)
    add_between('MouthLeft', (-0.075, -0.265, 1.585), (0.0, -0.280, 1.570), 0.009, mats['Dark'], head, vertices=6)
    add_between('MouthRight', (0.0, -0.280, 1.570), (0.075, -0.265, 1.585), 0.009, mats['Dark'], head, vertices=6)
    add_sphere('WindSweptHair', (0.0, -0.01, 1.87), (0.245, 0.23, 0.15), mats['Hair'], head)
    if variant == 'luffy':
        for side in (-1, 1):
            add_cylinder('WindHairLock', (side * 0.16, -0.14, 1.80), 0.058, 0.25, mats['Hair'], head, vertices=10,
                         rotation=(0.18, side * -0.10, side * 0.32), radius2=0.014)
            add_between('Brow', (side * 0.14, -0.287, 1.752), (side * 0.035, -0.299, 1.764), 0.014, mats['Hair'], head, vertices=6)
        for x, z, tilt in ((-0.18, 1.89, -0.38), (-0.11, 1.92, -0.22), (-0.025, 1.94, -0.06), (0.07, 1.92, 0.18), (0.15, 1.89, 0.36)):
            add_cylinder('SculptedHairFringe', (x, -0.17, z), 0.057, 0.20, mats['Hair'], head, vertices=10,
                         rotation=(0.22, tilt, tilt * 0.35), radius2=0.010)
    else:
        # Shanks has a swept part and short side locks. Keeping these broad and
        # close to the scalp avoids a spiky crown silhouette.
        for side, tilt in ((-1, -0.52), (1, 0.32)):
            add_cylinder('ShanksSideLock', (side * 0.17, -0.10, 1.79), 0.052, 0.22, mats['Hair'], head, vertices=12,
                         rotation=(0.12, side * -0.18, tilt), radius2=0.018)
        for x, z, tilt in ((-0.15, 1.88, -0.52), (-0.05, 1.91, -0.28), (0.06, 1.91, -0.04), (0.15, 1.88, 0.20)):
            add_cylinder('ShanksSweptFringe', (x, -0.145, z), 0.048, 0.16, mats['Hair'], head, vertices=12,
                         rotation=(0.20, tilt, tilt * 0.28), radius2=0.016)
    if variant == 'luffy':
        add_cylinder('StrawHatBrim', (0.0, -0.03, 1.99), 0.43, 0.075, mats['Canvas'], head, vertices=32)
        add_cylinder('StrawHatCrown', (0.0, -0.02, 2.13), 0.245, 0.25, mats['Canvas'], head, vertices=24, radius2=0.20)
        add_cylinder('RedHatBand', (0.0, -0.02, 2.06), 0.251, 0.055, mats['Accent'], head, vertices=24)
    else:
        for scar in range(3):
            z = 1.77 - scar * 0.075
            add_between('ThreeFaceScars', (-0.16, -0.298, z + 0.045), (-0.08, -0.302, z - 0.045), 0.012, mats['Accent'], head, vertices=6)
    for side in (-1, 1):
        add_sphere('EyeWhite', (side * 0.085, -0.275, 1.70), (0.043, 0.035, 0.036), mats['White'], head)
        add_sphere('Pupil', (side * 0.085, -0.305, 1.70), (0.018, 0.018, 0.024), mats['Dark'], head)
    if variant == 'shanks':
        # Raised collar breaks the cape silhouette at the neck, matching the
        # tall dark coat shape from the supplied turnaround reference.
        add_panel('RaisedCollarLeft', [(-0.26, 0.12, 1.43), (-0.08, 0.19, 1.48), (-0.12, 0.17, 1.82), (-0.28, 0.10, 1.75)], mats['Fabric'], cape)
        add_panel('RaisedCollarRight', [(0.08, 0.19, 1.48), (0.26, 0.12, 1.43), (0.28, 0.10, 1.75), (0.12, 0.17, 1.82)], mats['Fabric'], cape)
        add_sphere('HipSatchel', (-0.32, 0.22, 0.93), (0.16, 0.13, 0.19), mats['Leather'], backpack)
        add_sphere('SatchelFlap', (-0.32, 0.10, 1.01), (0.16, 0.045, 0.09), mats['Canvas'], backpack)

    if variant == 'shanks':
        add_between('CutlassScabbard', (0.27, 0.22, 0.72), (0.51, 0.20, 1.52), 0.055, mats['Leather'], body, vertices=8)
        add_between('CutlassGrip', (0.48, 0.19, 1.43), (0.60, 0.17, 1.76), 0.045, mats['Leather'], body, vertices=8)
        add_between('CutlassGuard', (0.38, 0.16, 1.47), (0.59, 0.16, 1.53), 0.035, mats['Brass'], body, vertices=8)

    equipment = {}
    for weapon in ('pickaxe_stone', 'pickaxe_iron', 'spear', 'musket', 'sphere', 'mega_sphere'):
        group = make_group(f'Weapon_{weapon}', root, (0.50, -0.30, 1.04)); equipment[weapon] = group
        if weapon.startswith('pickaxe'):
            add_between('ToolHandle', (0.50, -0.30, 0.66), (0.50, -0.30, 1.45), 0.035, mats['Leather'], group)
            tool_mat = mats['Steel'] if weapon.endswith('iron') else mats['Brass']
            add_between('ToolHead', (0.28, -0.30, 1.36), (0.72, -0.30, 1.36), 0.075, tool_mat, group, vertices=6)
        elif weapon == 'spear':
            if variant == 'shanks':
                add_between('SwordHilt', (0.50, -0.30, 0.80), (0.50, -0.30, 1.13), 0.045, mats['Leather'], group, vertices=10)
                add_between('SwordGuard', (0.35, -0.30, 1.12), (0.65, -0.30, 1.16), 0.035, mats['Brass'], group, vertices=8)
                add_between('SwordBlade', (0.50, -0.30, 1.14), (0.54, -0.30, 2.00), 0.047, mats['Steel'], group, vertices=12)
                add_cylinder('SwordPoint', (0.54, -0.30, 2.08), 0.048, 0.18, mats['Steel'], group, vertices=8, radius2=0.0)
            else:
                add_between('SpearShaft', (0.50, -0.30, 0.58), (0.50, -0.30, 1.74), 0.033, mats['Leather'], group)
                add_cylinder('SpearTip', (0.50, -0.30, 1.86), 0.11, 0.28, mats['Crystal'], group, vertices=6, radius2=0.0)
        elif weapon == 'musket':
            add_between('MusketStock', (0.42, -0.30, 0.85), (0.58, -0.30, 1.20), 0.055, mats['Leather'], group)
            add_between('MusketBarrel', (0.55, -0.30, 1.12), (0.55, -0.30, 1.68), 0.035, mats['Steel'], group)
        else:
            add_sphere('CaptureOrb', (0.50, -0.38, 1.02), (0.14, 0.14, 0.14), mats['Crystal'] if weapon == 'sphere' else mats['Accent'], group, ico=True, subdivisions=2)

    armor_groups = {}
    for tier in (1, 2, 3):
        group = make_group(f'Armor_tier{tier}', root); armor_groups[tier] = group
        for side in (-1, 1):
            add_sphere('ArmorShoulder', (side * (0.31 + tier * 0.025), -0.10, 1.49), (0.17 + tier * 0.015, 0.17, 0.11 + tier * 0.015), mats['Leather'] if tier == 1 else (mats['Steel'] if tier == 2 else mats['Brass']), group, ico=True, subdivisions=1)

    glider = make_group('Glider', root, (0.0, 0.32, 1.50))
    add_sphere('GliderHub', (0.0, 0.32, 1.50), (0.12, 0.09, 0.12), mats['Brass'], glider)
    for side in (-1, 1):
        add_sphere('GliderWing', (side * 0.65, 0.34, 1.60), (0.72, 0.07, 0.30), mats['Canvas'], glider)
        add_between('GliderStrut', (0.0, 0.30, 1.50), (side * 1.30, 0.32, 1.48), 0.025, mats['Brass'], glider, vertices=6)
    make_group('Muzzle', root, (0.55, -0.55, 1.28))

    anim_groups = [root, body, head, *arms, *legs, scarf, cape, backpack, glider]
    join_group_meshes(anim_groups)
    player_clip_poses(anim_groups, variant)
    return root


def player_pose(name, clip, phase, variant='luffy'):
    loc, rot = (0.0, 0.0, 0.0), (0.0, 0.0, 0.0)
    s = math.sin(phase)
    if clip == 'Idle':
        if name == 'PlayerRoot': loc = (0.0, 0.0, 0.025 * (1.0 - math.cos(phase)) * 0.5)
        elif name == 'Body': rot = (0.015 * s, 0.0, 0.008 * s)
        elif name == 'Head': rot = (0.0, 0.0, 0.025 * s)
        elif name == 'Scarf': rot = (0.08 * s, 0.0, 0.0)
        elif name == 'Cape': rot = (0.025 * s, 0.08 * s, 0.025 * s)
    elif clip in ('Walk', 'Run'):
        amp = 0.42 if clip == 'Walk' else 0.72
        if name == 'PlayerRoot': loc = (0.0, 0.0, (0.045 if clip == 'Walk' else 0.085) * (1.0 - math.cos(phase * 2.0)) * 0.5)
        elif name == 'Body': rot = (0.035, 0.0, 0.035 * math.cos(phase))
        elif name == 'LegL': rot = (amp * s, 0.0, 0.0)
        elif name == 'LegR': rot = (-amp * s, 0.0, 0.0)
        elif name == 'ArmL': rot = (-amp * s * 0.65, 0.0, 0.0)
        elif name == 'ArmR': rot = (amp * s * 0.65, 0.0, 0.0)
        elif name == 'Scarf': rot = (0.14 * math.sin(phase * 1.3), 0.0, 0.0)
        elif name == 'Cape': rot = (0.10 * math.sin(phase), 0.08 * math.sin(phase * 0.7), 0.12 * math.sin(phase * 0.8))
    elif clip == 'Jump':
        if name == 'PlayerRoot': loc = (0.0, 0.0, 0.18 * max(0.0, s))
        elif name.startswith('Arm'): rot = (-0.55, 0.0, 0.0)
        elif name.startswith('Leg'): rot = (0.35, 0.0, 0.0)
    elif clip == 'Glide':
        if name == 'Body': rot = (0.22, 0.0, 0.0)
        elif name.startswith('Arm'): rot = (-1.70 - 0.12 * math.sin(phase), 0.0, 0.0)
        elif name == 'Glider': rot = (0.025 * math.sin(phase), 0.0, 0.0)
        elif name == 'Cape': rot = (-0.28 + 0.05 * math.sin(phase), 0.08 * math.sin(phase), 0.12 * math.sin(phase * 0.6))
        elif name.startswith('Leg'): rot = (-0.22, 0.0, 0.0)
    elif clip in ('Melee', 'LuffyPunch', 'SwordSlash'):
        strike = max(0.0, math.sin(phase))
        if clip == 'LuffyPunch':
            if name == 'ArmR': loc, rot = (0.0, -0.30 * strike, 0.03 * strike), (-1.4 * strike, 0.0, -0.28 * strike)
            elif name == 'Body': loc, rot = (0.0, -0.08 * strike, 0.0), (0.10 * strike, 0.0, -0.24 * math.sin(phase))
            elif name == 'LegL': rot = (0.28 * strike, 0.0, 0.0)
            elif name == 'Cape': rot = (0.08 * strike, -0.16 * math.sin(phase), 0.22 * math.sin(phase))
        elif clip == 'SwordSlash':
            if name == 'ArmR': loc, rot = (-0.02 * strike, -0.13 * strike, 0.02 * strike), (-1.55 * strike, 0.0, -0.85 * strike)
            elif name == 'ArmL': rot = (-0.35 * strike, 0.0, 0.18 * strike)
            elif name == 'Body': rot = (0.08 * strike, 0.0, -0.68 * math.sin(phase))
            elif name == 'Head': rot = (0.0, 0.0, 0.12 * math.sin(phase))
            elif name == 'Cape': rot = (0.08 * strike, 0.12 * math.sin(phase), -0.42 * math.sin(phase))
        else:
            if name == 'ArmR': rot = (-1.7 * strike, 0.0, -0.3)
            elif name == 'Body': rot = (0.0, 0.0, -0.20 * s)
            elif name == 'Cape': rot = (0.05 * strike, 0.0, -0.16 * s)
    elif clip == 'Throw':
        if name == 'ArmR': rot = (-1.45 * max(0.0, s), 0.0, -0.25)
        elif name == 'Body': rot = (0.0, 0.0, -0.13 * s)
    elif clip == 'Shoot':
        if name == 'ArmR': rot = (-1.3 - 0.08 * max(0.0, s), 0.0, -0.08)
        elif name == 'ArmL': rot = (-1.1 - 0.04 * max(0.0, s), 0.0, 0.05)
        elif name == 'Body': rot = (-0.04 - 0.025 * max(0.0, s), 0.0, 0.02)
    elif clip == 'Roll':
        if name == 'PlayerRoot': rot = (0.0, phase, 0.0)
        elif name.startswith('Arm') or name.startswith('Leg'): rot = (0.55 * s, 0.0, 0.0)
    return loc, rot


def player_clip_poses(groups, variant='luffy'):
    clips = {
        'Idle': [1, 13, 25, 37, 49], 'Walk': [1, 7, 13, 19, 25], 'Run': [1, 5, 9, 13, 17],
        'Jump': [1, 5, 9, 13, 17], 'Glide': [1, 7, 13, 19, 25], 'Melee': [1, 4, 7, 10, 13],
        'Throw': [1, 4, 7, 10, 13], 'Shoot': [1, 2, 4, 6, 7], 'Roll': [1, 4, 7, 10, 13]
    }
    clips['LuffyPunch' if variant == 'luffy' else 'SwordSlash'] = [1, 4, 7, 10, 13]
    for clip, frames in clips.items():
        for obj in groups:
            base_loc, base_rot = obj.location.copy(), obj.rotation_euler.copy()
            animation = obj.animation_data_create(); action = bpy.data.actions.new(f'{obj.name}_{clip}')
            animation.action = action
            for frame in frames:
                phase = 2.0 * math.pi * (frame - 1) / max(1, frames[-1] - 1)
                loc, rot = player_pose(obj.name, clip, phase, variant)
                obj.location = base_loc + Vector(loc); obj.rotation_euler = add_rotation(base_rot, rot)
                obj.keyframe_insert(data_path='location', frame=frame, group='Motion')
                obj.keyframe_insert(data_path='rotation_euler', frame=frame, group='Motion')
            animation.action = None
            track = animation.nla_tracks.new(); track.name = clip
            strip = track.strips.new(clip, 1, action); strip.name = clip
            strip.action_frame_start = frames[0]; strip.action_frame_end = frames[-1]
            strip.frame_start = 1; strip.frame_end = frames[-1]; strip.blend_type = 'REPLACE'
            obj.location = base_loc; obj.rotation_euler = base_rot


def export_glb(filepath):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=str(filepath), use_selection=True, export_format='GLB',
        export_animations=True, export_animation_mode='NLA_TRACKS', export_nla_strips=True,
        export_materials='EXPORT', export_image_format='AUTO', export_yup=True
    )


def main():
    args = parse_args(args_after_separator())
    pals = [] if args['player_only'] else json.loads(DATA_PATH.read_text())
    if args['limit']:
        pals = pals[:args['limit']]
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    pals_dir = OUTPUT_DIR / 'pals'; pals_dir.mkdir(parents=True, exist_ok=True)
    authoring_dir = OUTPUT_DIR / 'authoring'; authoring_dir.mkdir(parents=True, exist_ok=True)
    hero_variants = [] if args['skip_player'] else [('luffy', 'player.glb'), ('shanks', 'shanks.glb')]
    total = len(pals) + len(hero_variants)
    print(f'Building {total} GLB assets into {OUTPUT_DIR}', flush=True)
    has_emberkit = any(pal.get('slug') == 'emberkit' for pal in pals)
    if hero_variants or has_emberkit:
        from heroArtPipeline import build_emberkit, build_hero
    for index, pal in enumerate(pals, 1):
        model_path = str(pal.get('modelPath', '')).lstrip('/')
        filename = Path(model_path).name if model_path else f"{pal.get('slug', pal['id'])}.glb"
        root = build_emberkit() if pal.get('slug') == 'emberkit' else build_pal(pal)
        output = pals_dir / filename
        export_glb(output)
        print(f'[{index}/{total}] {pal.get("name", filename)} -> {output.name}', flush=True)
    # Keep the familiar full-model build command from replacing the authored
    # hero assets with the legacy primitive blockout. Import inside main so the
    # Pal-only path remains lightweight and the two scripts can share helpers.
    for variant, filename in hero_variants:
        build_hero(variant)
        bpy.ops.wm.save_as_mainfile(filepath=str(authoring_dir / f'{variant}.blend'))
        output = OUTPUT_DIR / filename
        export_glb(output)
        print(f'[{len(pals) + hero_variants.index((variant, filename)) + 1}/{total}] {variant.title()} Hero -> {output.name}', flush=True)
    print('Model generation complete.', flush=True)


if __name__ == '__main__':
    main()
