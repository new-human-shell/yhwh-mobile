"""Run on the mix-test emulator, or pass a YHWH Mobile APK on a fresh emulator."""
import re
import sys
import time

from check import APP, adb, expect, find, screen, sh, tap


def visible():
    rows = {}
    for node in screen():
        match = re.fullmatch(r"Row-(\d{3})", node.get("content-desc", ""))
        if node.get("package") != APP or not match:
            continue
        left, top, right, bottom = map(int, re.findall(r"-?\d+", node.get("bounds")))
        if bottom > top and right > left:
            rows[int(match[1])] = (top, bottom, node)
    return rows if len(rows) >= 4 else None


def positions(rows):
    return {index: bounds[:2] for index, bounds in rows.items()}


def main():
    assert sh("getprop", "ro.kernel.qemu") == "1", "Use a disposable emulator"
    sh("am", "force-stop", "com.google.android.googlesdksetup")
    if len(sys.argv) > 1:
        adb("install", "-r", "-g", sys.argv[1])
    sh("am", "force-stop", APP)
    sh("appops", "set", APP, "MANAGE_EXTERNAL_STORAGE", "allow")
    folder = "/sdcard/Download/ScrollTest"
    sh(f"mkdir -p {folder} && cd {folder} && mkdir -p " +
       " ".join(f"Row-{i:03d}" for i in range(180)))
    sh("am", "start", "-W", "-n", APP + "/.MainActivity")
    for target in ("device home|^Home directory$", "^Download$", "^ScrollTest$"):
        find(target, click=True)
    rows = expect(visible, "Missing ScrollTest rows")
    for control, depth in (("Android Back", 32), ("App Back", 55)):
        for _ in range(12):
            first, last = min(rows), max(rows)
            if first >= depth:
                break
            left, _, right, _ = map(int, re.findall(r"\d+", rows[first + 1][2].get("bounds")))
            x = (left + right) // 2
            sh("input", "swipe", str(x), str(rows[last - 1][0]), str(x), str(rows[first + 1][0]), "430")
            time.sleep(.6)
            rows = expect(visible, "No rows after scroll")
        assert min(rows) >= depth and max(rows) < 179, positions(rows)
        before = positions(rows)
        selected = sorted(rows)[len(rows) // 2]
        tap(rows[selected][2])
        find(r"^This folder is empty\.$")
        if control == "Android Back":
            sh("input", "keyevent", "KEYCODE_BACK")
        else:
            find("^Back$", click=True)
        rows = expect(visible, f"{control} did not return to ScrollTest")
        after = positions(rows)
        if after != before:
            print("First layout:",after)
            time.sleep(2)
            after = positions(expect(visible, "Missing rows after layout"))
        assert before == after, (control, selected, before, after)
        print(f"PASS {control} from Row-{selected:03d} restored every row and Y bound", after, flush=True)


if __name__ == "__main__":
    try:
        main()
    except BaseException:
        print(sh("logcat","-d","-s","ReactNativeJS:E","ReactNativeJS:W","AndroidRuntime:E")[-4500:])
        import subprocess
        from pathlib import Path
        Path("mix-screen.png").write_bytes(subprocess.check_output(["adb","exec-out","screencap","-p"]))
        Path("mix-ui.xml").write_text(sh("cat","/data/local/tmp/mix-ui.xml"))
        raise
