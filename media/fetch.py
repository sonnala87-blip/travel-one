"""Commons 검색·다운로드 (GitHub Actions에서 실행)."""
import json, os, subprocess, urllib.parse, urllib.request

API = "https://commons.wikimedia.org/w/api.php"
UA = {"User-Agent": "travel-one-media-fetch/1.0 (github actions)"}
req = json.load(open("media/request.json"))

def get(params):
    url = API + "?" + urllib.parse.urlencode({**params, "format": "json"})
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.load(r)

out = []
for s in req.get("search", []):
    try:
        d = get({"action": "query", "generator": "search", "gsrsearch": s["q"], "gsrnamespace": 6, "gsrlimit": 25,
                 "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata"})
    except Exception as e:
        out.append({"q": s["q"], "error": str(e)}); continue
    for p in (d.get("query", {}).get("pages", {}) or {}).values():
        ii = (p.get("imageinfo") or [{}])[0]
        m = ii.get("extmetadata", {})
        val = lambda k: (m.get(k) or {}).get("value", "")
        out.append({"q": s["q"], "kind": s["kind"], "title": p.get("title"), "url": ii.get("url"), "page": ii.get("descriptionurl"),
                    "mime": ii.get("mime"), "size": ii.get("size"), "duration": ii.get("duration"), "w": ii.get("width"), "h": ii.get("height"),
                    "license": val("LicenseShortName"), "artist": val("Artist")[:200], "desc": val("ImageDescription")[:300]})
json.dump(out, open("media/candidates.json", "w"), ensure_ascii=False, indent=1)

os.makedirs("apps/mobile/assets/media", exist_ok=True)
for f in req.get("fetch", []):
    src = "/tmp/src_" + f["name"]

    with urllib.request.urlopen(urllib.request.Request(f["url"], headers=UA), timeout=300) as r, open(src, "wb") as w:
        w.write(r.read())
    dst = "apps/mobile/assets/media/" + f["name"]
    subprocess.run(["ffmpeg", "-y", "-i", src, *f["args"], dst], check=True)
    print(dst, os.path.getsize(dst))
