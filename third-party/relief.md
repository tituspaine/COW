# White Meridian

United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey. Mapzen Terrain Tiles on AWS, Terrarium z12. Source data sampled near Yosemite Valley, California on 28 December 2026. The fictional terrain compresses horizontal and vertical distances separately. The data only shapes distant scenery outside the match boundary.

* [Terrain Tiles distribution](https://registry.opendata.aws/terrain-tiles/)
* [Source credits and conditions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
* [USGS copyright and credits](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits)

Run `python scripts/relief.py` from the repository root to regenerate the packed 304 by 26 elevation grid. No tile service is contacted by players.
