"""TerraClimate step (ctw/terraclimate.py): the v1.1 file layout, pixel windows and grid checks. No network."""
import netCDF4
import numpy as np
import pytest
from ctw import terraclimate as TC

ROW0, ROWS = 254, 4143                                     # v1.1 files: 81.53 N to 56.57 S on the 1/30 degree grid


def fake_file(path, rows=6, cols=TC.NLON, first=ROW0, months=12, shift=-0.5 / 3600):
    with netCDF4.Dataset(path, "w") as ds:
        for n, k in (("time", months), ("lat", rows), ("lon", cols)):
            ds.createDimension(n, k)
        ds.createVariable("lat", "f8", ("lat",))[:] = TC.LAT[first:first + rows] + shift
        ds.createVariable("lon", "f8", ("lon",))[:] = TC.LON[:cols] + shift
        v = ds.createVariable("tmax", "i2", ("time", "lat", "lon"), fill_value=-32768)
        v.scale_factor, v.add_offset = 0.01, -99.0
        v.set_auto_maskandscale(False)
        raw = np.full((months, rows, cols), -32768, "i2")
        raw[:, 2, 100] = 9900 + 100 * np.arange(months)     # 0, 1, 2 ... degrees C
        v[:] = raw
    return path


def test_grid_matches_the_published_files():
    assert TC.LAT[ROW0] == pytest.approx(81.516528, abs=2e-4) and TC.LAT[ROW0 + ROWS - 1] == pytest.approx(-56.550139, abs=2e-4)
    assert TC.LON[0] == pytest.approx(-179.983472, abs=2e-4) and TC.LON[-1] == pytest.approx(179.983194, abs=2e-4)
    assert TC.NLAT % TC.B == 0 and TC.NLAT // TC.B == 360 and TC.NLON // TC.B == 720       # whole 0.5 degree blocks


def test_read_months_scales_masks_and_places_rows(tmp_path):
    got = dict(TC.read_months(fake_file(tmp_path / "a.nc"), "tmax"))
    assert sorted(got) == list(range(12))
    for m, a in got.items():
        assert a.shape == (TC.NLAT, TC.NLON) and np.isfinite(a).sum() == 1
        assert a[ROW0 + 2, 100] == pytest.approx(m, abs=1e-4)


def test_other_grids_and_short_years_are_refused(tmp_path):
    lon24 = -180 + (np.arange(8640) + 0.5) / 24                                             # the v1.0 grid
    with pytest.raises(RuntimeError, match="grid changed"):
        TC.first_row(90 - (np.arange(4320) + 0.5) / 24, lon24)
    with pytest.raises(RuntimeError, match="grid changed"):
        TC.first_row(TC.LAT[ROW0:ROW0 + ROWS][::-1], TC.LON)                                # south to north
    with pytest.raises(RuntimeError, match="11 months"):
        list(TC.read_months(fake_file(tmp_path / "b.nc", months=11), "tmax"))


def test_windows_are_centred_and_wide_enough():
    lat, lon = np.array([35.78, -33.87, 71.29, -16.81]), np.array([-78.64, 151.21, -156.8, 179.999])
    II, JJ, DD = TC.neighbourhoods(lat, lon)
    c = (II.shape[1] // 2, II.shape[2] // 2)
    assert (DD.reshape(4, -1).argmin(1) == c[0] * II.shape[2] + c[1]).all()                 # nearest pixel in the middle
    assert DD[:, :, 0].min() > 9 and DD[:, 0].min() > 16 and (JJ >= 0).all() and (JJ < TC.NLON).all()
