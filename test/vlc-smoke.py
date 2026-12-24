"""Exercise Android's actual VIEW dispatch on a fresh, disposable emulator."""
import os, re, subprocess, time, xml.etree.ElementTree as ET

APP = "org.rootenterprise.yhwhmobile"
VLC = "org.videolan.vlc"
VIDEO = "Test #1 [VLC].mp4"
BASELINE = os.environ.get("BASELINE") == "1"

def adb(*args, timeout=18):
    return subprocess.run(["adb", *args], timeout=timeout, check=True, stdout=subprocess.PIPE, text=True).stdout

def sh(*args, **opts):
    return adb("shell", *args, **opts).strip()

def key(name):
    sh("input", "keyevent", name)
    time.sleep(.5)

def screen():
    try:
        raw = sh("uiautomator dump /data/local/tmp/visible.xml >/dev/null && cat /data/local/tmp/visible.xml", timeout=14)
        return [n.attrib for n in ET.fromstring(raw[raw.index('<?xml'):raw.index('</hierarchy>') + 12]).iter('node')]
    except (ValueError, ET.ParseError, subprocess.SubprocessError):
        return []

def labels(nodes):
    return [x.get('text','') or x.get('content-desc','') for x in nodes if x.get('text','') or x.get('content-desc','')]

def match(nodes, pattern):
    for node in nodes:
        if any(re.search(pattern, node.get(attr, ''), re.I) for attr in ('text','content-desc','resource-id')):
            return node

def tap(node):
    assert node
    x1,y1,x2,y2 = map(int, re.findall(r'\d+',node['bounds']))
    print("Tap", labels([node]) or node.get('resource-id'), node['bounds'])
    sh("input", "tap", str((x1+x2)//2),str((y1+y2)//2))
    time.sleep(.7)

def expect(pattern, attempts=5, click=False):
    for _ in range(attempts):
        nodes = screen()
        n = match(nodes, pattern)
        if n:
            if click: tap(n)
            return nodes
        time.sleep(.5)
    raise AssertionError((pattern, labels(nodes)))

def activity():
    report = sh('dumpsys activity activities')
    return next((line.strip() for line in report.splitlines() if 'topResumedActivity' in line or 'mResumedActivity' in line), '')

def player_status():
    info=sh("dumpsys media_session")
    return [line.strip() for line in info.splitlines() if 'metadata:' in line or 'state=PlaybackState' in line or 'package=org.videolan' in line or 'description=' in line]

def grant_switch(package):
    time.sleep(1)
    nodes=screen()
    print("Permission page",activity(),labels(nodes))
    assert any(n['package']=='com.android.settings' for n in nodes)
    toggle=next((n for n in nodes if n.get("checkable")=="true"),None)
    assert toggle, 'Expected single app switch'
    if toggle['checked']=='false': tap(toggle)
    time.sleep(1)
    state=sh("appops get",package,"MANAGE_EXTERNAL_STORAGE")
    print(package,state)
    assert "allow" in state
    key("BACK")

def open_video(first):
    expect('^'+re.escape(VIDEO)+'$', click=True)
    if first and not BASELINE:
        expect('^VLC settings$',click=True)
        grant_switch(VLC)
    for _ in range(6):
        time.sleep(1)
        top=activity()
        if VLC in top: break
        nodes=screen()
        print('Viewer choice',top,labels(nodes))
        button=match(nodes, r'^Just once$|^Always$') if not match(nodes,'^VLC$') else None
        if not button or button.get('enabled')=='false':
            button=match(nodes, r'^VLC$|^VLC for Android$')
        if button: tap(button)
        confirm=match(screen(), r'^Just once$|^Always$')
        if confirm and confirm.get('enabled')=='true': tap(confirm)
    print('Active player',activity())
    assert VLC in activity()

def play():
    resume_dialog=False
    for _ in range(10):
        nodes=screen()
        print("Player labels",labels(nodes)[:28])
        if not BASELINE:
            assert not match(nodes, r'Without the storage permission'), "VLC warning shown"
        button=match(nodes, r'^Resume$|^Continue playback$|^Start over$')
        if button and match(nodes, r'^Resume$|^Continue playback$'):
            resume_dialog=True
            tap(match(nodes, r'^Resume$|^Continue playback$'))
            continue
        button=match(nodes, r'^Allow$|^Skip$|^Next$|^Done$|^Got it$|^OK, got it$|^Start playing$|^Start VLC$|^While using the app$')
        if button:
            tap(button)
            continue
        state=player_status()
        print("Session",state[:12])
        if "state=3" in str(state) or 'PLAYING' in str(state):
            return state, resume_dialog
        time.sleep(1)
    raise AssertionError("No playing session")

def main():
    print("Initial storage permissions",sh('appops get',APP,'MANAGE_EXTERNAL_STORAGE'),sh('appops get',VLC,'MANAGE_EXTERNAL_STORAGE'))
    sh('am start -W -n',APP+'/.MainActivity')
    expect(r'manage all files|all files access',attempts=10)
    grant_switch(APP)
    if not BASELINE:
        expect('^Review$',click=True)
        nodes=expect('VLC.*All files access')
        print("YHWH permissions",labels(nodes))
        if not match(nodes,'Request missing YHWH permissions'):
            sh('input swipe 500 1800 500 600 450')
            expect('Request missing YHWH permissions')
        key("BACK")
    expect('device home|^Home directory$',click=True)
    expect('^Download$',click=True)
    open_video(first=True)
    start,_=play()
    time.sleep(8)
    sh('input keyevent KEYCODE_MEDIA_FAST_FORWARD')
    time.sleep(3)
    end=player_status()
    print('First play',end[:12])
    def position(state):
        m=re.search(r'position=(\d+)',str(state))
        return int(m[1]) if m else 0
    key('BACK')
    for _ in range(3):
        if APP in activity(): break
        key('BACK')
    if BASELINE:
        print('Baseline complete')
        return
    open_video(first=False)
    again,dialog=play()
    print('Second play',again[:12])
    print('Resume dialog',dialog,'positions (ms)',position(start),position(end),position(again))
    assert 'Test #1 [VLC]' in str(again) or 'Test #1 [VLC]' in str(end)
    assert dialog or position(again) >= 7000, 'Resume not confirmed'
    print('PASS: YHWH → VLC view, title and resume')

try:
    main()
except Exception:
    print('Last activity',activity())
    print('UI',labels(screen()))
    print('Media',player_status()[:14])
    print('Recent launch and crashes',sh("logcat -d -t 2000 ActivityTaskManager:I AndroidRuntime:E ReactNativeJS:E '*:S'")[-3800:])
    raise
