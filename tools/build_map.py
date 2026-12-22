"""시·도 경계 GeoJSON → 사이트용 SVG 경로(data/map.json).

원본: southkorea/southkorea-maps (KOSTAT 2013, 단순화본).
투영: 등장방형(경도 × cos(36.5°)), viewBox 0..W.
사용: python3 tools/build_map.py
"""
import json, math, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "seed" / "skorea_provinces_2013.json"
OUT = ROOT / "data" / "map.json"

LON0, LON1, LAT0, LAT1 = 124.5, 131.0, 33.0, 38.75   # 울릉·독도 포함, 백령은 경계 밖
K = 100                                             # 1도 = 100 단위(경도는 cos 보정)
C = math.cos(math.radians(36.5))
W = round((LON1 - LON0) * K * C, 1)
H = round((LAT1 - LAT0) * K, 1)

NAME = {
    "서울특별시": "서울", "부산광역시": "부산", "대구광역시": "대구", "인천광역시": "인천",
    "광주광역시": "전남광주", "대전광역시": "대전", "울산광역시": "울산", "세종특별자치시": "세종",
    "경기도": "경기", "강원도": "강원", "충청북도": "충북", "충청남도": "충남", "전라북도": "전북",
    "전라남도": "전남광주", "경상북도": "경북", "경상남도": "경남", "제주특별자치도": "제주",
}


def xy(lon, lat):
    return ((lon - LON0) * K * C, (LAT1 - lat) * K)


def ring_path(ring):
    pts, last = [], None
    for lon, lat in ring:
        x, y = xy(lon, lat)
        p = (round(x, 1), round(y, 1))
        if p != last:
            pts.append(p)
            last = p
    if len(pts) < 3:
        return ""
    return "M" + "L".join(f"{x:g},{y:g}" for x, y in pts) + "Z"


def main():
    g = json.loads(SRC.read_text(encoding="utf-8"))
    out = {}
    for f in g["features"]:
        nm = NAME[f["properties"]["name"]]
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        d = "".join(ring_path(poly[0]) for poly in polys)
        out[nm] = out.get(nm, "") + d
    OUT.write_text(json.dumps({
        "w": W, "h": H, "lon0": LON0, "lat1": LAT1, "k": K, "c": round(C, 6),
        "src": "southkorea/southkorea-maps (KOSTAT 2013)",
        "sido": [{"n": k, "d": v} for k, v in out.items()],
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(OUT, OUT.stat().st_size, "bytes", W, H)


if __name__ == "__main__":
    main()
