#!/usr/bin/env bash
# Check the final DEX, since type checks and debug builds skip release shrinking.
# Usage: bash test/android-release.sh path/to/app-release.apk [path/to/dexdump]
set -euo pipefail
apk=${1:?Expected a release APK}
dexdump=${2:-dexdump}

"$dexdump" "$apk" | awk '
  BEGIN {
    required["Landroidx/work/impl/WorkDatabase_Impl;"] = 1
    required["Landroidx/work/OverwritingInputMerger;"] = 1
  }
  /Class descriptor/ { cls = $NF; gsub(/\047/, "", cls); init = 0 }
  /name +:/ { init = ($NF == "\047<init>\047") }
  /type +:/ && init && $NF == "\047()V\047" { delete required[cls] }
  END {
    for (cls in required) {
      print "Missing no-arg constructor in " cls > "/dev/stderr"
      failed = 1
    }
    exit failed
  }
'
