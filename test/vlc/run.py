"""Run in a disposable emulator only. Neither app receives storage permissions."""
import re
import subprocess as sp
import time
from xml.etree import ElementTree as ET

VLC = "org.videolan.vlc"
APP = "app.yhwh.playbackcheck"

def adb(*args):
    return sp.check_output(["adb","-e",*args],timeout=90,stderr=sp.STDOUT,text=True).strip()

def shell(*args):
    return adb("shell",*args)

def log():
    return adb("logcat","-d","-s","YhwhPlayCheck:I")

def inspect():
    shell("uiautomator","dump","/data/local/tmp/screen.xml")
    return list(ET.fromstring(adb("exec-out","cat","/data/local/tmp/screen.xml")).iter("node"))

def run():
    adb("logcat","-c")
    print(shell("am","start","-W","-n",APP+"/.Probe"),flush=True)
    time.sleep(4)
    for i in range(7):
        nodes=inspect()
        summary=[(n.get("resource-id","").split("/")[-1], n.get("text") or n.get("content-desc")) for n in nodes if n.get("text") or n.get("content-desc")]
        print("Player",summary[:16],flush=True)
        tips=any("tips" in str(n.attrib).lower() or "player controls" in n.get("text","").lower() for n in nodes)
        for n in nodes:
            label=(n.get("text") or n.get("content-desc") or "").lower().replace("’","'")
            rid=n.get("resource-id","")
            if (rid.endswith(":id/ok") and label=="got it" or
                tips and rid==VLC+":id/close" or
                n.get("package","").endswith("permissioncontroller") and label=="don't allow" or
                n.get("package")=="android" and label in ("wait","ok") or
                n.get("package")==VLC and label in ("resume","continue playback","skip tips")):
                x,y,r,b=map(int,re.findall(r"\d+",n.get("bounds")))
                shell("input","tap",str((x+r)//2),str((b+y)//2))
                break
        else:
            if i>=1: break
        time.sleep(1)
    time.sleep(5)
    for _ in range(5):
        if "result " in log() or "No response" in log(): break
        print("Back", [line.strip()[:180] for line in shell("dumpsys","window").splitlines() if "mCurrentFocus" in line][:1],flush=True)
        shell("input","keyevent","KEYCODE_BACK")
        time.sleep(1.6)
    print(log(),flush=True)
    start=int(re.search(r"request (\d+)",log())[1])
    m=re.search(r"result -1 (\S+) (\d+) (\d+)",log())
    assert m,"No playback position returned by VLC"
    ms, duration=int(m[2]),int(m[3])
    assert 98000<=duration<=102000 and start<=ms<duration, (start,ms,duration)
    return start,ms

assert shell("getprop","ro.kernel.qemu")=="1" or shell("getprop","ro.boot.qemu")=="1"
for pkg,apk in [(VLC,"vlc.apk"),(APP,"probe.apk")]:
    assert not shell("pm","list","packages",pkg)
    print(adb("install",apk),flush=True)
shell("settings","put","system","screen_off_timeout","900000")
shell("settings","put","secure","immersive_mode_confirmations","confirmed")
try:
    a,b=run()
    assert a==25000
    print("PASS VLC played a private clip at requested position and returned progress",b,flush=True)
    for app in (APP,VLC):shell("am","force-stop",app)
    c,d=run()
    assert b==c and d>b
    print("PASS VLC resumed after both apps stopped",a,b,c,d,flush=True)
finally:
    print(adb("logcat","-b","crash","-d","-t","20")[-1000:])
    print([line.strip() for line in shell("dumpsys","package",VLC).splitlines() if "granted=true" in line and "READ_MEDIA" in line])
