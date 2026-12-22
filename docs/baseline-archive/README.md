# The archived 1991-2020 baseline

Every present climate and every match on the Places side starts from TerraClimate version 1.0 (Abatzoglou et al. 2018,
[doi:10.1038/sdata.2017.191](https://doi.org/10.1038/sdata.2017.191)). In November 2026 version 1.1 replaced it and the 1.0
server stopped answering. Against weather-station averages for 1991-2020 (WMO Member Nations 2023,
[doi:10.25921/800j-vn07](https://doi.org/10.25921/800j-vn07)), the final edition of 1.0 is the closer of the two, so its
averages are kept here. Version 1.1 ([doi:10.5281/zenodo.23961197](https://doi.org/10.5281/zenodo.23961197)) supplies only the
change in the most recent ten years.

Median absolute difference from stations, over stations and seasons, for the 0.5 degree cell each station sits in:

| | Stations | 1.0, final edition | 1.1 |
|---|---|---|---|
| Daily high | 4,763 | 0.58 °C | 1.41 °C |
| Daily low | 4,821 | 0.70 °C | 1.06 °C |
| Precipitation | 5,206 | 10.4% | 12.3% |
| Dewpoint | 3,349 | 0.69 °C | 0.67 °C |

Version 1.0 starts from maps drawn partly from station records, which helps it in this test.

## Files

- `data/baseline_v10.npz`: what the rebuild reads. Monthly averages at every place, on the 0.5 degree world grid, on the North
  American 15 km grid (humidity only) and in the ERA5 cells of the baseline check, each place's year-to-year variability, and
  seasonal humidity for all land at 1/12 degree.
- `basem_r0c0.npz` to `basem_r3c3.npz`, in the `species-pilot-data` release (also used by the Organisms side): temperature and
  precipitation averages for every land pixel at 1/24 degree. The rebuild downloads the one or two it needs when a place has
  been added. **Keep that release.**
- `data/chirps_v2.npz`: monthly CHIRPS v2.0 precipitation for 1990-2020 at every place (Funk et al. 2015,
  [doi:10.1038/sdata.2015.66](https://doi.org/10.1038/sdata.2015.66); public domain), downloaded on 22 December 2026. It is not
  part of the baseline: it is the independent check on precipitation. Its server did not answer the monthly check in December
  2026 and stopped partway through a test rebuild, and the years are fixed, so the rebuild downloads CHIRPS only for places
  added since.

## Where each part came from

| Part | Source |
|---|---|
| Daily high, daily low, precipitation | `basem_*.npz` in the `species-pilot-data` release, made from the 1.0 files on 10 October 2026 |
| Humidity, level | This site's data release of 1 October 2026 (seasonal dewpoints of every place and grid cell) |
| Humidity, pattern within a season and within a 0.5 degree cell | The public copy of an earlier 1.0 edition on the Microsoft Planetary Computer, scaled to that level |
| Year-to-year variability | The same data release, which stores each place's variability matrices in full precision |

A place added after the archive was made takes its averages from those tiles and the 1/12 degree humidity, and its year-to-year
variability from the 1.1 series. Rebuilt this way, the existing world places come out within 0.02 °C for temperature and
typically within 0.03 °C for dewpoint.

`build.py` in this folder made the archive. The yearly rebuild never runs it.
