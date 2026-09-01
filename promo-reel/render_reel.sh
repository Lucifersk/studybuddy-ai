#!/bin/zsh
set -euo pipefail

SCRIPT_DIR=${0:A:h}
cd "$SCRIPT_DIR"

python3 make_frames.py
if [[ ! -s voice-premium.aiff ]]; then
  say -v Tara -o voice-premium.aiff -f narration-premium.txt
fi

ffmpeg -y -hide_banner \
  -i frames/scene-1.jpg \
  -i frames/scene-2.jpg \
  -i frames/scene-3.jpg \
  -i frames/scene-4.jpg \
  -i frames/scene-5.jpg \
  -i frames/scene-6.jpg \
  -i voice-premium.aiff \
  -f lavfi -t 30 -i "sine=frequency=220:sample_rate=44100" \
  -f lavfi -t 30 -i "sine=frequency=277.18:sample_rate=44100" \
  -f lavfi -t 30 -i "anoisesrc=color=pink:amplitude=0.015:sample_rate=44100" \
  -f lavfi -i "anoisesrc=color=white:amplitude=0.12:duration=0.70:sample_rate=48000" \
  -f lavfi -i "sine=frequency=980:duration=0.16:sample_rate=48000" \
  -filter_complex "
    [0:v]zoompan=z='min(zoom+0.00012,1.021)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=174:s=1080x1920:fps=30,format=yuv420p[v0];
    [1:v]zoompan=z='min(zoom+0.00012,1.021)':x='max(0,iw/2-(iw/zoom/2)-12+on*0.12)':y='ih/2-(ih/zoom/2)':d=174:s=1080x1920:fps=30,format=yuv420p[v1];
    [2:v]zoompan=z='min(zoom+0.00013,1.023)':x='iw/2-(iw/zoom/2)':y='max(0,ih/2-(ih/zoom/2)-18+on*0.12)':d=174:s=1080x1920:fps=30,format=yuv420p[v2];
    [3:v]zoompan=z='max(1.022-on*0.00012,1.001)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=174:s=1080x1920:fps=30,format=yuv420p[v3];
    [4:v]zoompan=z='min(zoom+0.00014,1.024)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=174:s=1080x1920:fps=30,format=yuv420p[v4];
    [5:v]zoompan=z='min(zoom+0.00010,1.018)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=174:s=1080x1920:fps=30,format=yuv420p[v5];
    [v0][v1]xfade=transition=coverleft:duration=0.96:offset=4.84[x1];
    [x1][v2]xfade=transition=zoomin:duration=0.96:offset=9.68[x2];
    [x2][v3]xfade=transition=hblur:duration=0.96:offset=14.52[x3];
    [x3][v4]xfade=transition=slideup:duration=0.96:offset=19.36[x4];
    [x4][v5]xfade=transition=circleopen:duration=0.96:offset=24.20,eq=saturation=1.05:contrast=1.025,unsharp=5:5:0.35:3:3:0,vignette=PI/6,fade=t=in:st=0:d=0.30,fade=t=out:st=29.55:d=0.45[v];
    [6:a]atempo=0.92,adelay=350|350,highpass=f=85,equalizer=f=240:t=q:w=1:g=-2.2,equalizer=f=3200:t=q:w=1:g=2.4,deesser=i=0.25:m=0.45:f=0.45,acompressor=threshold=0.09:ratio=2.3:attack=12:release=130:makeup=1.45,speechnorm=e=6.25:r=0.00001:l=1,apad,atrim=0:30,asplit=2[voice_sc][voice_mix];
    [7:a]volume=0.010,lowpass=f=650,afade=t=in:st=0:d=1.3,afade=t=out:st=27.5:d=2.5[tone1];
    [8:a]volume=0.007,lowpass=f=650,afade=t=in:st=0:d=1.3,afade=t=out:st=27.5:d=2.5[tone2];
    [9:a]highpass=f=120,lowpass=f=650,volume=0.025,afade=t=in:st=0:d=1.5,afade=t=out:st=27:d=3[texture];
    [10:a]highpass=f=700,lowpass=f=6500,afade=t=in:st=0:d=0.08,afade=t=out:st=0.16:d=0.50,volume=0.20,asplit=5[w1][w2][w3][w4][w5];
    [w1]adelay=4740|4740[wd1];[w2]adelay=9580|9580[wd2];[w3]adelay=14420|14420[wd3];[w4]adelay=19260|19260[wd4];[w5]adelay=24100|24100[wd5];
    [11:a]afade=t=out:st=0.04:d=0.12,volume=0.12,asplit=5[t1][t2][t3][t4][t5];
    [t1]adelay=4840|4840[td1];[t2]adelay=9680|9680[td2];[t3]adelay=14520|14520[td3];[t4]adelay=19360|19360[td4];[t5]adelay=24200|24200[td5];
    [wd1][wd2][wd3][wd4][wd5][td1][td2][td3][td4][td5]amix=inputs=10:normalize=0[sfx];
    [tone1][tone2][texture]amix=inputs=3:normalize=0,tremolo=f=0.13:d=0.22[ambience];
    [ambience][sfx]amix=inputs=2:normalize=0[bed];
    [bed][voice_sc]sidechaincompress=threshold=0.025:ratio=8:attack=20:release=350[ducked];
    [voice_mix][ducked]amix=inputs=2:duration=longest:dropout_transition=1:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=7,volume=1.35[a]
  " \
  -map "[v]" -map "[a]" \
  -t 30 -r 30 -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart buddy-ai-effects-30s-reel.mp4

ffprobe -v error -show_entries format=duration,size -show_entries stream=index,codec_name,width,height,r_frame_rate -of json buddy-ai-effects-30s-reel.mp4
