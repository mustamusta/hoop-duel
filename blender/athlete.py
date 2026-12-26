# Makes one rigged player as a .glb. Needs Blender with the free MPFB extension and MakeHuman's system asset pack.
#   blender -b -P athlete.py -- <a|b> <out.glb> [preview]      (preview = also writes preview_*.png)
import bpy, bmesh, sys, os, math, glob
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

who, out, *rest = sys.argv[sys.argv.index('--') + 1:]
LOOK = {
    'a': dict(race=dict(african=1.0, asian=0.0, caucasian=0.0), skin='young_african_male', hair='afro01', brow='eyebrow010', muscle=0.72, height=0.6, weight=0.5, age=0.5, shoes='shoes05'),
    'b': dict(race=dict(african=0.0, asian=0.15, caucasian=0.85), skin='young_caucasian_male', hair='short02', brow='eyebrow006', muscle=0.72, height=0.59, weight=0.5, age=0.52, shoes='shoes06'),
}[who]
DATA = LocationService.get_user_data()
asset = lambda kind, name, ext: glob.glob(os.path.join(DATA, kind, name, '*.' + ext))[0]
ctx = bpy.context

bpy.ops.wm.read_homefile(use_empty=True)
body = HumanService.create_human(detailed_helpers=True, macro_detail_dict=dict(
    gender=1.0, age=LOOK['age'], muscle=LOOK['muscle'], weight=LOOK['weight'], proportions=0.75, height=LOOK['height'], cupsize=0.5, firmness=0.5, race=LOOK['race']))
rig = HumanService.add_builtin_rig(body, 'game_engine')
HumanService.set_character_skin(asset('skins', LOOK['skin'], 'mhmat'), body, skin_type='GAMEENGINE')
parts = {}
for kind, name, label in (('eyes', 'low-poly', 'Eyes'), ('eyebrows', LOOK['brow'], 'Eyebrows'), ('eyelashes', 'eyelashes01', 'Eyelashes'), ('hair', LOOK['hair'], 'Hair'), ('clothes', LOOK['shoes'], 'Clothes')):
    parts[label] = HumanService.add_mhclo_asset(asset(kind, name, 'mhclo'), body, asset_type=label, subdiv_levels=0, material_type='GAMEENGINE')
J = {b.name: rig.matrix_world @ b.head_local for b in rig.data.bones}

def freeze(o, keep_mask=()):
    """Turns shape keys and masks into plain geometry; the rig stays a live modifier."""
    for m in list(o.modifiers):
        if m.type == 'ARMATURE': m.show_viewport = False
        elif m.name not in keep_mask: o.modifiers.remove(m)
    ctx.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(ctx.evaluated_depsgraph_get()), preserve_all_data_layers=True, depsgraph=ctx.evaluated_depsgraph_get())
    if o.data.shape_keys: o.shape_key_clear()
    names = [g.name for g in o.vertex_groups]
    o.modifiers.clear()
    o.data = me
    assert [g.name for g in o.vertex_groups] == names
    return o

def rigged(o):
    m = o.modifiers.new('Armature', 'ARMATURE'); m.object = rig
    o.parent = rig; o.matrix_parent_inverse = Matrix()

whole = body.copy(); whole.data = body.data.copy(); ctx.collection.objects.link(whole); freeze(whole)
shoe_mask = [m.name for m in body.modifiers if m.name.startswith('Delete')]
freeze(body, keep_mask=['Hide helpers', *shoe_mask])
for o in parts.values(): freeze(o)

group = lambda o, name: {v.index for v in o.data.vertices for g in v.groups if g.group == o.vertex_groups[name].index and g.weight > 0.5}

def cut_from_tights(name, keep):
    ids = group(whole, 'helper-tights')
    bm = bmesh.new(); bm.from_mesh(whole.data); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in ids], context='VERTS')
    keep(bm)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); ctx.collection.objects.link(o)
    for p in me.polygons: p.use_smooth = True
    return o

def slice_off(bm, at, normal):
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=at, plane_no=normal, clear_outer=True)

waist = J['pelvis'].z + 0.035 * 1
knee = J['calf_l'].z
sh = J['upperarm_l']

def jersey_cut(bm):
    slice_off(bm, (0, 0, waist - 0.17), (0, 0, -1))
    slice_off(bm, (0, 0, J['neck_01'].z + 0.02), (0, 0, 1))
    for s in (1, -1):
        near = lambda x: any(v.co.z > sh.z - 0.24 and v.co.x * s > 0.1 for v in (x.verts if hasattr(x, 'verts') else [x]))
        bmesh.ops.bisect_plane(bm, geom=[x for x in bm.verts[:] + bm.edges[:] + bm.faces[:] if near(x)], plane_co=(s * (sh.x + 0.03), 0, sh.z), plane_no=(s * 0.95, 0, -0.3), clear_outer=True)
    # what is left of the sleeves is no longer joined to the body
    todo = {v for v in bm.verts if abs(v.co.x) < 0.02}; body_part = set(todo)
    while todo:
        for e in todo.pop().link_edges:
            for v in e.verts:
                if v not in body_part: body_part.add(v); todo.add(v)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in body_part], context='VERTS')
def shorts_cut(bm):
    slice_off(bm, (0, 0, waist + 0.03), (0, 0, 1))
    slice_off(bm, (0, 0, knee + 0.045), (0, 0, -1))

def refine(o, levels=1):
    m = o.modifiers.new('s', 'SUBSURF'); m.levels = levels; m.render_levels = levels
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); ctx.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='s')

def puff(o, amount):
    n = [v.normal.copy() for v in o.data.vertices]
    for v, d in zip(o.data.vertices, n): v.co += d * amount(v.co)

jersey, shorts = cut_from_tights('jersey', jersey_cut), cut_from_tights('shorts', shorts_cut)
refine(jersey); refine(shorts)
# the body is not a good pattern below the waist: there the shirt becomes a plain tube
guide = [v.co.copy() for v in jersey.data.vertices]
bm = bmesh.new(); bm.from_mesh(jersey.data); slice_off(bm, (0, 0, waist + 0.05), (0, 0, -1))
edge = [e for e in bm.edges if e.is_boundary and all(abs(v.co.z - waist - 0.05) < 1e-3 for v in e.verts)]
for _ in range(10):
    new = bmesh.ops.extrude_edge_only(bm, edges=edge)['geom']
    for v in new:
        if isinstance(v, bmesh.types.BMVert): v.co.z -= 0.02
    edge = [e for e in new if isinstance(e, bmesh.types.BMEdge) and all(any(v is w for w in new) for v in e.verts)]
    edge = [e for e in edge if abs(e.verts[0].co.z - e.verts[1].co.z) < 2e-3]
bm.normal_update()
for face in bm.faces:
    m = face.calc_center_median()
    if m.z < waist + 0.05 and face.normal.x * m.x + face.normal.y * (m.y - 0.02) < 0: face.normal_flip()
bm.to_mesh(jersey.data); bm.free()
for p in jersey.data.polygons: p.use_smooth = True
top = sh.z
def ramp(v, a, b): return max(0, min(1, (v - a) / (b - a)))
puff(jersey, lambda c: 0.006 + 0.026 * ramp(c.z, top - 0.03, waist + 0.1))
puff(shorts, lambda c: 0.004 + 0.02 * ramp(c.z, waist, waist - 0.12))
# shorts hang straight down from the hips instead of following the thigh
hip, kn = J['thigh_l'], J['calf_l']
for v in shorts.data.vertices:
    c = v.co; t = ramp(c.z, hip.z - 0.02, hip.z - 0.2)
    if t <= 0: continue
    axis = hip.lerp(kn, (hip.z - c.z) / (hip.z - kn.z)); ax = math.copysign(axis.x, c.x)
    d = Vector((c.x - ax, c.y - axis.y)); r = max(d.length, 1e-4); want = max(r + 0.012, 0.128)
    k = 1 + (want / r - 1) * t
    v.co.x = ax + d.x * k; v.co.y = axis.y + d.y * k
    if v.co.x * math.copysign(1, c.x) < 0.006 and t > 0.3: v.co.x = math.copysign(0.006, c.x)

# the shirt hangs from the widest point above instead of following every curve
from mathutils import noise
TURN = 40
def ring(c): return math.atan2(c.x, -c.y + 0.02) / math.tau * TURN
rows = 34; low = min(v.co.z for v in jersey.data.vertices); high = top - 0.13
wide = [[0.0] * TURN for _ in range(rows + 1)]
def radius(c): return math.hypot(c.x, c.y - 0.02)
for c in guide:
    if c.z < high:
        i = max(0, min(rows, int((high - c.z) / (high - low) * rows))); k = int(round(ring(c))) % TURN
        wide[i][k] = max(wide[i][k], radius(c) + 0.004 + 0.026 * ramp(c.z, high, waist + 0.1))
for i in range(rows + 1):
    for k in range(TURN):
        if i: wide[i][k] = max(wide[i][k], wide[i - 1][k] * 0.997)
for _ in range(3): wide = [[(row[k - 1] + 2 * row[k] + row[(k + 1) % TURN]) / 4 for k in range(TURN)] for row in wide]
wide = [[(wide[max(0, i - 1)][k] + wide[i][k] + wide[min(rows, i + 1)][k]) / 3 for k in range(TURN)] for i in range(rows + 1)]
def fold(c, seed, size): # long soft creases, mostly running downwards
    n = noise.noise(Vector((c.x * 15, c.y * 15, c.z * 2.6 + seed))) + 0.5 * noise.noise(Vector((c.x * 30, c.y * 30, c.z * 6 + seed)))
    return n * size
for v in jersey.data.vertices:
    c = v.co; t = ramp(c.z, high, high - 0.12)
    if t > 0:
        f = (high - c.z) / (high - low) * rows; i = min(rows - 1, int(f)); a = ring(c) % TURN; k = int(a); q = a - k; w = min(1, f - i)
        at = lambda i: wide[i][k % TURN] * (1 - q) + wide[i][(k + 1) % TURN] * q
        r = radius(c); want = (at(i) * (1 - w) + at(i + 1) * w) * 0.985 + fold(c, 3.1, 0.017) * ramp(c.z, high, waist)
        g = 1 + (want / r - 1) * t
        c.x *= g; c.y = 0.02 + (c.y - 0.02) * g
    else: c += v.normal * fold(c, 3.1, 0.004)
for v in shorts.data.vertices:
    c = v.co; t = ramp(c.z, waist - 0.05, knee + 0.1)
    c += Vector((v.normal.x, v.normal.y, 0)) * fold(c, 9.7, 0.02) * t
for o in (jersey, shorts): o.data.update()

# the jersey hangs outside the shorts
bvh = BVHTree.FromObject(shorts, ctx.evaluated_depsgraph_get())
for v in jersey.data.vertices:
    if v.co.z < waist + 0.05:
        hit, n, _, d = bvh.find_nearest(v.co)
        if hit and (v.co - hit).dot(n) < 0.007: v.co = hit + n * 0.007

# weights: the same as the skin right underneath
def follow(o):
    src = whole
    m = o.modifiers.new('w', 'DATA_TRANSFER'); m.object = src; m.use_vert_data = True; m.data_types_verts = {'VGROUP_WEIGHTS'}
    m.vert_mapping = 'POLYINTERP_NEAREST'; m.layers_vgroup_select_src = 'ALL'; m.layers_vgroup_select_dst = 'NAME'
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); ctx.view_layer.objects.active = o
    bpy.ops.object.datalayout_transfer(modifier='w'); bpy.ops.object.modifier_apply(modifier='w')
for o in (jersey, shorts): follow(o)
bones = {b.name for b in rig.data.bones}

# clothes picture: front view on the left half, back view on the right half
W, H0 = 0.72, waist - 0.62   # metres shown across one half; bottom of the picture
def flat_uv(o):
    uv = o.data.uv_layers.new(name='UVMap') if not o.data.uv_layers else o.data.uv_layers[0]
    for p in o.data.polygons:
        front = p.normal.y < 0
        for li in p.loop_indices:
            co = o.data.vertices[o.data.loops[li].vertex_index].co
            x = max(-0.5, min(0.5, co.x / W)) * 0.98
            uv.data[li].uv = ((0.25 + x / 2) if front else (0.75 - x / 2), (co.z - H0) / (2 * W))
for o in (jersey, shorts): flat_uv(o)
print('CLOTH', dict(W=W, H0=round(H0, 4), waist=round(waist, 4), shoulder=[round(c, 4) for c in sh], neck=round(J['neck_01'].z, 4), knee=round(knee, 4)))

# skin that is always covered goes
hide = []
tight = J['spine_01']
for v in body.data.vertices:
    c = v.co
    torso = waist - 0.05 < c.z < top - 0.09 and abs(c.x) < 0.13
    hips = knee + 0.16 < c.z <= waist + 0.02 and abs(c.x) < 0.3 and not any(body.vertex_groups[g.group].name.split('_')[0] in ('hand', 'lowerarm', 'upperarm', 'thumb', 'index', 'middle', 'ring', 'pinky') and g.weight > 0.05 for g in v.groups)
    if torso or hips: hide.append(v.index)
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.verts[i] for i in hide], context='VERTS'); bm.to_mesh(body.data); bm.free()

# plain materials
def material(o, name, rough, size, alpha=False, color=None):
    img = None
    if color is None:
        img = next(n.image for n in o.data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'normal' not in n.image.filepath)
        if img.size[0] > size: img.scale(size, size * img.size[1] // img.size[0])
        img.pack()
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); p.inputs['Roughness'].default_value = rough
    if img:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; m.node_tree.links.new(t.outputs['Color'], p.inputs['Base Color'])
        if alpha: m.node_tree.links.new(t.outputs['Alpha'], p.inputs['Alpha'])
    else: p.inputs['Base Color'].default_value = (*color, 1)
    o.data.materials.clear(); o.data.materials.append(m); o.name = o.data.name = name
    for poly in o.data.polygons: poly.material_index = 0; poly.use_smooth = True
material(body, 'skin', 0.5, 2048)
material(parts['Eyes'], 'eyes', 0.1, 256, True)
material(parts['Eyebrows'], 'brows', 0.8, 256, True)
material(parts['Eyelashes'], 'lashes', 0.8, 256, True)
material(parts['Hair'], 'hair', 0.8, 1024, True)
material(parts['Clothes'], 'shoes', 0.5, 1024)
material(jersey, 'jersey', 0.8, 0, color=(0.75, 0.06, 0.05) if who == 'a' else (0.05, 0.12, 0.5))
material(shorts, 'shorts', 0.8, 0, color=(0.75, 0.06, 0.05) if who == 'a' else (0.05, 0.12, 0.5))
bpy.data.objects.remove(whole)

everything = [body, *parts.values(), jersey, shorts]
for o in everything:
    for g in [g for g in o.vertex_groups if g.name not in bones]: o.vertex_groups.remove(g)
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); ctx.view_layer.objects.active = o
    bpy.ops.object.vertex_group_limit_total(limit=4); bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    o.modifiers.clear(); rigged(o)
print('SIZE', {o.name: len(o.data.vertices) for o in everything}, 'top', max(v.co.z for v in parts['Hair'].data.vertices))
print('BONES', {k: tuple(round(c, 3) for c in v) for k, v in J.items() if not k.endswith('_r')})

bpy.ops.object.select_all(action='DESELECT')
for o in (*everything, rig): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_image_format='WEBP', export_image_quality=82, export_animations=False, export_skins=True, export_morph=False, export_extras=False)
print('GLB', os.path.getsize(out) // 1024, 'KB')

if rest:
    s = ctx.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 48; s.cycles.use_denoising = True
    pr = ctx.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
    for d in pr.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'
    s.world = bpy.data.worlds.new('w'); s.world.use_nodes = True; s.world.node_tree.nodes['Background'].inputs[0].default_value = (0.25, 0.27, 0.3, 1)
    l = bpy.data.objects.new('k', bpy.data.lights.new('k', 'AREA')); l.data.energy = 250; l.data.size = 2; l.location = (2, -3, 3.5); l.rotation_euler = (Vector((0, 0, 1.2)) - l.location).to_track_quat('-Z', 'Y').to_euler(); ctx.collection.objects.link(l)
    l2 = l.copy(); l2.data = l.data.copy(); l2.data.energy = 350; l2.location = (-2, 3, 3); l2.rotation_euler = (Vector((0, 0, 1.2)) - l2.location).to_track_quat('-Z', 'Y').to_euler(); ctx.collection.objects.link(l2)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); ctx.collection.objects.link(cam); s.camera = cam; cam.data.lens = 60
    s.render.resolution_x, s.render.resolution_y = 520, 900
    for tag, at, look, lens in (('front', (1.1, -4.6, 1.3), (0, 0, 1.0), 65), ('back', (-1.4, 4.5, 1.5), (0, 0, 1.0), 65), ('face', (0.35, -1.3, J['head'].z + 0.1), (0, 0, J['head'].z + 0.03), 65)):
        cam.location = at; cam.rotation_euler = (Vector(look) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = lens
        s.render.filepath = rest[0] + '_' + tag + '.png'; bpy.ops.render.render(write_still=True)
