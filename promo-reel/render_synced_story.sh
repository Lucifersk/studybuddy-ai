#!/bin/zsh
set -euo pipefail

SCRIPT_DIR=${0:A:h}
cd "$SCRIPT_DIR"

python3 make_story_frames.py

mkdir -p story-voice/rendered
if [[ ! -s story-voice/rendered/01-struggle.aiff ]]; then
  for source in story-voice/*.txt; do
    base=${source:t:r}
    say -v Tara -o "story-voice/rendered/${base}.aiff" -f "$source"
  done
fi

ffmpeg -y -hide_banner \
  -i story-frames/story-1.jpg \
  -i story-frames/story-2.jpg \
  -i story-frames/story-3.jpg \
  -i story-frames/story-4.jpg \
  -i story-frames/story-5.jpg \
  -i story-frames/story-6.jpg \
  -i story-frames/story-7.jpg \
  -i story-frames/story-8.jpg \
  -i story-voice/rendered/01-struggle.aiff \
  -i story-voice/rendered/02-realization.aiff \
  -i story-voice/rendered/03-boom.aiff \
  -i story-voice/rendered/04-input.aiff \
  -i story-voice/rendered/05-flashcards.aiff \
  -i story-voice/rendered/06-recall.aiff \
  -i story-voice/rendered/07-quiz.aiff \
  -i story-voice/rendered/08-result.aiff \
  -f lavfi -t 60 -i "sine=frequency=196:sample_rate=44100" \
  -f lavfi -t 60 -i "sine=frequency=246.94:sample_rate=44100" \
  -f lavfi -t 60 -i "anoisesrc=color=pink:amplitude=0.014:sample_rate=44100" \
  -f lavfi -i "anoisesrc=color=white:amplitude=0.14:duration=0.75:sample_rate=48000" \
  -f lavfi -i "sine=frequency=980:duration=0.15:sample_rate=48000" \
  -f lavfi -i "sine=frequency=58:duration=0.55:sample_rate=48000" \
  -filter_complex "
    [0:v]zoompan=z='min(zoom+0.00008,1.022)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=282:s=1080x1920:fps=30,format=yuv420p[v0];
    [1:v]zoompan=z='min(zoom+0.00012,1.024)':x='max(0,iw/2-(iw/zoom/2)-14+on*0.09)':y='ih/2-(ih/zoom/2)':d=189:s=1080x1920:fps=30,format=yuv420p[v1];
    [2:v]zoompan=z='min(zoom+0.00011,1.022)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=207:s=1080x1920:fps=30,format=yuv420p[v2];
    [3:v]zoompan=z='min(zoom+0.00008,1.020)':x='iw/2-(iw/zoom/2)':y='max(0,ih/2-(ih/zoom/2)-12+on*0.07)':d=254:s=1080x1920:fps=30,format=yuv420p[v3];
    [4:v]zoompan=z='min(zoom+0.00010,1.021)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=207:s=1080x1920:fps=30,format=yuv420p[v4];
    [5:v]zoompan=z='max(1.022-on*0.00010,1.002)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=216:s=1080x1920:fps=30,format=yuv420p[v5];
    [6:v]zoompan=z='min(zoom+0.00010,1.023)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=220:s=1080x1920:fps=30,format=yuv420p[v6];
    [7:v]zoompan=z='min(zoom+0.00006,1.019)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=325:s=1080x1920:fps=30,format=yuv420p[v7];
    [v0][v1]xfade=transition=fade:duration=0.55:offset=8.85[x1];
    [x1][v2]xfade=transition=fadewhite:duration=0.55:offset=14.60[x2];
    [x2][v3]xfade=transition=coverleft:duration=0.55:offset=20.95[x3];
    [x3][v4]xfade=transition=hblur:duration=0.55:offset=28.8667[x4];
    [x4][v5]xfade=transition=circleopen:duration=0.55:offset=35.2167[x5];
    [x5][v6]xfade=transition=slideup:duration=0.55:offset=41.8667[x6];
    [x6][v7]xfade=transition=smoothleft:duration=0.55:offset=48.65,eq=saturation=1.055:contrast=1.025,unsharp=5:5:0.34:3:3:0,vignette=PI/7,fade=t=in:st=0:d=0.30,fade=t=out:st=59.05:d=0.43[v];
    [8:a]atempo=1.06,adelay=150|150[c1];
    [9:a]atempo=1.06,adelay=9000|9000[c2];
    [10:a]atempo=1.06,adelay=14750|14750[c3];
    [11:a]atempo=1.06,adelay=21100|21100[c4];
    [12:a]atempo=1.06,adelay=29020|29020[c5];
    [13:a]atempo=1.06,adelay=35370|35370[c6];
    [14:a]atempo=1.06,adelay=42020|42020[c7];
    [15:a]atempo=1.06,adelay=48800|48800[c8];
    [c1][c2][c3][c4][c5][c6][c7][c8]amix=inputs=8:duration=longest:normalize=0,highpass=f=85,equalizer=f=250:t=q:w=1:g=-2,equalizer=f=3200:t=q:w=1:g=2.5,deesser=i=0.25:m=0.45:f=0.45,acompressor=threshold=0.09:ratio=2.25:attack=12:release=130:makeup=1.45,speechnorm=e=6.25:r=0.00001:l=1,apad,atrim=0:59.48,asplit=2[voice_sc][voice_mix];
    [16:a]volume=0.009,lowpass=f=620,afade=t=in:st=0:d=1.4,afade=t=out:st=56.5:d=2.8[p1];
    [17:a]volume=0.006,lowpass=f=620,afade=t=in:st=0:d=1.4,afade=t=out:st=56.5:d=2.8[p2];
    [18:a]highpass=f=120,lowpass=f=650,volume=0.022,afade=t=in:st=0:d=1.5,afade=t=out:st=56.5:d=2.8[texture];
    [19:a]highpass=f=700,lowpass=f=6800,afade=t=in:st=0:d=0.07,afade=t=out:st=0.18:d=0.52,volume=0.19,asplit=7[w1][w2][w3][w4][w5][w6][w7];
    [w1]adelay=8700|8700[wd1];[w2]adelay=14450|14450[wd2];[w3]adelay=20800|20800[wd3];[w4]adelay=28720|28720[wd4];[w5]adelay=35070|35070[wd5];[w6]adelay=41720|41720[wd6];[w7]adelay=48500|48500[wd7];
    [20:a]afade=t=out:st=0.04:d=0.11,volume=0.09,asplit=6[t1][t2][t3][t4][t5][t6];
    [t1]adelay=21000|21000[td1];[t2]adelay=28920|28920[td2];[t3]adelay=35270|35270[td3];[t4]adelay=41920|41920[td4];[t5]adelay=48700|48700[td5];[t6]adelay=55100|55100[td6];
    [21:a]afade=t=in:st=0:d=0.02,afade=t=out:st=0.12:d=0.42,volume=0.34,adelay=14550|14550[boom];
    [wd1][wd2][wd3][wd4][wd5][wd6][wd7][td1][td2][td3][td4][td5][td6][boom]amix=inputs=14:normalize=0[sfx];
    [p1][p2][texture]amix=inputs=3:normalize=0,tremolo=f=0.13:d=0.22[ambience];
    [ambience][sfx]amix=inputs=2:normalize=0[bed];
    [bed][voice_sc]sidechaincompress=threshold=0.025:ratio=8:attack=18:release=330[ducked];
    [voice_mix][ducked]amix=inputs=2:duration=longest:dropout_transition=1:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=7,volume=1.35[a]
  " \
  -map "[v]" -map "[a]" \
  -t 59.48 -r 30 -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart buddy-ai-synced-story-reel.mp4

ffprobe -v error -show_entries format=duration,size -show_entries stream=index,codec_name,width,height,r_frame_rate -of json buddy-ai-synced-story-reel.mp4
