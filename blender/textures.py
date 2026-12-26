# Shrinks the Poly Haven textures (CC0) for the web.    blender -b -P textures.py -- <folder with the 2k jpgs> <assets folder>
import bpy, sys, os
src, out = sys.argv[sys.argv.index('--') + 1:]
for name, file, size, q in (('wood', 'laminate_floor_Diffuse', 1024, 82), ('wood_n', 'laminate_floor_nor_gl', 1024, 85), ('wood_r', 'laminate_floor_Rough', 512, 75), ('cloth_n', 'cotton_jersey_nor_gl', 512, 85)):
    im = bpy.data.images.load(os.path.join(src, file + '.jpg')); im.scale(size, size); im.filepath_raw = os.path.join(out, name + '.webp'); im.file_format = 'WEBP'; im.save(quality=q)
    print(name, os.path.getsize(im.filepath_raw) // 1024, 'KB')
