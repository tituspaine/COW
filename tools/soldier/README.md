# Operator build

Offline only. Needs Blender's Python module (`pip install bpy scipy opencv-python-headless`)
and a clone of makehumancommunity/mpfb2 for the CC0 body data. Paths at the top of each
script point at the build machine; adjust them first.

1. `cloth.py .1 40` simulates the uniform and writes `suit.npz`.
2. `bake.py body 2048 10` and `bake.py arms 1024 32` model the gear, unwrap, bake normals and occlusion.
3. `compose.py body 1024` and `compose.py arms 1024` paint the sheets.
4. `node tools/shots.mjs <folder> guns` then `guns.py` reduce the weapons.
5. `pack.py` writes `public/soldier.bin`. Copy the four `.webp` sheets into `public/`.
