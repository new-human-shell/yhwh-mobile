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
NEXT_VIDEO = "Next sample.mp4"
PHOTO = "Photo sample.png"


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


def find(pattern, click=False, resource=None):
    def poll():
        nodes = screen()
        if any("com.google.android.googlesdksetup" in n.get("text", "") for n in nodes):
            close = next((n for n in nodes if n.get("text", "").lower() == "close app"), None)
            if close is not None:
                tap(close)
            return False
        for node in nodes:
            names = [node.get("text", ""), node.get("content-desc", "")]
            if (resource is None or node.get("resource-id") == resource) and any(re.search(pattern, name, re.I) for name in names):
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


def movie_frame(landscape=False):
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
    if landscape:
        # The 128:80 movie fills the Pixel 6 vertically, with black sides.
        # Its green sync stripe should reach both edges after controls fade.
        if width <= height:
            return
        for y in (3, height - 4):
            offset = header + 4 * (y * width + film_left + film_width // 16)
            r, g, b = raw[offset:offset + 3]
            if g <= max(r, b) + 40:
                return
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


def check_rotation(concurrent):
    def bars(visible):
        state = sh("dumpsys", "window", "displays").partition("WindowInsetsStateController")[2]
        dump = state.partition("Control map:")[0]
        return all(re.search(r"InsetsSource .*type=" + kind + r" .*visible=" + visible, dump)
                   for kind in ("statusBars", "navigationBars"))

    def chrome_hidden():
        nodes = screen()
        return nodes and not any(n.get("content-desc") in ("Back from video", "System viewer", "Video volume")
                                 or n.get("resource-id") == "media-title" for n in nodes)

    auto = sh("settings", "get", "system", "accelerometer_rotation")
    before = expect(movie_frame, "No movie before rotation")[0]
    try:
        sh("wm", "user-rotation", "lock", "1")
        wide, _, width, height = expect(lambda: movie_frame(landscape=True), "Movie did not fill landscape")
        expect(lambda: bars("false"), "System bars remained visible in landscape")
        expect(chrome_hidden, "Landscape video controls did not fade")
        tap_movie(width / 2, height * .31, 1)
        find("^Back from video$")
        expect(chrome_hidden, "The landscape back button stayed visible")
        verify_background(expect(concurrent, "Rotating interrupted mixed audio"))
    finally:
        sh("wm", "user-rotation", "lock", "0")
        if auto == "1":
            sh("wm", "user-rotation", "free")
    expect(lambda: bars("true"), "System bars did not return in portrait")
    find("^Back from video$")
    find("^System viewer$")
    after, _, width, height = expect(movie_frame, "No movie after rotation")
    assert width < height and before <= wide < after, (before, wide, after)
    verify_background(expect(concurrent, "Returning to portrait interrupted mixed audio"))


def use_player_control(name):
    result = sh("am", "instrument", "-w", "-e", "control", name, "org.yhwh.mixcontrols/.Controls")
    assert "INSTRUMENTATION_CODE: -1" in result, result
    return result


def tap_movie(x, y, count):
    # A single device shell keeps taps inside the system double-tap interval.
    touch = f"input tap {round(x)} {round(y)}"
    sh("; sleep 0.08; ".join([touch] * count))


def check_seek_gestures(sequence):
    before, first_time, width, height = expect(movie_frame, "Playback clock not visible")
    for fraction, count in sequence:
        tap_movie(width * fraction, height * .35, count)
        taps_ended = time.monotonic()
        time.sleep(1)
        after, last_time, _, _ = expect(movie_frame, "Clock missing after seek")
        jump = (count - 1) * (5 if fraction > 0.5 else -5)
        # Repeated rewinds reset the clock to zero on the final tap.
        expected = max(0, before + jump + taps_ended - first_time) + (last_time - taps_ended)
        assert abs(after - expected) <= 3, f"Expected frame {expected:.1f}s after {jump:+d}s, got {after}s"
        print(f"{count} taps at {fraction:.0%}: rendered frame {before}s to {after}s", flush=True)
        before, first_time = after, last_time


def volume_control(name="volume"):
    result = use_player_control(name)
    volume = re.search(r"INSTRUMENTATION_RESULT: volume=(\d+)", result)
    box = re.search(r"INSTRUMENTATION_RESULT: box=(\d+ \d+ \d+ \d+)", result)
    assert volume and box, result
    return int(volume[1]), tuple(map(int, box[1].split()))


def window_brightness():
    # WindowManager includes sbrt only for an explicit per-window override.
    dump = sh("dumpsys", "window", "windows")
    return re.findall(r"\bsbrt=([0-9.]+)", dump)


def check_levels(mode):
    size = subprocess.check_output(["adb", "exec-out", "screencap"], timeout=20)
    width, height = struct.unpack_from("<II", size)
    before = sh("settings", "get", "system", "screen_brightness")
    device_volume = sh("cmd", "media_session", "volume", "--stream", "3", "--get").splitlines()[-1]

    def drag(x, y1, y2):
        sh("input", "swipe", str(round(x)), str(round(y1)), str(round(x)), str(round(y2)), "350")

    start, _ = volume_control()
    assert abs(start - 100) <= 1, (mode, start)
    drag(width * .74, height * .31, height * .46)
    reduced, _ = volume_control()
    assert 0 < reduced < start, (mode, reduced)
    drag(width * .74, height * .36, height * .28)
    raised, _ = volume_control()
    assert reduced < raised < start, (mode, reduced, raised)
    for _ in range(2):
        drag(width * .24, height * .25, height * .63)
    dim = window_brightness()
    for _ in range(2):
        drag(width * .24, height * .63, height * .25)
    light = window_brightness()
    print(mode, 'window brightness', dim, light, flush=True)
    assert any(float(v) == 0 for v in dim) and any(float(v) == 1 for v in light), (dim, light)
    assert before == sh("settings", "get", "system", "screen_brightness")
    same, (l, t, r, b) = volume_control()
    assert same == raised
    sh("input", "tap", str((l+r)//2), str((t+b)//2))
    opened, (l, t, r, b) = volume_control("slider")
    assert opened == raised and b-t > r-l, (opened, raised, l,t,r,b)
    drag((l+r)//2, t+2, b-2)
    assert volume_control()[0] == 0
    drag((l+r)//2, b-2, t+2)
    assert volume_control()[0] == 200
    drag((l+r)//2, t+2, (t+b)//2)
    assert abs(volume_control()[0] - 100) <= 1
    assert sh("cmd", "media_session", "volume", "--stream", "3", "--get").splitlines()[-1] == device_volume
    print(f"{mode}: right drag {start} to {reduced} to {raised}, left drag preserved volume, "
          "speaker preserved level and slider reached 0, 200 and back to 100, system settings unchanged", flush=True)


def native_position():
    result = use_player_control("position")
    clock = re.search(r"INSTRUMENTATION_RESULT: position=([0-9:]+)", result)
    assert clock, result
    seconds = 0
    for field in clock.group(1).split(":"):
        seconds = 60 * seconds + int(field)
    return seconds


def check_paused_fullscreen():
    # A seek while paused can leave the emulator codec's surface blank. The
    # native time bar still exposes the exact current playback position.
    raw = subprocess.check_output(["adb", "exec-out", "screencap"], timeout=20)
    width, height = struct.unpack_from("<II", raw)
    before = native_position()
    for fraction, jump in [(0.77, 5), (0.23, -5)]:
        # Stay above Media3's row of centered transport buttons when paused.
        tap_movie(width * fraction, height * 0.37, 2)
        time.sleep(0.6)
        after = native_position()
        assert abs(after - max(0, before + jump)) <= 1, f"Fullscreen {jump:+d}s: {before}s to {after}s"
        print(f"Paused fullscreen {jump:+d}s: native position {before}s to {after}s", flush=True)
        before = after


def check_media_title(name):
    label = "^" + re.escape(name) + "$"
    find(label, click=True, resource="media-title")
    find("^/storage/emulated/0/Download/" + re.escape(name) + "$", click=True, resource="media-title")
    find(label, resource="media-title")


def tap_timeline(fraction):
    result = use_player_control("timeline")
    bar = re.search(r"timeline=(\d+) (\d+) (\d+) (\d+)", result)
    assert bar, result
    left, top, right, bottom = map(int, bar.groups())
    sh("input", "tap", str(round(left + (right - left) * fraction)), str((top + bottom) // 2))


def check_seek_buttons():
    # Scrub the paused two-minute fixture using the actual bar bounds in either orientation.
    def scrub(fraction):
        tap_timeline(fraction)
        time.sleep(0.5)
        return native_position()

    def seek(control, description, expected):
        button = use_player_control(control)
        assert re.search(r"(?m)^INSTRUMENTATION_RESULT: text=5\s*$", button), button
        assert "description=" + description + " 5 seconds" in button, button
        after = native_position()
        assert after == expected, f"{description} landed at {after}s, expected {expected}s"

    middle = scrub(0.4)
    assert 40 < middle < 55, middle
    seek("exo_ffwd_with_amount", "Fast forward", middle + 5)
    seek("exo_rew_with_amount", "Rewind", middle)
    near_end = scrub(0.97)
    assert 115 < near_end < 120, near_end
    seek("exo_ffwd_with_amount", "Fast forward", 120)
    near_start = scrub(0.03)
    assert 0 < near_start < 5, near_start
    seek("exo_rew_with_amount", "Rewind", 0)
    print("Both native buttons show and seek 5s, stopping at the ends", flush=True)


def main():
    assert sh("getprop", "ro.kernel.qemu") == "1"
    sh("am", "force-stop", "com.google.android.googlesdksetup")
    adb("install", "-g", sys.argv[1])
    adb("install", sys.argv[2])
    adb("install", sys.argv[4])
    sh("appops", "set", APP, "MANAGE_EXTERNAL_STORAGE", "allow")
    adb("push", sys.argv[3], "/sdcard/Download/" + VIDEO)
    adb("push", str(Path(__file__).resolve().parents[2] / "assets" / "icon.png"), "/sdcard/Download/" + PHOTO)

    app_uid, probe_uid = uid(APP), uid(PROBE)
    assert app_uid != probe_uid
    adb("logcat", "-c")
    sh("am", "start", "-W", "-n", PROBE + "/.Probe")
    expect(lambda: playing(sh("dumpsys", "audio"), probe_uid), "Background stream did not start")
    sh("am", "start", "-W", "-n", APP + "/.MainActivity")
    find("device home|^Home directory$", click=True)
    find("^Download$", click=True)
    find("^" + re.escape(PHOTO) + "$", click=True)
    check_media_title(PHOTO)
    find("^Back from photos$", click=True)
    initial_brightness = window_brightness()
    find("^" + re.escape(VIDEO) + "$", click=True)

    def concurrent():
        audio = sh("dumpsys", "audio")
        return audio if playing(audio, app_uid) and playing(audio, probe_uid) else None

    audio = expect(concurrent, "Expected active audio tracks under two different UIDs")
    time.sleep(1.6)
    verify_background(expect(concurrent, "Concurrent playback stopped"))
    print("Two active media UIDs", app_uid, probe_uid, "with focus remaining in", PROBE, flush=True)

    check_media_title(VIDEO)
    verify_background(expect(concurrent, "Toggling the path interrupted playback"))
    sh("settings", "put", "secure", "immersive_mode_confirmations", "confirmed")
    check_rotation(concurrent)
    check_levels("inline")
    verify_background(expect(concurrent, "Level changes interrupted mixed audio"))
    check_seek_gestures([(0.77, 3), (0.23, 2), (0.23, 8)])

    use_player_control("exo_fullscreen")
    expect(lambda: "expo.modules.video.FullscreenPlayerActivity" in sh("dumpsys", "activity", "top"),
           "The native fullscreen activity did not open")
    use_player_control("exo_play_pause")
    expect(lambda: not playing(sh("dumpsys", "audio"), app_uid), "The fullscreen movie did not pause")
    check_levels("fullscreen")
    check_paused_fullscreen()
    check_seek_buttons()
    assert not playing(sh("dumpsys", "audio"), app_uid), "Seeking resumed a paused movie"
    use_player_control("exo_play_pause")
    expect(concurrent, "The fullscreen movie did not resume alongside background audio")
    sh("input", "keyevent", "KEYCODE_BACK")
    verify_background(expect(concurrent, "Concurrent playback stopped during seek"))
    find("^Back from video$", click=True)
    expect(lambda: not playing(sh("dumpsys", "audio"), app_uid), "Built-in player did not release playback")
    verify_background(sh("dumpsys", "audio"))
    expect(lambda: window_brightness() == initial_brightness, "Window brightness was not restored")
    # Opening from History must discover new siblings in the real folder.
    adb("push", sys.argv[3], "/sdcard/Download/" + NEXT_VIDEO)
    find("^history$", click=True)
    find("^Clear history$")
    find("^" + re.escape(VIDEO) + "$", click=True)
    expect(movie_frame, "Reopening from History did not render the video")
    verify_background(expect(concurrent, "Reopening from History did not restart mixed playback"))
    find("^Save list$")
    find("^Next video$", click=True)
    check_media_title(NEXT_VIDEO)
    find("^Previous video$", click=True)
    check_media_title(VIDEO)
    expect(movie_frame, "Going back did not resume the first video")
    tap_timeline(0.95)
    check_media_title(NEXT_VIDEO)
    expect(movie_frame, "The next video did not start automatically")
    find("^" + re.escape(VIDEO) + "$", click=True, resource="video-thumbnail")
    check_media_title(VIDEO)
    find("^" + re.escape(NEXT_VIDEO) + "$", click=True, resource="video-thumbnail")
    check_media_title(NEXT_VIDEO)
    verify_background(expect(concurrent, "Selecting thumbnails interrupted mixed playback"))
    find("^System viewer$", click=True)
    expect_system_viewer()
    print("One tap launched a separate system handler with a readable video URI", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        try:
            capture = subprocess.check_output(["adb", "exec-out", "screencap", "-p"], timeout=20)
            Path("mix-screen.png").write_bytes(capture)
            sh("uiautomator", "dump", "/data/local/tmp/mix-ui.xml")
        except (OSError, subprocess.SubprocessError) as diagnostic_error:
            print(f"Could not capture failure screen: {diagnostic_error}", file=sys.stderr)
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
