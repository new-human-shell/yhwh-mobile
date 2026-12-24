#!/bin/bash
set -eu
tools=$ANDROID_HOME/build-tools/35.0.0
api=$ANDROID_HOME/platforms/android-35/android.jar
mkdir -p assets classes
ffmpeg -nostdin -loglevel error -f lavfi -i testsrc2=s=320x180:r=12 -t 100 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -y assets/clip.mp4
javac -source 8 -target 8 -classpath "$api" -d classes Probe.java
"$tools/d8" --min-api 26 --lib "$api" classes/app/yhwh/playbackcheck/*.class
"$tools/aapt2" link -I "$api" --manifest AndroidManifest.xml -A assets -o unsigned.apk
zip -q unsigned.apk classes.dex
"$tools/zipalign" 4 unsigned.apk aligned.apk
keytool -genkeypair -keystore test.jks -alias probe -keyalg RSA -storepass android -keypass android -validity 2 -dname 'CN=Android test'
"$tools/apksigner" sign --ks test.jks --ks-pass pass:android --out probe.apk aligned.apk
