# Leather for the ball: colour and bumps, wrapped around a sphere.    blender -b -P ball.py -- <assets folder>
import bpy, sys, math, os
import numpy as np
from mathutils import Vector, kdtree
folder = sys.argv[sys.argv.index('--') + 1]
W, H = 1024, 512
v, u = np.meshgrid((np.arange(H) + 0.5) / H, (np.arange(W) + 0.5) / W, indexing='ij')
lat, lon = (v - 0.5) * math.pi, u * math.tau
x, y, z = -np.cos(lon) * np.cos(lat), np.sin(lat), np.sin(lon) * np.cos(lat)   # the way three.js wraps a sphere
dots = 5200; kd = kdtree.KDTree(dots)
for i in range(dots):
    h = 1 - 2 * (i + 0.5) / dots; a = i * math.pi * (3 - math.sqrt(5)); r = math.sqrt(1 - h * h)
    kd.insert((r * math.cos(a), h, r * math.sin(a)), i)
kd.balance()
near = np.array([kd.find(p)[2] for p in np.stack([x, y, z], -1).reshape(-1, 3).tolist()]).reshape(H, W)
gap = math.sqrt(4 * math.pi / dots)
bump = np.clip(1 - (near / (gap * 0.52)) ** 2, 0, 1)
# seams: two rings around the ball and an oval on either side
oval = lambda: np.where(np.abs(x) > 0.05, (np.sqrt((y / 0.60) ** 2 + (z / 0.86) ** 2) - 1) / np.maximum(1e-3, np.sqrt((y / 0.36) ** 2 + (z / 0.74) ** 2) / np.sqrt((y / 0.60) ** 2 + (z / 0.86) ** 2 + 1e-6)), 9)
seam = np.minimum(np.minimum(np.abs(x), np.abs(y)), np.abs(oval()) * 1.7)
width = 0.024
line = np.clip((width - seam) / 0.008, 0, 1); groove = np.clip((width * 1.5 - seam) / (width * 1.2), 0, 1)
height = bump * 0.010 * (1 - line) - groove * 0.030
rng = np.random.default_rng(3); soft = rng.random((16, 32)); soft = np.kron(soft, np.ones((32, 32)))
for ax in (0, 1):
    for _ in range(3): soft = sum(np.roll(soft, d, ax) for d in range(-16, 17)) / 33
tone = 0.86 + 0.24 * (soft - 0.5) + 0.16 * bump
leather = np.stack([0.72 * tone, 0.285 * tone, 0.095 * tone], -1)
col = leather * (1 - line[..., None]) + np.array([0.035, 0.03, 0.03]) * line[..., None]
du = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * math.tau / W) / np.maximum(0.06, np.cos(lat)); dv = np.gradient(height, axis=0) / (math.pi / H)
n = np.stack([-du, -dv, np.ones_like(du)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
def save(name, rgb, q):
    im = bpy.data.images.new(name, W, H); im.pixels.foreach_set(np.concatenate([rgb, np.ones((H, W, 1))], -1).astype(np.float32).ravel())
    im.filepath_raw = os.path.join(folder, name + '.webp'); im.file_format = 'WEBP'; im.save(quality=q); print(name, os.path.getsize(im.filepath_raw) // 1024, 'KB')
save('ball', np.clip(col, 0, 1), 90); save('ball_n', n * 0.5 + 0.5, 90)
