#!/usr/bin/env bash
# Green sync stripe followed by the playback second, low bit first (red = 1, blue = 0).
# The device tests decode these stripes from the displayed frame after each gesture.
set -euo pipefail
filter='drawbox=x=0:y=0:w=16:h=ih:color=lime:t=fill'
for bit in {0..6}; do
  filter+=",drawbox=x=$((16*(bit+1))):y=0:w=16:h=ih:color=red:t=fill:enable='bitand(floor(t),$((1<<bit)))'"
done
ffmpeg -loglevel error -y -f lavfi -i color=c=blue:s=128x80:r=4 \
  -f lavfi -i sine=frequency=660:sample_rate=22050 -t 120 -vf "$filter" \
  -c:v libx264 -preset fast -crf 28 -g 4 -pix_fmt yuv420p \
  -c:a aac -b:a 16k -movflags +faststart "$(dirname "$0")/mix-check.mp4"
