#!/usr/bin/env bash
# Compile the independent audio app and its separate UI driver with the runner's Android SDK.
set -euo pipefail
src=$(cd "$(dirname "$0")" && pwd)
probe_output=$(realpath -m "${1:?probe apk}")
controls_output=$(realpath -m "${2:?controls apk}")
sdk="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
tools="${BUILD_TOOLS:-$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
keytool -genkeypair -alias fixture -keyalg RSA -validity 2 -dname CN=Fixture -keystore test.p12 -storepass fixture >/dev/null 2>&1

build_apk() {
  local folder=$1 source=$2 output=$3
  mkdir -p "$folder/classes" "$folder/dex"
  if [[ -n "${ECJ_JAR:-}" ]]; then
    java -jar "$ECJ_JAR" -1.8 -classpath "$sdk" -d "$folder/classes" "$source"
  else
    javac --release 8 -classpath "$sdk" -d "$folder/classes" "$source"
  fi
  "$tools/d8" --min-api 26 --lib "$sdk" --output "$folder/dex" "$folder"/classes/org/yhwh/*/*.class
  "$tools/aapt2" link -I "$sdk" --manifest "$(dirname "$source")/AndroidManifest.xml" -o "$folder/app.apk"
  zip -qj "$folder/app.apk" "$folder/dex/classes.dex"
  "$tools/zipalign" -f 4 "$folder/app.apk" "$folder/aligned.apk"
  "$tools/apksigner" sign --ks test.p12 --ks-pass pass:fixture --out "$output" "$folder/aligned.apk"
}
build_apk probe "$src/Probe.java" "$probe_output"
build_apk controls "$src/controls/Controls.java" "$controls_output"
