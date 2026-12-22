"""How data/baseline_v10.npz and data/chirps_v2.npz were made (December 2026; not part of the yearly rebuild).
See README.md in this folder. Usage, from the repository root at the release whose site/data is given:
  python docs/baseline-archive/build.py humidity OUT                      monthly vapour pressure pattern, 1024 x 1024 blocks
  python docs/baseline-archive/build.py tiles BASEM HUMIDITY SITE OUT     working files: all four variables on the native grid
  python docs/baseline-archive/build.py archive SITE TILES OUT.npz        the file the rebuild reads
  python docs/baseline-archive/build.py chirps PARTS OUT.npz              CHIRPS totals, joined from the parts of `python -m ctw chirps`
BASEM: folder with the basem_rRcC.npz files of the species-pilot-data release. SITE: a site/data folder (release 2026-10-01)."""
import gzip, json, sys, time, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from ctw import archive as AR, common as C, era5 as ERA5, terraclimate as TC

PC = "https://cpdataeuwest.blob.core.windows.net/cpdata/terraclimate.zarr"
TOKEN = "https://planetarycomputer.microsoft.com/api/sas/v1/token/cpdataeuwest/cpdata"
SEAS = [[m - 1 for m in s] for s in C.SEASONS]
NY, NX = 4320, 8640


# ------------------------------------------------------------------ humidity: 1991-2020 monthly means of the public v1.0 copy
def _block(a):
    import numcodecs
    out, i, j = a
    dst = Path(out) / f"{i}_{j}.npy"
    if dst.exists():
        return
    z = json.load(urllib.request.urlopen(f"{PC}/.zmetadata?" + json.load(urllib.request.urlopen(TOKEN, timeout=60))["token"], timeout=60))["metadata"]["vap/.zarray"]
    cod, tok = numcodecs.get_codec(z["compressor"]), [None]
    h, w = min(1024, NY - i * 1024), min(1024, NX - j * 1024)

    def year(y):
        for t in range(8):
            try:
                tok[0] = tok[0] or json.load(urllib.request.urlopen(TOKEN, timeout=60))["token"]
                b = urllib.request.urlopen(f"{PC}/vap/{y - 1958}.{i}.{j}?{tok[0]}", timeout=120).read()
                x = np.frombuffer(cod.decode(b), z["dtype"]).reshape(12, 1024, 1024)[:, :h, :w]
                return np.where(np.abs(x) < 1e5, x, np.nan).astype("float32")
            except Exception as e:  # noqa: BLE001 - expired token or network: fetch both again
                err, tok[0] = e, None
                time.sleep(3 * (t + 1))
        raise RuntimeError(f"block {i},{j} {y}: {err}")
    s = np.zeros((12, h, w))
    with ThreadPoolExecutor(5) as ex:
        for x in ex.map(year, range(1991, 2021)):
            s += x
    np.save(dst, (s / 30).astype("float32"))


def humidity(out):
    Path(out).mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as ex:
        list(ex.map(_block, [(out, i, j) for i in range(5) for j in range(9)]))


# ------------------------------------------------------------------ the published release (site/data)
def _file(p):
    raw = gzip.decompress(Path(p).read_bytes())
    n = int.from_bytes(raw[4:8], "little")
    h, b = json.loads(raw[8:8 + n]), raw[8 + n:]

    def get(x):
        o, l, d = x["$b"]
        if d == "i16p":
            u = np.frombuffer(b, "u1", l, o); m = l // 2
            return (u[:m].astype("u2") | (u[m:].astype("u2") << 8)).view("i2")
        t = {"i16": "<i2", "i32": "<i4", "f32": "<f4", "u8": "u1", "u16": "<u2"}[d]
        return np.frombuffer(b, t, l // np.dtype(t).itemsize, o)
    return h, get


def _measures(a):
    x = np.array(a, "float64"); x[..., :8] /= 100; x[..., 12:16] /= 100; x[..., 8:12] = np.expm1(x[..., 8:12] / 1000)
    return x


def release(site):
    site = Path(site)
    ix = json.loads((site / "index.json").read_text())
    n = len(ix["rows"]); K = len(C.match_idx(C.config()))
    out = dict(lat=np.array([r[1] for r in ix["rows"]]), lon=np.array([r[2] for r in ix["rows"]]), base=np.full((n, 16), np.nan),
               icvsd=np.full((n, 16), np.nan, "float32"), Msh=np.full((n, K, K), np.nan, "float32"), Mtr=np.full((n, K, K), np.nan, "float32"))
    for s in ix["shards"]:
        h, g = _file(site / s["f"]); ids = np.array(h["ids"])
        out["base"][ids] = _measures(g(h["base"]).reshape(-1, 16))
        for k in ("icvsd", "Msh", "Mtr"):
            out[k][ids] = g(h[k]).reshape((-1,) + out[k].shape[1:])
    out["floored"] = dict(x.rsplit(":", 1) for x in json.loads((site / "summary.json").read_text())["floored"])    # {label: seasons lifted to the floor}
    for f, p in (("na", "pool"), ("world", "pool_p")):
        h, g = _file(site / f"{f}.dat")
        out[f + "_cells"] = np.nonzero(np.unpackbits(g(h["mask"]))[:h["ny"] * h["nx"]])[0]
        out[f + "_pool"] = _measures(g(h[p]).reshape(16, h["NP"]).T)
    return out


def to_seasons(v, mon, want):
    """Scale monthly values (12, n) season by season so that they give the published seasonal values want (4, n)."""
    mon = np.array(mon, "float64")
    for s, m in enumerate(SEAS):
        if v == "vap":
            mon[m] *= C.sat_vap(want[s]) / mon[m].mean(0)
        else:                                                    # precipitation: stored to 0.1 mm a month; the release is finer when dry
            t = mon[m].sum(0); dry = want[s] < 150
            with np.errstate(invalid="ignore", divide="ignore"):
                mon[m] = np.where(dry, np.where(t > 0.2, mon[m] * want[s] / t, want[s] / 3), mon[m])
    return mon


# ------------------------------------------------------------------ native tiles
def tiles(basem, hum, site, out):
    from ctw.species import climstack as S
    Path(out).mkdir(parents=True, exist_ok=True)
    R = release(site)
    vap = np.full((12, NY, NX), np.nan, "float32")
    for i in range(5):
        for j in range(9):
            x = np.load(Path(hum) / f"{i}_{j}.npy"); vap[:, i * 1024:i * 1024 + x.shape[1], j * 1024:j * 1024 + x.shape[2]] = x
    cells = R["world_cells"]; r5, c5 = cells // 720, cells % 720
    with np.errstate(invalid="ignore"):
        ok = np.isfinite(vap[0]).reshape(360, 12, 720, 12).sum((1, 3)).ravel()[cells]
        m5 = np.stack([np.nansum(vap[m].reshape(360, 12, 720, 12), (1, 3), dtype="float64").ravel()[cells] / np.maximum(ok, 1) for m in range(12)])
    k = ok > 0
    ratio = np.stack([C.sat_vap(R["world_pool"][:, 12 + s]) / np.where(k, m5[m].mean(0), np.nan) for s, m in enumerate(SEAS)])
    tree = cKDTree(C.unit_xyz(90 - (r5[k] + .5) / 2, -180 + (c5[k] + .5) / 2))
    G = np.stack(np.meshgrid(np.arange(360), np.arange(720), indexing="ij"), -1).reshape(-1, 2)
    near = tree.query(C.unit_xyz(90 - (G[:, 0] + .5) / 2, -180 + (G[:, 1] + .5) / 2))[1].reshape(360, 720)
    print("cells", len(cells), "without humidity", int((~k).sum()), "ratio 1/50/99%", np.nanpercentile(ratio, [1, 50, 99]).round(3))
    for r in range(4):
        for c in range(4):
            z = np.load(Path(basem) / f"basem_r{r}c{c}.npz", allow_pickle=False)
            land = S.unpack_mask(z["land_packed"]); i, j = np.nonzero(land); I, J = i + r * AR.TH, j + c * AR.TW
            o = {}
            for v in ("tmax", "tmin", "ppt"):
                sc, dt = S.MONTHLY[v]
                o[v] = AR.pack(v, np.where(z[v] == S._reserved(dt), np.nan, z[v].astype("float64") * sc))
            e = vap[:, I, J].astype("float64")
            bad = ~np.isfinite(e).all(0)
            if bad.any() and not bad.all():                      # coast pixels the public copy lacks: nearest pixel with a value
                e[:, bad] = e[:, ~bad][:, cKDTree(np.c_[i, j][~bad]).query(np.c_[i, j][bad])[1]]
            f = ratio[:, near[I // 12, J // 12]]
            for s, m in enumerate(SEAS):
                e[m] *= f[s]
            o["vap"] = AR.pack("vap", e)
            np.savez_compressed(Path(out) / f"climate_r{r}c{c}.npz", land_packed=np.packbits(land.ravel()), **o)
            print(f"r{r}c{c}", len(i), "land pixels,", int(bad.sum()), "humidity filled", flush=True)


# ------------------------------------------------------------------ the archive
def native(folder, rows, cols):
    """archive.tile_values from the working files, which hold humidity on the native grid too."""
    out = {v: np.full((12,) + rows.shape, np.nan) for v in AR.VARS}
    t = (rows // AR.TH) * 4 + cols // AR.TW
    for k in np.unique(t):
        r, c = divmod(int(k), 4)
        with np.load(folder / f"climate_r{r}c{c}.npz", allow_pickle=False) as f:
            land = np.unpackbits(f["land_packed"])[:AR.TH * AR.TW].astype(bool)
            pos, here = np.cumsum(land) - 1, t == k
            px = (rows[here] - r * AR.TH) * AR.TW + cols[here] - c * AR.TW
            on = land[px]
            for v in AR.VARS:
                x = np.full((12, px.size), np.nan)
                x[:, on] = AR.unpack(v, f[v][:, pos[px[on]]])
                out[v][:, here] = x
    return out


def archive(site, tiledir, out):
    cfg = C.config(); tiledir = Path(tiledir)
    R, T = release(site), C.targets()
    assert np.abs(R["lat"] - T.lat.values).max() < 1e-3 and np.abs(R["lon"] - T.lon.values).max() < 1e-3, "place list differs from the release"
    mon, bc, box, bl = AR.from_tiles(cfg, T.lat.values, T.lon.values, None, lambda cfg, r, c, z: native(tiledir, r, c))
    g = cfg["grids"]; LI, LJ, shp = TC.laea_pixels(cfg, AR.PER)
    vna = np.nanmean(native(tiledir, LI[R["na_cells"]], LJ[R["na_cells"]])["vap"], 2)
    miss = ~np.isfinite(vna).all(0)
    if miss.any():
        ij = np.c_[R["na_cells"] // shp[1], R["na_cells"] % shp[1]]
        vna[:, miss] = vna[:, ~miss][:, cKDTree(ij[~miss]).query(ij[miss])[1]]
    assert set(R["floored"]) <= set(T.label)
    seas = np.full((4, NY, NX), np.nan, "float32")
    land, w = np.zeros((360, 720), "uint8"), {v: np.full((12, 360 * 720), np.nan) for v in AR.VARS}
    for r in range(4):
        for c in range(4):
            with np.load(tiledir / f"climate_r{r}c{c}.npz", allow_pickle=False) as z:
                on = np.unpackbits(z["land_packed"])[:AR.TH * AR.TW].astype(bool)
                i, j = np.divmod(np.nonzero(on)[0], AR.TW); q = (i // 12 + r * 90) * 720 + j // 12 + c * 180
                n = np.bincount(q, minlength=360 * 720); h = n > 0
                land += n.reshape(360, 720).astype("uint8")
                for v in AR.VARS:
                    x = AR.unpack(v, z[v])
                    if v == "vap":
                        for s, m in enumerate(SEAS):
                            seas[s, i + r * AR.TH, j + c * AR.TW] = x[m].mean(0)
                    for m in range(12):
                        w[v][m, h] = np.bincount(q, np.nan_to_num(x[m]), 360 * 720)[h] / np.bincount(q, np.isfinite(x[m]), 360 * 720)[h]
    wc = R["world_cells"]; w = {v: w[v][:, wc] for v in AR.VARS}
    pmon = {v: mon[v].T for v in AR.VARS}
    naT = T.g.values == 0
    want = R["base"].T.copy()
    p2 = to_seasons("ppt", pmon["ppt"], want[8:12]); pmon["ppt"] = np.where(naT, pmon["ppt"], p2)      # North America: the release holds AdaptWest
    pmon["vap"] = to_seasons("vap", pmon["vap"], want[12:16])
    w["ppt"] = to_seasons("ppt", w["ppt"], R["world_pool"][:, 8:12].T); w["vap"] = to_seasons("vap", w["vap"], R["world_pool"][:, 12:16].T)
    vna = to_seasons("vap", vna, R["na_pool"][:, 12:16].T)
    hl, hv = AR.pack_humidity(seas)
    np.savez_compressed(out, h_land=hl, h_vap=hv, lat=T.lat.values, lon=T.lon.values, midx=C.match_idx(cfg), Msh=R["Msh"], Mtr=R["Mtr"], icvsd=R["icvsd"], land05=land,
                        floored=np.array([int(R["floored"].get(x, 0)) for x in T.label], "uint8"),
                        w_cells=wc.astype("int32"), na_cells=R["na_cells"].astype("int32"), na_vap=AR.pack("vap", vna), box_cells=bc.astype("int32"),
                        box_land=bl.astype("float32"), **{"mon_" + v: AR.pack(v, pmon[v].T) for v in AR.VARS},
                        **{"w_" + v: AR.pack(v, w[v]) for v in AR.VARS}, **{"box_" + v: AR.pack(v, box[v]) for v in AR.VARS})
    s = C.seasonalize(pmon).T - R["base"]; d = C.seasonalize(w).T - R["world_pool"]
    for nm, e in (("places outside North America", s[~naT]), ("world cells", d)):
        print(nm, "largest difference from the release: temperature %.3f, precipitation %.2f mm, dewpoint %.3f" % (np.abs(e[:, :8]).max(), np.abs(e[:, 8:12]).max(), np.abs(e[:, 12:]).max()))
    print("written", out, round(Path(out).stat().st_size / 1e6, 1), "MB")


def chirps(parts, out):
    T = C.targets()
    ps = sorted((C.load(f) for f in Path(parts).glob("part*.npz")), key=lambda p: p["years"][0])
    assert all(p["labels"].tolist() == T.label.tolist() for p in ps)
    years, s = np.concatenate([p["years"] for p in ps]), np.concatenate([p["series"] for p in ps], 1)
    some = np.isfinite(s).any((1, 2))
    assert (np.diff(years) == 1).all() and np.isfinite(s[some]).all()                 # no missing year or month
    np.savez_compressed(out, lat=T.lat.values, lon=T.lon.values, years=years, series=s)
    print("written", out, f"{years[0]}-{years[-1]}, {some.sum()} of {len(T)} places have data,", round(Path(out).stat().st_size / 1e6, 1), "MB")


if __name__ == "__main__":
    {"chirps": chirps, "humidity": humidity, "tiles": tiles, "archive": archive}[sys.argv[1]](*sys.argv[2:])
