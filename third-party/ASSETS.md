# Asset provenance

The game uses original layouts, animation and simulation, with some public-domain environment art. Visual references to other games do not supply any assets.

## Art and audio

- market.webp and fittings.webp are original material atlases generated with OpenAI ImageGen. They supply pale limestone, distressed painted brick, market displays, tile, wallpaper, recessed shelves and switchgear.

- interior.webp is a brick, plaster, oak and painted door texture atlas generated with OpenAI ImageGen for the traversable buildings.
- quay.webp is an original architectural texture atlas made with OpenAI ImageGen for the 3D waterfront.
- front.webp is original generated lobby art created with OpenAI ImageGen for this project. Gameplay renders independently in Three.js.
- foley.mp3 is an original OpenAI Sound effects recording for COW Mobile. src/sound.mjs selects effects from the recording and mixes synthesized footsteps, wind, impact and other sounds.
- Barlow.woff2 is Barlow Condensed ExtraBold Latin from [Fontsource](https://cdn.jsdelivr.net/fontsource/fonts/barlow-condensed@latest/latin-800-normal.woff2), distributed under [SIL OFL 1.1](Barlow-OFL.txt).
- Three.js and its add-ons are distributed under the [MIT license](three-LICENSE.txt).

## Environment photography

[Poly Haven](https://polyhaven.com/license) provides these public-domain CC0 photographs and panoramas. Source HDRs were tone mapped and encoded in WebP. Diffuse textures were resized and compressed.

- harbor-sky.webp — [Industrial Sunset (Pure Sky)](https://polyhaven.com/a/industrial_sunset_puresky)
- alpine-sky.webp — [Passendorf Snow](https://polyhaven.com/a/passendorf_snow)
- [Asphalt 02](https://polyhaven.com/a/asphalt_02)
- [Concrete Wall 007](https://polyhaven.com/a/concrete_wall_007)
- [Concrete Slab Wall 02](https://polyhaven.com/a/concrete_slab_wall_02)
- [Painted Metal Shutter](https://polyhaven.com/a/painted_metal_shutter)
- [Plywood](https://polyhaven.com/a/plywood)
- [Rusty Painted Metal](https://polyhaven.com/a/rusty_painted_metal)
- [Snow 02](https://polyhaven.com/a/snow_02)
- [Snow 04](https://polyhaven.com/a/snow_04)

## 0.6.0 street assets

Poly Haven distributes these assets under [CC0](https://polyhaven.com/license). The three object meshes were reduced in Blender, quantized and packed into src/street-data.json in the order below. Diffuse maps were resized and encoded as WebP.

- [Concrete Road Barrier 02](https://polyhaven.com/a/concrete_road_barrier_02) by Amal Kumar
- [Trashbag](https://polyhaven.com/a/trashbag) by Benny Weimer
- [Metal Trash Can](https://polyhaven.com/a/metal_trash_can) by GurJas Studios
- [Concrete Debris](https://polyhaven.com/a/concrete_debris) by Amal Kumar
- [Cobblestone Pavement](https://polyhaven.com/a/cobblestone_pavement) by Charlotte Baglioni

## Original material for 0.6.0

The field.webp and rooms.webp atlases were made with OpenAI ImageGen for the fictional operators, fabrics and store fixtures. The crosswind.mp3 lobby theme, tide.mp3 harbour ambience and reports.mp3 weapon sounds were made with OpenAI Sound for this project.

## 0.6.1 motion capture

The data used in this project was obtained from mocap.cs.cmu.edu.
The database was created with funding from NSF EIA-0196217.

[CMU Graphics Lab](https://mocap.cs.cmu.edu/) permits use in games, including commercial products. Do not sell the motion data itself, including converted files. Bruce Hahne's BVH conversion is available from the [una-dinosauria mirror](https://github.com/una-dinosauria/cmu-mocap). This repository contains a small set of derived motion curves fitted to COW's leg segments and upper-body rig. Raw BVH files are excluded.

| Game movement | Source BVH in the mirror's data directory | Frame interval, end excluded |
| --- | --- | --- |
| Walk | 035/35_01.bvh | 116–250 |
| Jog | 002/02_03.bvh | 32–126 |
| Sprint | 127/127_07.bvh | 48–125 |
| Step back | 132/132_13.bvh | 421–586 |
| Crouched walk | 136/136_09.bvh | 550–702 |
| Jump | 016/16_01.bvh | 115–193 |

To reproduce src/capture-data.mjs put those six BVH files in one local directory. Use Python with NumPy and SciPy to run `python scripts/retarget.py /path/to/files > src/capture-data.mjs`. The cropped samples are normalized to a measured actor basis. Joint angles and positions use milliradians and millimetres. The game interpolates the clips into ankle and body targets, then resolves joint angles. It retains the original weapon-specific hand controls, slides, reloads and reactions.

## Street surfaces and building details

The facades.webp atlas uses [CC0](https://polyhaven.com/license) materials from Poly Haven. Diffuse, normal and occlusion maps were combined offline for mobile rendering.

- [Painted Worn Brick](https://polyhaven.com/a/painted_worn_brick) by Dimitrios Savva
- [Blue Plaster Weathered](https://polyhaven.com/a/blue_plaster_weathered), [Red Plaster Weathered](https://polyhaven.com/a/red_plaster_weathered) and [Worn Mossy Plaster Wall](https://polyhaven.com/a/worn_mossy_plasterwall) by Amal Kumar

## Footsteps and impacts

strides.mp3 packs 28 trimmed CC0 effects. Kenney created [Impact Sounds](https://kenney.nl/assets/impact-sounds) and [RPG Audio](https://kenney.nl/assets/rpg-audio), sourced through Boyquotes' [Impact](https://github.com/Boyquotes/kenney-impact-sounds-for-godot/tree/999dd1684873f8b020a3aa5b26e713da21688924) and [RPG](https://github.com/Boyquotes/kenney-rpg-audio-for-godot/tree/22eb79bb843bbcadcaa6ed119353a33265ffad11) archives. The wood, mud and gravel recordings by TinyWorlds and the sand footsteps by Fantozzi came from [Footfall](https://github.com/sh-ayu/Footfall/blob/2b1c5107307a1c9a51569feec51f9bc88711b083/resource_packs/FootfallSounds/CREDITS.md).

## World kit

`public/kit.bin` and `kit-*.webp` (vehicles, cargo, street furniture) were
modelled, baked and painted for COW by `tools/kit`. No outside models, brands
or photographs are used.

## Operator model

`public/soldier.bin`, `soldier-*.webp` and `arms-*.webp` are built by `tools/soldier`.
The body underneath is the MakeHuman base mesh and targets from
https://github.com/makehumancommunity/mpfb2, released under CC0 1.0. Uniform,
equipment, folds, paint and hand poses were made for COW. Fabric grain is
sampled from the project's own `field.webp`.

`public/arch.bin` and `arch-*.webp` (facades, sheds, roof equipment, cranes)
were modelled and baked for this project with `tools/kit/arch.py`,
`bakearch.py` and `composearch.py`. No outside assets are used.
