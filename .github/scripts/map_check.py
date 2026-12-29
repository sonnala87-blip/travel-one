"""에뮬레이터에서 앱을 열고 예시 여행의 지도가 실제로 뜨는지 본다. 화면은 shots/에 남긴다.
지도 그림이 오지 않으면 앱이 '지도 다시 불러오기' 버튼을 보여 주므로(PinMap.tsx) 그 버튼이 있으면 실패."""
import atexit, os, re, subprocess, sys, time

apk, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
PKG = "com.travelone.app"


def adb(*a, check=False, **k):
    return subprocess.run(["adb", *a], capture_output=True, check=check, **k)


n = 0


def shot(name):
    global n
    n += 1
    with open(f"{out}/{n:02d}-{name}.png", "wb") as f:
        f.write(adb("exec-out", "screencap", "-p").stdout)


def dump():
    adb("shell", "rm", "-f", "/sdcard/u.xml")  # 못 읽으면 전 화면이 남지 않게
    adb("shell", "uiautomator", "dump", "/sdcard/u.xml")
    return adb("exec-out", "cat", "/sdcard/u.xml").stdout.decode("utf8", "ignore")


def find(tid, xml=None):
    xml = xml or dump()
    for m in re.finditer(r"<node [^>]*>", xml):
        s = m.group(0)
        if f'resource-id="{tid}"' in s or f'resource-id="{PKG}:id/{tid}"' in s:
            b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', s)
            x0, y0, x1, y1 = map(int, b.groups())
            if x1 > x0 and y1 > y0:
                return (x0 + x1) // 2, (y0 + y1) // 2
    return None


def loaded(tid, wait):
    """앱이 남기는 '[map] 이름 걸린 시간' 줄이 나올 때까지 기다린다."""
    end = time.time() + wait
    while True:
        m = re.search(rf"\[map\] {re.escape(tid)} (\d+)ms", adb("logcat", "-d", "-s", "ReactNativeJS").stdout.decode("utf8", "ignore"))
        if m or time.time() > end:
            print("지도", tid, f"{m.group(1)}ms" if m else "안 뜸")
            return bool(m)
        time.sleep(2)


def tap(tid, wait=40, must=True, scroll=False):
    end = time.time() + wait
    tries = 0
    while time.time() < end:
        at = find(tid)
        if at:
            adb("shell", "input", "tap", *map(str, at))
            print("tap", tid, at)
            time.sleep(2)
            return True
        tries += 1
        if scroll and tries % 3 == 0:
            adb("shell", "input", "swipe", "540", "1700", "540", "700", "300")
        time.sleep(1.5)
    shot(f"no-{tid}")
    if must:
        sys.exit(f"::error::화면에서 {tid}를 찾지 못했어요")
    return False


bad = []
hits = []


def report():
    global hits
    log = adb("logcat", "-d").stdout.decode("utf8", "ignore")
    hits = [x for x in log.splitlines() if re.search(r"Authorization failure|Google Android Maps SDK|FATAL EXCEPTION|ReactNativeJS|AndroidRuntime: +(?:at |java|Caused)|ANR in", x)]
    hide = lambda x: re.sub(r"AIza[\w-]+", "[지도 키]", x)
    for x in hits[:60]:
        print(hide(x)[:300])
    print("--- 지도 기록")
    for x in [x for x in log.splitlines() if re.search(r"maps|EventEmitter|receiveEvent", x, re.I) and not re.search(r"Finsky|ApkAssets|ModuleSet|ShortcutS|PropertyUpdater|PackageUpdated|AiAi", x)][:40]:
        print(hide(x)[:260])
    # 화면을 작은 그림으로 기록에 남긴다 (예시 여행 화면이라 개인 정보가 없다)
    try:
        import base64, glob, io
        from PIL import Image

        for f in sorted(glob.glob(f"{out}/*.png")):
            im = Image.open(f).convert("RGB")
            im.thumbnail((420, 940))
            b = io.BytesIO()
            im.save(b, "JPEG", quality=45)
            print(f"SHOT {os.path.basename(f)} {base64.b64encode(b.getvalue()).decode()}")
    except ImportError:
        print("Pillow 없음")


atexit.register(report)
r = adb("install", "-r", apk)
print(r.stdout.decode()[-200:], r.stderr.decode()[-200:])
if r.returncode:
    sys.exit("::error::설치하지 못했어요")
adb("shell", "settings", "put", "global", "window_animation_scale", "0")
adb("logcat", "-c")
adb("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(12)
shot("first")
for tid, must in [("login-guest", False), ("pick-done", False), ("coach-skip", False), ("home-sample", True), ("coach-skip", False)]:
    tap(tid, 40 if must else 25, must, scroll=tid in ("pick-done", "home-sample"))
time.sleep(3)
shot("home")
tap("tab-Home")
time.sleep(4)
shot("today")
tap("tab-Plan")
time.sleep(3)
shot("plan-map-5s")
time.sleep(5)
shot("plan-map-10s")
time.sleep(10)
shot("plan-map")
if not loaded("itin-map", 5):
    bad.append("일정 지도")
if tap("itin-map-big", 10):
    time.sleep(3)
    shot("big-map-5s")
    if not loaded("itin-map-full", 50):
        bad.append("크게 보는 지도")
    shot("big-map")
    tap("map-close", 15, False) or bad.append("큰 지도 닫기")
    time.sleep(6)
    shot("plan-again")
if tap("itin-item", 10):
    time.sleep(3)
    shot("plan-item")
    if tap("itin-place-info", 20, scroll=True):
        time.sleep(3)
        shot("place-detail")
        if not loaded("detail-minimap", 30):
            bad.append("장소 정보 지도")
        adb("shell", "input", "swipe", "540", "1700", "540", "900", "300")
        time.sleep(3)
        shot("place-detail-map")
report()
atexit.unregister(report)
if any("Authorization failure" in x for x in hits):
    bad.append("지도 키 거절됨")
if any("FATAL EXCEPTION" in x for x in hits):
    bad.append("앱이 꺼짐")
if bad:
    sys.exit("::error::지도 확인 실패: " + ", ".join(bad))
print("실제 지도가 떴어요")
