# Preparing a city block for COW Mobile

This offline tool crops an artist's Z-up Wavefront OBJ. It does not download data, build a playable level, or add assets to the game. The test uses an original synthetic block. No Helsinki mesh or texture is included.

## Helsinki source and credit

The [City of Helsinki](https://www.hel.fi/en/decision-making/information-on-helsinki/maps-and-geospatial-data/helsinki-3d) provides a textured [reality mesh](https://3d.hel.ninja/data/mesh/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Select one tile, one survey year and one level of detail. Keep the archive metadata, material files, textures and original credit notices together. The city describes the model in ETRS-GK25/N2000. Check the tile's local offset and its actual vertex coordinates before choosing bounds. The script reads OBJ coordinates directly and applies no geographic transformation.

For a published derivative, credit the City of Helsinki in the shipped asset credits. Include the dataset link, tile identifier and year, the license link, any supplied notices and the changes you made. An example for a cropped mesh is “Helsinki 3D mesh, City of Helsinki, [year and tile], CC BY 4.0. Cropped, triangulated and translated by COW Mobile.” Replace the bracketed text and list later modifications. Verify rights separately for any other model.

## Crop a tile

Run from the repository root using Python 3.10 or newer. Replace the example bounds with X minimum, Y minimum, X maximum and Y maximum from the source file. Choose a fresh output path because the OBJ and matching JSON report are replaced on each successful crop.

```sh
python3 scripts/city-tile.py work/block.obj work/crops/station.obj \
  --bounds 100 200 164 264 \
  --max-triangles 50000 --max-runs 12 \
  --credit 'City of Helsinki, Helsinki 3D mesh, https://www.hel.fi/3d, https://creativecommons.org/licenses/by/4.0/ — cropped, triangulated and translated'
```

The default origin is the crop center in XY and the lowest retained Z. For adjacent tiles already in the same source coordinates, supply a common `--origin X Y Z` to keep the pieces aligned. Add the recorded origin back to recover source positions. Convert to the game's Y-up axes during export, for example `(x, z, -y)` after rebasing.

The crop intersects triangle edges with all four boundaries and interpolates UVs and normals. It preserves winding, vertical surfaces, object names, groups, smoothing and material switches. Each `# source_face N line L` comment identifies the original one-based face and line for subsequent triangles until the next provenance comment. The JSON includes the source SHA-256 digest. Material paths are rewritten relative to the output. Keep MTL files and images at their original locations until packing.

Use UTF-8 meshes with triangular or convex planar faces. Triangulate concave faces and strip vertex colors or non-unit homogeneous weights before import. Positive and relative indices must reference existing records. The script skips lines, points and freeform geometry and lists ignored directives. It retains indexed positions, UVs and normals in memory, so process a single source tile at a time.

## Review the output

- Inspect the JSON for local extents, triangle and material counts, missing UVs or normals, missing material libraries and discarded fragments. Texture files referenced inside MTL files are not checked.
- The default thresholds are adjustable review targets. Material runs count consecutive material assignments. Actual draw calls, texture memory and frame time require measurement after export. Exit code 0 means within budget, 1 leaves an over-budget crop for inspection, and 2 indicates invalid input or an error.
- Check for baked vehicles, reflections, holes and blocked openings. Replace close-up facades, make collision and navigation meshes, author interiors, pack textures and profile the level before use. Aerial imagery can capture parked objects as part of the street.

Run `python3 test/city-tile.test.py` offline to verify crop area, face winding, adjacent seams, material groups, UVs, normals, source references, negative indices, budget rejection and malformed input.

## Reproduce the Amsterdam comparison

The [3DBAG v20261215 tile 9-430-594](https://data.3dbag.nl/v20261215/tiles/9/430/594/9-430-594-obj.zip) works with this importer. [© 3DBAG by tudelft3d and 3DGI](https://docs.3dbag.nl/en/copyright/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The two models were cropped, triangulated and rebased for comparison. The viewer in the design book also quantizes the coordinates to centimeters and adds illustrative shading. This sample is separate from the playable maps.

Download the archive to a working folder outside the repository. Point the script at that file and a new destination folder. It checks the archive against the published tile index and uses Python's standard library.

```sh
python3 scripts/compare-city.py /tmp/9-430-594-obj.zip /tmp/cow-amsterdam
```

The 240 × 240 meter crop contains 191 building objects. The detailed roofs use 37,846 triangles and the simplified model uses 8,507. Both retain the original block pattern. No facade texture coordinates, enterable rooms or interaction states come with this geometry. A city artist must author those and review exterior shell coverage. Apply the linked dataset credit to any distributed derivative.
