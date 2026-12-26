# Renders the fans in the stands: 12 people (columns) in 4 poses (rows: sit, sit and clap, stand and clap, arms up).
#   blender -b -P crowd.py -- <out.webp> [first last]     (with first/last: only writes the raw cells next to it; without: puts them together)
import bpy, sys, os, glob, random, math
import numpy as np
from mathutils import Vector, Matrix
out, *part = sys.argv[sys.argv.index('--') + 1:]
CW, CH, N, P = 168, 320, 12, 4
RED, BLUE = 0.0, 0.62
#      gender skin                    clothes               hair       hue   sat  val
FANS = [
    (1, 'young_african_male', 'male_casualsuit04', 'short04', 0.42, 1.2, 1.0), (0, 'young_caucasian_female', 'female_casualsuit01', 'long01', 0.5, 1.0, 1.0),
    (1, 'middleage_caucasian_male', 'male_casualsuit06', 'short01', 0.5, 0.9, 1.1), (0, 'young_african_female', 'female_sportsuit01', 'ponytail01', 0.9, 1.1, 1.2),
    (1, 'young_asian_male', 'male_casualsuit02', 'short03', 0.9, 1.25, 1.1), (0, 'young_asian_female', 'female_casualsuit02', 'bob01', 0.88, 1.2, 1.2),
    (1, 'old_caucasian_male', 'male_casualsuit05', 'short02', 0.5, 0.8, 1.0), (1, 'young_caucasian_male2', 'male_casualsuit04', 'short02', 0.9, 1.3, 1.0),
    (0, 'middleage_african_female', 'female_casualsuit01', 'afro01', 0.92, 1.2, 1.0), (1, 'middleage_african_male', 'male_casualsuit03', 'afro01', 0.5, 1.0, 1.2),
    (0, 'middleage_caucasian_female', 'female_sportsuit01', 'bob02', 0.5, 1.0, 1.0), (1, 'middleage_asian_male', 'male_casualsuit01', 'short01', 0.5, 0.8, 1.2)]
cell = lambda i, p: out + f'.{i}.{p}.png'

if not part:
    sheet = np.zeros((P * CH, N * CW, 4), np.float32)
    for i in range(N):
        for p in range(P):
            im = bpy.data.images.load(cell(i, p)); a = np.empty(CW * CH * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(CH, CW, 4)
            rgb, m = a[..., :3].copy(), a[..., 3] > 0.35
            for _ in range(10): # let the edge colours run outwards so no dark rim shows
                s, n = np.zeros_like(rgb), np.zeros(m.shape, np.float32)
                for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
                    q = np.roll(m, d, ax); s += np.roll(rgb, d, ax) * q[..., None]; n += q
                grow = ~m & (n > 0); rgb[grow] = s[grow] / n[grow][:, None]; m = m | grow
            a[..., :3] = rgb; y = (P - 1 - p) * CH; sheet[y:y + CH, i * CW:(i + 1) * CW] = a
    o = bpy.data.images.new('o', N * CW, P * CH, alpha=True); o.pixels.foreach_set(sheet.ravel()); o.filepath_raw = out; o.file_format = 'WEBP'; o.save(quality=88)
    for f in glob.glob(glob.escape(out) + '.*.png'): os.remove(f)
    print('SHEET', os.path.getsize(out) // 1024, 'KB'); sys.exit()

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
DATA = LocationService.get_user_data()
asset = lambda kind, name, ext: glob.glob(os.path.join(DATA, kind, name, '*.' + ext))[0]
bpy.ops.wm.read_homefile(use_empty=True)
s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 40; s.cycles.use_denoising = True
pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type == 'OPTIX'
s.cycles.device = 'GPU'; s.render.film_transparent = True; s.view_settings.view_transform = 'Standard'
s.render.resolution_x, s.render.resolution_y = CW, CH; s.render.image_settings.color_mode = 'RGBA'
s.world = bpy.data.worlds.new('w'); s.world.use_nodes = True; s.world.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.55, 0.65, 1); s.world.node_tree.nodes['Background'].inputs[1].default_value = 0.35
def light(at, power, size, col):
    l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA')); l.data.energy = power; l.data.size = size; l.data.color = col; l.location = at
    l.rotation_euler = (Vector((0, 0, 1)) - l.location).to_track_quat('-Z', 'Y').to_euler(); s.collection.objects.link(l)
light((1, -4, 4.5), 330, 2, (1, 0.96, 0.9)); light((-2.5, 2, 3.5), 160, 1.5, (0.7, 0.8, 1))
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); s.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.4; cam.location = (0, -6, 1.18); cam.rotation_euler = (math.radians(90), 0, 0)

for i in range(int(part[0]), int(part[1])):
    g, skin, suit, hair, hue, sat, val = FANS[i]; rnd = random.Random(i)
    tone = 'african' if 'african' in skin else 'asian' if 'asian' in skin else 'caucasian'
    age = 0.5 if 'young' in skin else 0.68 if 'middle' in skin else 0.88
    body = HumanService.create_human(macro_detail_dict=dict(gender=g, age=age, muscle=0.5, weight=rnd.uniform(0.45, 0.68), proportions=0.6, height=rnd.uniform(0.4, 0.55), cupsize=0.45, firmness=0.6, race=dict(african=0, asian=0, caucasian=0) | {tone: 1.0}))
    rig = HumanService.add_builtin_rig(body, 'game_engine')
    HumanService.set_character_skin(asset('skins', skin, 'mhmat'), body, skin_type='GAMEENGINE')
    kids = [HumanService.add_mhclo_asset(asset(k, n, 'mhclo'), body, asset_type=t, subdiv_levels=0, material_type='GAMEENGINE') for k, n, t in
        (('eyes', 'low-poly', 'Eyes'), ('eyebrows', 'eyebrow00%d' % rnd.randint(1, 9), 'Eyebrows'), ('hair', hair, 'Hair'), ('clothes', 'shoes0%d' % rnd.choice((1, 2, 5, 6)), 'Clothes'), ('clothes', suit, 'Clothes'))]
    mat = kids[-1].data.materials[0]; nt = mat.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    link = bsdf.inputs['Base Color'].links[0]; hs = nt.nodes.new('ShaderNodeHueSaturation')
    hs.inputs['Hue'].default_value, hs.inputs['Saturation'].default_value, hs.inputs['Value'].default_value = hue, sat, val
    nt.links.new(link.from_socket, hs.inputs['Color']); nt.links.new(hs.outputs['Color'], bsdf.inputs['Base Color'])
    pb = rig.pose.bones
    def aim(name, to):
        b = pb[name]; h = b.head.copy(); q = (b.tail - h).rotation_difference(Vector(to))
        b.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ b.matrix; bpy.context.view_layer.update()
    def both(name, x, y, z):
        for side, k in (('_l', 1), ('_r', -1)): aim(name + side, (x * k + rnd.uniform(-.06, .06), y + rnd.uniform(-.06, .06), z + rnd.uniform(-.06, .06)))
    for p in range(P):
        for b in pb: b.matrix_basis = Matrix()
        rig.location = (0, 0, 0); bpy.context.view_layer.update()
        if p < 2:
            both('thigh', 0.2, -1, 0.02); both('calf', 0.03, -0.12, -1); both('foot', 0.15, -1, -0.35)
        else: both('thigh', 0.13, 0, -1); both('calf', 0.02, 0.05, -1)
        aim('spine_01', (0, -0.12, 1)); aim('head', (rnd.uniform(-.1, .1), -0.12, 1))
        if p == 0: both('upperarm', 0.25, -0.3, -1); both('lowerarm', -0.35, -1, -0.45); both('hand', -0.3, -1, -0.5)
        elif p == 1 or p == 2: both('upperarm', 0.35, -0.45, -0.8); both('lowerarm', -0.62, -0.7, 0.62); both('hand', -0.3, -0.4, 1)
        else: both('upperarm', 0.42, -0.1, 0.85); both('lowerarm', 0.05, -0.12, 1); both('hand', 0, -0.1, 1)
        rig.location.z -= min(pb['foot_l'].head.z, pb['foot_r'].head.z) - 0.09
        s.render.filepath = cell(i, p); bpy.ops.render.render(write_still=True)
    for o in [body, rig, *kids]: bpy.data.objects.remove(o)
