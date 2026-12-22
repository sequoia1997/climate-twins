"""TerraClimate v1.1 (Abatzoglou et al.), monthly, 1/30°. With an archived baseline (config [baseline] archive, ctw/archive.py) only
the yearly series at the places is used, for the change since 1991-2020. One pass per variable over its yearly global files gives:
  normals05   (12, 360, 720)  baseline-period monthly normals on the 0.5° world grid (block means of land pixels)
  land05      (360, 720)      land fraction of each 0.5° cell
  series      (NT, ny, 12)    10 km neighbourhood mean at every place, for every year (Dec of year 0 feeds DJF)
  laea        (12, ny, nx)    baseline normals sampled at the North American 15 km grid cells (vap, and the optional
                              extras pet and srad: AdaptWest has none of them, so North America uses TerraClimate)
  box_cells   (n,)            flat indices (i * 1440 + j) of the 0.25° ERA5 cells that can be a place's ERA5 land cell
  box_normals (12, n)         baseline monthly normals averaged over the land pixels inside each of those cells (7.5 x 7.5
                              pixels, edge pixels by the share inside): the matched-resolution side of the ERA5 check
  box_land    (n,)            share of those pixels that are land
Files are fetched one year ahead of processing and deleted after use; progress is checkpointed after every year."""
from __future__ import annotations
import os, queue, threading, time
import netCDF4
import numpy as np
from pyproj import Transformer
from . import common as C
from . import era5 as ERA5

PER = 30                                      # pixels per degree
NLAT, NLON, B = 180 * PER, 360 * PER, PER // 2     # full globe; the files stop at 81.5 N and 56.6 S (read_months fills in)
LAEA_VARS = ("vap", "pet", "srad")            # variables also sampled on the North American 15 km grid
LAT = 90 - (np.arange(NLAT) + 0.5) / PER
LON = -180 + (np.arange(NLON) + 0.5) / PER


def first_row(lat, lon) -> int:
    """Row of the full 1/30° grid that a file's first latitude falls on, after checking that the file is on that grid
    (its coordinates sit half an arc-second off, as in CHELSA) and runs north to south."""
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    r0 = int(round((90 - lat[0]) * PER - 0.5))
    ok = len(lon) == NLON and np.abs(lon - LON).max() < 0.1 / PER and r0 >= 0 and r0 + len(lat) <= NLAT
    if not ok or np.abs(lat - LAT[r0:r0 + len(lat)]).max() > 0.1 / PER:
        raise RuntimeError(f"TerraClimate grid changed: {len(lat)} x {len(lon)}, from {lat[0]}, {lon[0]}")
    return r0


def read_months(path, var):
    """Yield (month, (NLAT, NLON) float32 field, NaN over sea and outside the file's rows). The packed integers are read in
    one go: a chunk holds all 12 months, so reading month by month would unpack every chunk 12 times."""
    with netCDF4.Dataset(path) as ds:
        v = ds[var]
        v.set_auto_maskandscale(False)
        r0 = first_row(ds["lat"][:], ds["lon"][:])
        fill, k, c = v._FillValue, float(getattr(v, "scale_factor", 1.0)), float(getattr(v, "add_offset", 0.0))
        raw = v[:]
    if raw.shape[0] != 12:
        raise RuntimeError(f"{path}: {raw.shape[0]} months")
    for m in range(12):
        a = np.full((NLAT, NLON), np.nan, "float32")
        x = raw[m]
        a[r0:r0 + x.shape[0]] = np.where(x == fill, np.nan, x * np.float32(k) + np.float32(c))
        yield m, a


def latest_year(cfg) -> int:
    """Latest year whose TerraClimate files exist (TerraClimate publishes whole years). The rebuild's plan job
    asks once and passes the answer on in CTW_TC_LATEST. Server hiccups are retried with growing waits."""
    import os
    if os.environ.get("CTW_TC_LATEST"):
        return int(os.environ["CTW_TC_LATEST"])
    if cfg["recent"]["end"] != "auto":
        return int(cfg["recent"]["end"])
    y = time.gmtime().tm_year
    s = C.http()
    for yy in range(y, y - 4, -1):
        url = cfg["sources"]["terraclimate"].format(v="tmax", y=yy)
        for attempt in range(8):
            try:
                r = s.head(url, timeout=60, allow_redirects=True)
                break
            except Exception as e:  # noqa: BLE001 - connection refused, timeouts: wait and try again
                wait = min(300, 20 * 2 ** attempt)
                C.log.warning("TerraClimate not answering (%s); retry in %ss", e, wait)
                time.sleep(wait)
        else:
            raise RuntimeError("TerraClimate server unreachable")
        if r.status_code == 200:
            return yy
    raise RuntimeError("no recent TerraClimate year found")


def neighbourhoods(lat, lon, per=PER, half=(5, 8)):
    """Pixel windows around each place on a grid of per pixels per degree (by default 11 x 17: 18 km north and south, at least
    9 km east and west) and the pixels' distances (km)."""
    II, JJ, DD = [], [], []
    for la, lo in zip(lat, lon):
        i0, j0 = int(round((90 - la) * per - 0.5)), int(round((lo + 180) * per - 0.5))
        ii, jj = np.mgrid[i0 - half[0]:i0 + half[0] + 1, j0 - half[1]:j0 + half[1] + 1]
        ii = np.clip(ii, 0, 180 * per - 1)
        jj = np.mod(jj, 360 * per)
        II.append(ii); JJ.append(jj)
        dla, dlo = 90 - (ii + 0.5) / per - la, (-180 + (jj + 0.5) / per - lo + 180) % 360 - 180
        DD.append(6371 * np.hypot(np.radians(dla), np.radians(dlo) * np.cos(np.radians(la))))
    return np.array(II), np.array(JJ), np.array(DD)


def place_means(blk, DD):
    """Mean of the land pixels within 10 km of each place, or its nearest land pixel (blk and DD: (n, rows, columns))."""
    ok = np.isfinite(blk)
    sel = ok & (DD <= 10)
    for k in np.where(~sel.any((1, 2)) & ok.any((1, 2)))[0]:           # no land within 10 km: nearest land pixel
        sel[k].flat[np.argmin(np.where(ok[k], DD[k], np.inf))] = True
    n = sel.sum((1, 2))
    return np.where(n > 0, np.where(sel, blk, 0).sum((1, 2)) / np.maximum(n, 1), np.nan)


def laea_pixels(cfg, per=PER):
    """Nearest pixel (plus its 3x3 neighbours) for every North American 15 km cell centre, on a grid of per pixels per degree."""
    g = cfg["grids"]
    nx, ny, cm = g["na_nx"], g["na_ny"], g["na_cell_m"]
    xc = g["na_x0"] + (np.arange(nx) + 0.5) * cm
    yc = g["na_y0"] - (np.arange(ny) + 0.5) * cm
    X, Y = np.meshgrid(xc, yc)
    lon, lat = Transformer.from_crs(g["na_crs"], "EPSG:4326", always_xy=True).transform(X.ravel(), Y.ravel())
    i0 = np.clip(np.round((90 - lat) * per - 0.5).astype(int), 1, 180 * per - 2)
    j0 = np.round((lon + 180) * per - 0.5).astype(int)
    di, dj = np.meshgrid([-1, 0, 1], [-1, 0, 1], indexing="ij")
    return (i0[:, None] + di.ravel()[None]), np.mod(j0[:, None] + dj.ravel()[None], 360 * per), (ny, nx)


def run(var: str, cfg=None):
    cfg = cfg or C.config()
    T = C.targets()
    y_end = latest_year(cfg)
    b0, b1 = cfg["baseline"]["years"]
    y_first = b0 - 1                                            # December of b0-1 feeds the first winter
    years = list(range(y_first, y_end + 1))
    if C.SMOKE:
        years = [y for y in years if y <= y_first + 6] + [y for y in (y_end - 1, y_end) if y > y_first + 6]
    if os.environ.get("CTW_TC_YEARS"):                          # explicit year range (smoke workflows)
        a, b = os.environ["CTW_TC_YEARS"].split("-")
        years = list(range(int(a), int(b) + 1))
    base_years = [y for y in years if b0 <= y <= b1]
    out_f = C.work("terraclimate", f"{var}.npz")
    ck = C.work("terraclimate", f"{var}.ckpt.npz")
    II, JJ, DD = neighbourhoods(T.lat.values, T.lon.values)
    LI = LJ = shp = None
    if var in LAEA_VARS:
        LI, LJ, shp = laea_pixels(cfg)
    bcells = ERA5.candidate_cells(T.lat.values, T.lon.values, ERA5.land_params(cfg)[1])    # ERA5 cells for the matched check
    BR, BC, BW = ERA5.box_pixels(bcells)
    NY, NX = NLAT // B, NLON // B
    if ck.exists():
        d = C.load(ck)
        acc, lacc, series, land, done = d["acc"], d["lacc"], d["series"], d["land"], set(d["done"].tolist())
        if land.ndim == 0:
            land = None
        if "box_acc" in d and d["box_acc"].shape[1] == len(bcells):
            bacc, bn, bland = d["box_acc"], d["box_n"], d["box_land"]
        else:
            C.log.warning("terraclimate checkpoint without matching box normals: they cover only the years still to do")
            bacc, bn, bland = np.zeros((12, len(bcells))), np.zeros((12, len(bcells))), np.full(len(bcells), np.nan)
    else:
        acc = np.zeros((12, NY, NX)); lacc = np.zeros((12, LI.shape[0])) if LI is not None else np.zeros(0)
        series = np.full((len(T), len(years), 12), np.nan, "float32"); land = None; done = set()
        bacc, bn, bland = np.zeros((12, len(bcells))), np.zeros((12, len(bcells))), np.full(len(bcells), np.nan)
    todo = [y for y in years if y not in done]
    url = cfg["sources"]["terraclimate"]
    q: queue.Queue = queue.Queue(maxsize=1)

    def fetch():
        for y in todo:
            q.put((y, C.download(url.format(v=var, y=y), C.work("tmp", f"tc_{var}_{y}.nc"))))
        q.put(None)

    threading.Thread(target=fetch, daemon=True).start()
    t0 = time.time()
    while (item := q.get()) is not None:
        y, path = item
        yi = years.index(y)
        for m, a in read_months(path, var):
            series[:, yi, m] = place_means(a[II, JJ], DD)
            if y in base_years:
                bm, bfrac = ERA5.box_means(a, BR, BC, BW)
                got = np.isfinite(bm)
                bacc[m] += np.where(got, bm, 0.0); bn[m] += got
                if not np.isfinite(bland).any():
                    bland = bfrac
                a4 = a.reshape(NY, B, NX, B)
                cnt = np.isfinite(a4).sum((1, 3))
                with np.errstate(invalid="ignore"):
                    acc[m] += np.nansum(a4, axis=(1, 3)) / np.maximum(cnt, 1)
                if land is None:
                    land = cnt / B ** 2
                if LI is not None:
                    with np.errstate(invalid="ignore"), __import__("warnings").catch_warnings():
                        __import__("warnings").simplefilter("ignore")
                        lacc[m] += np.nan_to_num(np.nanmean(a[LI, LJ], axis=1), nan=-9e9)
            del a
        path.unlink(missing_ok=True)
        done.add(y)
        C.save(ck, acc=acc, lacc=lacc, series=series, land=land if land is not None else np.array(0.0), done=np.array(sorted(done)),
               box_acc=bacc, box_n=bn, box_land=bland)
        C.log.info("terraclimate %s %d done (%d/%d) %.0fs", var, y, len(done), len(years), time.time() - t0)
    nb = len(base_years)
    out = dict(var=np.array(var), years=np.array(years), y_first=np.array(y_first), latest=np.array(y_end),
               normals05=(acc / nb).astype("float32"), land05=land.astype("float32"), series=series,
               labels=T.label.values.astype(str), box_cells=bcells.astype("int32"),
               box_normals=np.where(bn > 0, bacc / np.maximum(bn, 1), np.nan).astype("float32"), box_land=bland.astype("float32"))
    if LI is not None:
        L = lacc / nb
        L[L < -1e8] = np.nan                                     # cells with no land pixel in any baseline year
        out["laea"] = L.reshape(12, *shp).astype("float32")
    C.save(out_f, **out)
    ck.unlink(missing_ok=True)
    C.log.info("terraclimate %s written: %s", var, out_f)
