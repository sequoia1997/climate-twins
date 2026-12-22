"""The archived present-day baseline: the final edition of TerraClimate v1.0 (Abatzoglou et al. 2018), 1991-2020.

The v1.0 files are no longer served, and v1.1 is further from weather stations for temperature and precipitation, so the
baseline is kept in the repository (data/baseline_v10.npz) and the yearly v1.1 files supply only the change since 1991-2020
("already happening"). How the file was made and checked: docs/baseline-archive/README.md.

  data/baseline_v10.npz   monthly normals at every place, on the 0.5° world grid, on the North American 15 km grid (humidity)
                          and in the ERA5 cells of the baseline check; each place's year-to-year variability matrices; and
                          seasonal humidity on a 1/12° land grid
  basem_rRcC.npz          temperature and precipitation normals on the native 1/24° land grid, in 4 x 4 tiles (release files
                          shared with the Organisms side, config [sources] baseline_tiles)

The tiles and the 1/12° humidity are read only for places added after the archive was made.

Such a place takes its normals from the tiles and its year-to-year variability from the v1.1 series: the two versions share
nearly the same year-to-year anomalies (seasonal standard deviations agree within about 1% at most places)."""
from __future__ import annotations
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
from . import common as C
from . import era5 as ERA5
from . import terraclimate as TC

VARS = ("tmax", "tmin", "ppt", "vap")
NY, NX = 4320, 8640                                          # the native 1/24° grid
PER, TH, TW = 24, 1080, 2160                                 # pixels per degree; tile height and width in pixels
HB = 2                                                       # native pixels to a side of a 1/12° humidity cell
NAN16 = -32768


# --------------------------------------------------------------------------- packing: 0.005 °C, 0.02% of (mm + 1), 0.03% of kPa
def pack(v, x):
    x = np.asarray(x, "float64")
    with np.errstate(invalid="ignore", divide="ignore"):
        q = x * 200 if v in ("tmax", "tmin") else np.log1p(x) * 5000 - 32767 if v == "ppt" else np.log(np.maximum(x, 1e-4)) * 3000
    ok = np.isfinite(q)
    q = np.round(np.where(ok, q, 0))
    if np.abs(q).max(initial=0) > 32767:
        raise ValueError(f"{v}: outside the packed range")
    return np.where(ok, q, NAN16).astype("int16")


def unpack(v, q):
    q = np.asarray(q)
    x = q.astype("float64")
    x = x / 200 if v in ("tmax", "tmin") else np.expm1((x + 32767) / 5000) if v == "ppt" else np.exp(x / 3000)
    return np.where(q == NAN16, np.nan, x)


class StoredSigmaModel:
    """A variability model rebuilt from its stored projection matrix M = diag(1/sd) V diag(1/pc_sd) (zero columns: dropped
    components). Same interface as common.ShrinkSigmaModel and TruncSigmaModel."""
    alpha = float("nan")

    def __init__(self, M, sd):
        M = np.asarray(M, "float64")
        self.sd = np.asarray(sd, "float64")
        W = self.sd[:, None] * M[:, np.abs(M).max(0) > 0]
        n = np.sqrt((W ** 2).sum(0))
        self.V, self.pc_sd, self.k = W / n, 1 / n, W.shape[1]
        self._M = M

    def project(self, X):
        return np.atleast_2d(X) @ self._M[:, :self.k]

    def M(self, p=None):
        return self._M


# --------------------------------------------------------------------------- places added later
def tile_path(cfg, r, c) -> Path:
    src = cfg["sources"]["baseline_tiles"].format(name=f"basem_r{r}c{c}.npz")
    return C.download(src, C.work("downloads", f"basem_r{r}c{c}.npz")) if src.startswith("http") else Path(src)


def tile_values(cfg, rows, cols, z):
    """{var: (12, *rows.shape)} monthly normals of the native pixels (rows, cols), NaN over sea: temperature and precipitation
    from the tiles, humidity from the archive z."""
    from .species import climstack as S
    out = {v: np.full((12,) + rows.shape, np.nan) for v in VARS}
    t = (rows // TH) * 4 + cols // TW
    for k in np.unique(t):
        r, c = divmod(int(k), 4)
        with np.load(tile_path(cfg, r, c), allow_pickle=False) as f:
            land = S.unpack_mask(f["land_packed"]).ravel()
            pos = np.cumsum(land) - 1
            here = t == k
            px = (rows[here] - r * TH) * TW + cols[here] - c * TW
            on = land[px]
            for v in ("tmax", "tmin", "ppt"):
                scale, dt = S.MONTHLY[v]
                q = f[v][:, pos[px[on]]]
                x = np.full((12, px.size), np.nan)
                x[:, on] = np.where(q == S._reserved(dt), np.nan, q * float(scale))
                out[v][:, here] = x
    on = np.isfinite(out["tmax"][0])
    out["vap"][:, on] = humidity(z, rows[on], cols[on])
    return out


def humidity(z, rows, cols):
    """(12, n) monthly vapour pressure (kPa) of native land pixels: the seasonal mean of the pixel's 1/12° cell, spread over the
    season's months as in the nearest cell of the 0.5° grid."""
    hx = NX // HB
    land = np.unpackbits(z["h_land"])[:hx * NY // HB].astype(bool)
    pos = (np.cumsum(land) - 1)[(rows // HB) * hx + cols // HB]
    cell, back = np.unique((rows // 12) * 720 + cols // 12, return_inverse=True)
    at = lambda i: C.unit_xyz(90 - (i // 720 + 0.5) / 2, -180 + (i % 720 + 0.5) / 2)
    near = cKDTree(at(z["w_cells"])).query(at(cell))[1]
    w = unpack("vap", z["w_vap"][:, near])
    e = np.exp(np.cumsum(z["h_vap"], 1, dtype="int32")[:, pos] / 1000)
    out = np.empty((12, len(rows)))
    for s, months in enumerate(C.SEASONS):
        m = [k - 1 for k in months]
        out[m] = (w[m] / w[m].mean(0))[:, back] * e[s]
    return out


def pack_humidity(e):
    """h_land, h_vap from native seasonal means e (4, 4320, 8640), NaN over sea: means over 1/12° cells, log scale (0.1%), stored
    as differences along the land cells (a third smaller)."""
    a = e.reshape(4, NY // HB, HB, NX // HB, HB)
    n = np.isfinite(a[0]).sum((1, 3))
    m = np.nansum(a, (2, 4), dtype="float64")[:, n > 0] / n[n > 0]
    q = np.round(np.log(m) * 1000).astype("int32")
    return np.packbits(n > 0), np.diff(q, axis=1, prepend=0).astype("int16")


def from_tiles(cfg, lat, lon, z, values=None):
    """Normals of new places, made exactly as the archive's: {var: (n, 12)} 10 km means, and the ERA5-cell means
    (cells (m,), {var: (12, m)}, land share (m,))."""
    values = values or tile_values
    II, JJ, DD = TC.neighbourhoods(lat, lon, PER, (4, 6))
    px = values(cfg, II, JJ, z)
    mon = {v: np.stack([TC.place_means(px[v][m], DD) for m in range(12)], 1) for v in VARS}
    cells = ERA5.candidate_cells(lat, lon, ERA5.land_params(cfg)[1])
    R, Cc, W = ERA5.box_pixels(cells, PER / 4)
    bx = values(cfg, np.clip(R, 0, NY - 1), Cc, z)
    got = {v: [ERA5.weighted(bx[v][m], W) for m in range(12)] for v in VARS}
    return mon, cells, {v: np.stack([g[0] for g in got[v]]) for v in VARS}, got["tmax"][0][1]


# --------------------------------------------------------------------------- the baseline the matching step uses
def key(lat, lon):
    return [(round(float(a), 4), round(float(b), 4)) for a, b in zip(lat, lon)]


def overlay(cfg, T, tc, z=None):
    """(tc, row): the TerraClimate step's output with every 1991-2020 normal replaced by the archive's ("base" is new: the
    monthly normals at the places, (NT, 12)); its yearly series stay, for the recent change. row (NT,) is each place's row
    in the archive, -1 for places added later. Without [baseline] archive nothing is replaced and row is None."""
    if not cfg["baseline"].get("archive"):
        return tc, None
    extra = set(tc) - set(VARS)
    if extra:
        raise ValueError(f"the archived baseline has no {', '.join(sorted(extra))}: set [baseline] archive = \"\" in config.toml to try extra "
                         "measures (the whole baseline then comes from the current TerraClimate version)")
    if list(cfg["baseline"]["years"]) != [1991, 2020]:
        raise ValueError("the archived baseline covers 1991-2020: set [baseline] archive = \"\" to use other years")
    z = C.load(C.ROOT / cfg["baseline"]["archive"]) if z is None else z
    where = {k: i for i, k in enumerate(key(z["lat"], z["lon"]))}
    row = np.array([where.get(k, -1) for k in key(T.lat.values, T.lon.values)])
    new = row < 0
    cells, bland = z["box_cells"].astype("int64"), z["box_land"]
    mon = {v: unpack(v, z["mon_" + v])[row] for v in VARS}
    box = {v: unpack(v, z["box_" + v]) for v in VARS}
    if new.any():
        C.log.info("archived baseline: %d places added since, read from the native grid: %s", int(new.sum()), T.label[new].tolist()[:20])
        m2, c2, b2, l2 = from_tiles(cfg, T.lat.values[new], T.lon.values[new], z)
        for v in VARS:
            mon[v][new] = m2[v]
        add = ~np.isin(c2, cells)
        order = np.argsort(np.r_[cells, c2[add]])
        cells, bland = np.r_[cells, c2[add]][order], np.r_[bland, l2[add]][order]
        box = {v: np.concatenate([box[v], b2[v][:, add]], 1)[:, order] for v in VARS}
    ny, nx = z["land05"].shape
    g = cfg["grids"]
    out = {}
    for v in VARS:
        w = np.full((12, ny * nx), np.nan)
        w[:, z["w_cells"]] = unpack(v, z["w_" + v])
        out[v] = dict(tc[v], base=mon[v], normals05=w.reshape(12, ny, nx), land05=z["land05"] / 144.0,
                      box_cells=cells, box_normals=box[v], box_land=bland)
    na = np.full((12, g["na_ny"] * g["na_nx"]), np.nan)
    na[:, z["na_cells"]] = unpack("vap", z["na_vap"])
    out["vap"]["laea"] = na.reshape(12, g["na_ny"], g["na_nx"])
    C.log.info("archived baseline: %d of %d places, %d world cells, %d North American cells", int((~new).sum()), len(T), len(z["w_cells"]), len(z["na_cells"]))
    return out, row


def variability(cfg, row, midx, z=None):
    """{place: (shrinkage model, truncated model, year-to-year SD of the 16 measures, how many of them were lifted to the
    variability floor)} for the places in the archive."""
    z = C.load(C.ROOT / cfg["baseline"]["archive"]) if z is None else z
    if z["midx"].tolist() != list(midx):
        raise ValueError("the archived variability was made for other matched measures: set [baseline] archive = \"\"")
    sd = z["icvsd"].astype("float64")
    return {k: (StoredSigmaModel(z["Msh"][i], sd[i][midx]), StoredSigmaModel(z["Mtr"][i], sd[i][midx]), sd[i], int(z["floored"][i])) for k, i in enumerate(row) if i >= 0}
