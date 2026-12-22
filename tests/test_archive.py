"""The archived 1991-2020 baseline (ctw/archive.py, data/baseline_v10.npz). No network."""
import numpy as np
import pandas as pd
import pytest
from ctw import archive as AR, common as C, era5 as ERA5, terraclimate as TC
from ctw.species import climstack as S

RNG = np.random.default_rng(3)
FILE = C.DATA / "baseline_v10.npz"


@pytest.mark.parametrize("v, x, tol", [("tmax", RNG.uniform(-60, 50, 999), 0.0026), ("tmin", RNG.uniform(-70, 40, 999), 0.0026),
                                       ("ppt", RNG.uniform(0, 3000, 999), None), ("vap", RNG.uniform(0.005, 4.5, 999), None)])
def test_packing_keeps_the_values_and_the_gaps(v, x, tol):
    x = np.r_[x, np.nan, 0.0 if v == "ppt" else 0.5]
    y = AR.unpack(v, AR.pack(v, x))
    assert np.isnan(y[-2]) and np.isfinite(np.delete(y, -2)).all()
    ok = np.isfinite(x)
    assert (np.abs(y - x)[ok] <= (tol if tol else 0.0002 * (x[ok] + 1))).all()


def test_stored_models_measure_distances_like_the_originals():
    L = C.floor_icv(RNG.normal(size=(30, 14)) @ RNG.normal(size=(14, 14)), 0.1)[0]
    X = RNG.normal(size=(50, 14)) * 3
    sd = C.detrend(L).std(0, ddof=1)
    for m, M in ((C.ShrinkSigmaModel(L), None), (C.TruncSigmaModel(L, 0.01), 14)):
        mat = (m.M() if M is None else m.M(M)).astype("float32")
        s = AR.StoredSigmaModel(mat, sd)
        assert s.k == m.k
        a, b = np.sqrt((m.project(X) ** 2).sum(1)), np.sqrt((s.project(X) ** 2).sum(1))
        assert b == pytest.approx(a, rel=1e-5)
        cov = lambda q: (q.V * q.pc_sd ** 2) @ q.V.T                                  # what baselines.sigma_on reads
        assert cov(s) == pytest.approx(cov(m), rel=1e-4, abs=1e-5)


def make_tiles(folder, land, val):
    """basem_rRcC.npz tiles for the land pixels {(row, col)} with values val(var, month, pixel), and the archive's humidity arrays."""
    zero = {v: 0.0 for v in S.MONTHLY if v not in AR.VARS}
    for r in range(4):
        for c in range(4):
            order = sorted(q for q in land if q[0] // AR.TH == r and q[1] // AR.TW == c)
            m = np.zeros((AR.TH, AR.TW), bool)
            for i, j in order:
                m[i - r * AR.TH, j - c * AR.TW] = True
            S.save_basem(folder / f"basem_r{r}c{c}.npz", f"r{r}c{c}", m,
                         {v: np.array([[zero[v] if v in zero else val(v, k, q) for q in order] for k in range(12)]).reshape(12, -1) for v in S.MONTHLY})
    e = np.full((4, AR.NY, AR.NX), np.nan, "float32")
    for s, months in enumerate(C.SEASONS):
        for q in land:
            e[(s, *q)] = np.mean([val("vap", k - 1, q) for k in months])
    cells = np.unique([(i // 12) * 720 + j // 12 for i, j in land])
    hl, hv = AR.pack_humidity(e)
    return dict(h_land=hl, h_vap=hv, w_cells=cells, w_vap=AR.pack("vap", np.array([[1 + 0.1 * k] * len(cells) for k in range(12)])))


def test_new_place_across_a_tile_edge(tmp_path):
    lat, lon = 45.01, -90.01                                                          # tile corner: rows 1079/1080, columns 2159/2160
    i0, j0 = int((90 - lat) * 24), int((lon + 180) * 24)
    land = {(i, j) for i in range(i0 - 12, i0 + 13) for j in range(j0 - 12, j0 + 13) if (i + j) % 5}
    val = lambda v, m, q: {"tmax": 20 + m + 0.01 * (q[0] - i0), "tmin": 5 + m, "ppt": 50 + m + (q[1] - j0), "vap": 1 + 0.1 * m}[v]
    z = make_tiles(tmp_path, land, val)
    cfg = C.config(); cfg["sources"]["baseline_tiles"] = str(tmp_path / "{name}")
    mon, cells, box, bl = AR.from_tiles(cfg, [lat], [lon], z)
    a = np.full((AR.NY, AR.NX), np.nan)
    for q in land:
        a[q] = val("ppt", 3, q)
    II, JJ, DD = TC.neighbourhoods([lat], [lon], 24, (4, 6))
    assert len(np.unique((II // AR.TH) * 4 + JJ // AR.TW)) == 4                        # the window really spans four tiles
    assert mon["ppt"][0, 3] == pytest.approx(TC.place_means(a[II, JJ], DD)[0], rel=5e-4)
    assert mon["tmin"][0] == pytest.approx(5 + np.arange(12), abs=0.003)
    assert mon["vap"][0] == pytest.approx(1 + 0.1 * np.arange(12), rel=2e-3)          # seasonal level and the months within it
    want, share = ERA5.box_means(a, *ERA5.box_pixels(cells, 6.0))
    ok = np.isfinite(want)
    assert ok.any() and box["ppt"][3][ok] == pytest.approx(want[ok], rel=5e-4) and bl == pytest.approx(share)
    assert box["vap"][6][ok] == pytest.approx(1.6, rel=2e-3)


def test_place_means_falls_back_to_the_nearest_land():
    blk = np.full((2, 3, 3), np.nan); DD = np.tile(np.arange(9.0).reshape(3, 3) * 4, (2, 1, 1))
    blk[0, 0, :2] = 1, 3; blk[0, 2, 2] = 99; blk[1, 2, 1:] = 7, 8                       # place 1: nothing within 10 km
    assert TC.place_means(blk, DD).tolist() == [2, 7]


@pytest.fixture(scope="module")
def arc():
    return C.load(FILE)


def step_output(n):
    return {v: dict(series=np.zeros((n, 2, 12)), years=np.array([2019, 2020])) for v in AR.VARS}


def test_every_place_is_in_the_archive_and_stays_in_order(arc):
    T = C.targets()
    tc, row = AR.overlay(C.config(), T, step_output(len(T)), arc)
    known = row >= 0
    assert known.sum() >= 2386 and len(np.unique(row[known])) == known.sum()
    assert np.isfinite(np.stack([tc[v]["base"][known] for v in AR.VARS])).all()
    assert (np.isfinite(tc["tmax"]["normals05"][0]).sum(), np.isfinite(tc["vap"]["laea"][0]).sum()) == (64958, 97488)
    P = T.sample(40, random_state=1)                                                  # any order of places, any subset
    tc2, _ = AR.overlay(C.config(), P, step_output(40), arc)
    assert np.array_equal(tc2["ppt"]["base"], tc["ppt"]["base"][P.index])


def test_the_archive_holds_the_published_station_like_values(arc):
    """Two well-known climates, so a scrambled or rescaled file cannot pass: Cairo (dry, hot) and Singapore (wet, even)."""
    T = C.targets(); tc, _ = AR.overlay(C.config(), T, step_output(len(T)), arc)
    k = {n: int(np.where(T.label.values == n)[0][0]) for n in ("Cairo, Egypt", "Singapore, Singapore")}
    c, s = k["Cairo, Egypt"], k["Singapore, Singapore"]
    assert 33 < tc["tmax"]["base"][c, 6] < 37 and tc["ppt"]["base"][c].sum() < 60
    assert 1800 < tc["ppt"]["base"][s].sum() < 3000 and np.ptp(tc["tmax"]["base"][s]) < 3 and 2.7 < tc["vap"]["base"][s].mean() < 3.4


def test_settings_the_archive_cannot_serve_are_refused(arc):
    T = C.targets().head(2)
    cfg = C.config(); cfg["baseline"]["years"] = [2001, 2030]
    with pytest.raises(ValueError, match="1991-2020"):
        AR.overlay(cfg, T, step_output(2), arc)
    with pytest.raises(ValueError, match="pet"):
        AR.overlay(C.config(), T, dict(step_output(2), pet={}), arc)
    with pytest.raises(ValueError, match="matched measures"):
        AR.variability(C.config(), [0], np.arange(12), arc)
    cfg = C.config(); cfg["baseline"]["archive"] = ""
    tc = step_output(2)
    assert AR.overlay(cfg, T, tc) == (tc, None)
