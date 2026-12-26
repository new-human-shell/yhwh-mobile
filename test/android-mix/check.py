"""Exercise both players on a disposable Android 15 emulator."""
import re
import subprocess
import struct
import sys
import time
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path


APP = "org.rootenterprise.yhwhmobile"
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


def movie_frame():
    start = time.monotonic()
    raw = subprocess.check_output(["adb", "exec-out", "screencap"], timeout=20)
    instant = (start + time.monotonic()) / 2
    width, height, fmt = struct.unpack_from("<III", raw)
    header = len(raw) - width * height * 4
    assert fmt in (1, 2) and header in (12, 16), (width, height, fmt, header)
    # Inline portrait and fullscreen both preserve the fixture's 128:80 aspect.
    # Sample several lines to ignore native controls and transient feedback.
    film_width = min(width, height * 128 // 80)
    film_left = (width - film_width) // 2
    frames = []
    for y in range(height // 4, height * 3 // 4, max(1, height // 60)):
        colors = []
        for column in range(8):
            x = film_left + (column * 2 + 1) * film_width // 16
            offset = header + 4 * (y * width + x)
            colors.append(raw[offset:offset + 3])
        red, green, blue = colors[0]
        if green <= max(red, blue) + 40:
            continue
        if all(max(r, b) > g + 40 and abs(r - b) > 40 for r, g, b in colors[1:]):
            frames.append(sum((r > b) << bit for bit, (r, g, b) in enumerate(colors[1:])))
    if frames:
        return Counter(frames).most_common(1)[0][0], instant, width, height


def use_player_control(name):
    # These are the Media3 controls on both Expo PlayerViews. Only tap the
    # picture to reveal them when the requested button is currently hidden.
    def poll():
        control = next((n for n in screen() if n.get("resource-id", "").endswith(":id/" + name)), None)
        if control is not None:
            tap(control)
            return True
        _, _, width, height = expect(movie_frame, "Movie not visible")
        sh("input", "tap", str(width // 2), str(height * 3 // 8))
        return False
    expect(poll, "Missing native player control: " + name)


def check_seek_gestures(sequence, paused=False):
    before, first_time, width, height = expect(movie_frame, "Playback clock not visible")
    # Pause briefly between taps in a single device shell to stay within the
    # platform's double-tap interval without host process startup overhead.
    for fraction, count in sequence:
        touch = f"input tap {round(width * fraction)} {height // 2}"
        sh("; sleep 0.08; ".join([touch] * count))
        time.sleep(1)
        after, last_time, _, _ = expect(movie_frame, "Clock missing after seek")
        jump = (count - 1) * (10 if fraction > 0.5 else -10)
        expected = max(0, before + jump) + (0 if paused else last_time - first_time)
        assert abs(after - expected) <= 3, f"Expected frame {expected:.1f}s after {jump:+d}s, got {after}s"
        print(f"{count} taps at {fraction:.0%}: rendered frame {before}s to {after}s", flush=True)
        before, first_time = after, last_time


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

    check_seek_gestures([(0.77, 3), (0.23, 2), (0.23, 8)])

    sh("settings", "put", "secure", "immersive_mode_confirmations", "confirmed")
    use_player_control("exo_fullscreen")
    expect(lambda: "expo.modules.video.FullscreenPlayerActivity" in sh("dumpsys", "activity", "top"),
           "The native fullscreen activity did not open")
    use_player_control("exo_play_pause")
    expect(lambda: not playing(sh("dumpsys", "audio"), app_uid), "The fullscreen movie did not pause")
    check_seek_gestures([(0.77, 2), (0.23, 2)], paused=True)
    assert not playing(sh("dumpsys", "audio"), app_uid), "Seeking resumed a paused movie"
    use_player_control("exo_play_pause")
    expect(concurrent, "The fullscreen movie did not resume alongside background audio")
    sh("input", "keyevent", "KEYCODE_BACK")
    verify_background(expect(concurrent, "Concurrent playback stopped during seek"))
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
