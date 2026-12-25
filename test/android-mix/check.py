"""Exercise both players on a disposable Android 15 emulator."""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path


APP = "org.rootenterprise.yhwhmobilemix"
PROBE = "org.yhwh.mixprobe"
VIDEO = "Mix sample.mp4"


def adb(*args, timeout=30):
    return subprocess.check_output(["adb", *args], timeout=timeout, text=True).strip()


def sh(*args):
    return adb("shell", *args)


def expect(predicate, label, seconds=35):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        result = predicate()
        if result:
            return result
        time.sleep(0.4)
    raise AssertionError(label)


def screen():
    try:
        sh("uiautomator", "dump", "/data/local/tmp/mix-ui.xml")
        return list(ET.fromstring(sh("cat", "/data/local/tmp/mix-ui.xml")).iter("node"))
    except (ET.ParseError, subprocess.SubprocessError):
        return []


def tap(node):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
    sh("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))


def find(pattern, click=False):
    def poll():
        for node in screen():
            names = [node.get("text", ""), node.get("content-desc", "")]
            if any(re.search(pattern, name, re.I) for name in names):
                if click:
                    tap(node)
                return True
            if any(name.lower() == "later" for name in names):
                tap(node)
                break
        return False
    expect(poll, "Control missing: " + pattern, 60)


def expect_system_viewer():
    selected = False
    def poll():
        nonlocal selected
        nodes = screen()
        label = lambda n: n.get("text", "") or n.get("content-desc", "")
        if any(label(n) == "System viewer read the video and audio tracks" for n in nodes):
            return True
        # With several video handlers Android owns the system chooser. Select
        # our fixture there, exactly as a user selects their preferred viewer.
        just_once = next((n for n in nodes if label(n).lower() == "just once"
                          and n.get("enabled") == "true"), None)
        if selected and just_once is not None:
            tap(just_once)
        else:
            choice = next((n for n in nodes if label(n) == "Mix test viewer"), None)
            if choice is not None:
                tap(choice)
                selected = True
        return False
    expect(poll, "The system viewer did not receive a readable video", 60)


def uid(package):
    result = sh("pm", "list", "packages", "-U", package)
    return re.search(r"uid:(\d+)", result).group(1)


def playing(report, user):
    return bool(re.search(r"u/pid:" + user + r"/\d+ state:started\b", report))


def verify_background(audio):
    owners = [line for line in audio.splitlines() if "source:" in line and "-- pack:" in line]
    assert owners and PROBE in owners[-1], "Background app lost focus: " + str(owners)
    log = adb("logcat", "-d", "-s", "AudioMixProbe:I")
    assert "focus granted" in log and "focus-change -" not in log, log[-2400:]
    samples = re.findall(r"position (\d+)", log)
    assert len(set(samples[-5:])) > 1, "Background playhead stopped"


def main():
    adb("install", "-g", sys.argv[1])
    adb("install", sys.argv[2])
    sh("appops", "set", APP, "MANAGE_EXTERNAL_STORAGE", "allow")
    adb("push", sys.argv[3], "/sdcard/Download/" + VIDEO)

    app_uid, probe_uid = uid(APP), uid(PROBE)
    assert app_uid != probe_uid
    adb("logcat", "-c")
    sh("am", "start", "-W", "-n", PROBE + "/.Probe")
    expect(lambda: playing(sh("dumpsys", "audio"), probe_uid), "Background stream did not start")
    sh("am", "start", "-W", "-n", APP + "/.MainActivity")
    find("device home|^Home directory$", click=True)
    find("^Download$", click=True)
    find("^" + re.escape(VIDEO) + "$", click=True)

    def concurrent():
        audio = sh("dumpsys", "audio")
        return audio if playing(audio, app_uid) and playing(audio, probe_uid) else None

    audio = expect(concurrent, "Expected active audio tracks under two different UIDs")
    time.sleep(1.6)
    verify_background(expect(concurrent, "Concurrent playback stopped"))
    print("Two active media UIDs", app_uid, probe_uid, "with focus remaining in", PROBE, flush=True)

    find("^Back from video$", click=True)
    expect(lambda: not playing(sh("dumpsys", "audio"), app_uid), "Built-in player did not release playback")
    verify_background(sh("dumpsys", "audio"))
    find("^" + re.escape(VIDEO) + "$", click=True)
    expect(concurrent, "Reopening did not restart mixed playback")
    find("^System viewer$", click=True)
    expect_system_viewer()
    print("One tap launched a separate system handler with a readable video URI", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        for path, command in [
            ("mix-audio.txt", ["shell", "dumpsys", "audio"]),
            ("mix-logcat.txt", ["logcat", "-d", "-t", "1200"]),
            ("mix-ui.xml", ["shell", "cat", "/data/local/tmp/mix-ui.xml"]),
        ]:
            try:
                Path(path).write_text(adb(*command))
            except (OSError, subprocess.SubprocessError) as diagnostic_error:
                print(f"Could not collect {path}: {diagnostic_error}", file=sys.stderr)
        raise
