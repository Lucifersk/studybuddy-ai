#!/bin/zsh
set -euo pipefail

SCRIPT_DIR=${0:A:h}
cd "$SCRIPT_DIR"

python3 make_story_frames.py
if [[ ! -s voice-story.aiff ]]; then
  say -v Tara -o voice-story.aiff -f narration-story.txt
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
  -i voice-story.aiff \
  -f lavfi -t 30 -i "sine=frequency=196:sample_rate=44100" \
  -f lavfi -t 30 -i "sine=frequency=246.94:sample_rate=44100" \
  -f lavfi -t 30 -i "anoisesrc=color=pink:amplitude=0.014:sample_rate=44100" \
  -f lavfi -i "anoisesrc=color=white:amplitude=0.14:duration=0.75:sample_rate=48000" \
  -f lavfi -i "sine=frequency=980:duration=0.15:sample_rate=48000" \
  -f lavfi -i "sine=frequency=58:duration=0.55:sample_rate=48000" \
  -filter_complex "
    [0:v]zoompan=z='min(zoom+0.00013,1.022)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=138:s=1080x1920:fps=30,format=yuv420p[v0];
    [1:v]zoompan=z='min(zoom+0.00016,1.027)':x='max(0,iw/2-(iw/zoom/2)-15+on*0.14)':y='ih/2-(ih/zoom/2)':d=138:s=1080x1920:fps=30,format=yuv420p[v1];
    [2:v]zoompan=z='min(zoom+0.00014,1.024)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=138:s=1080x1920:fps=30,format=yuv420p[v2];
    [3:v]zoompan=z='min(zoom+0.00012,1.020)':x='iw/2-(iw/zoom/2)':y='max(0,ih/2-(ih/zoom/2)-12+on*0.10)':d=138:s=1080x1920:fps=30,format=yuv420p[v3];
    [4:v]zoompan=z='min(zoom+0.00012,1.021)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=138:s=1080x1920:fps=30,format=yuv420p[v4];
    [5:v]zoompan=z='max(1.022-on*0.00014,1.002)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=138:s=1080x1920:fps=30,format=yuv420p[v5];
    [6:v]zoompan=z='min(zoom+0.00014,1.024)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=138:s=1080x1920:fps=30,format=yuv420p[v6];
    [7:v]zoompan=z='min(zoom+0.00010,1.018)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=138:s=1080x1920:fps=30,format=yuv420p[v7];
    [v0][v1]xfade=transition=fade:duration=0.90:offset=3.70[x1];
    [x1][v2]xfade=transition=fadewhite:duration=0.50:offset=7.40[x2];
    [x2][v3]xfade=transition=coverleft:duration=0.90:offset=11.10[x3];
    [x3][v4]xfade=transition=hblur:duration=0.90:offset=14.80[x4];
    [x4][v5]xfade=transition=circleopen:duration=0.90:offset=18.50[x5];
    [x5][v6]xfade=transition=slideup:duration=0.90:offset=22.20[x6];
    [x6][v7]xfade=transition=smoothleft:duration=0.90:offset=25.90,eq=saturation=1.055:contrast=1.025,unsharp=5:5:0.34:3:3:0,vignette=PI/7,fade=t=in:st=0:d=0.30,fade=t=out:st=29.58:d=0.42[v];
    [8:a]atempo=0.94,adelay=300|300,highpass=f=85,equalizer=f=250:t=q:w=1:g=-2,equalizer=f=3200:t=q:w=1:g=2.5,deesser=i=0.25:m=0.45:f=0.45,acompressor=threshold=0.09:ratio=2.25:attack=12:release=130:makeup=1.45,speechnorm=e=6.25:r=0.00001:l=1,apad,atrim=0:30,asplit=2[voice_sc][voice_mix];
    [9:a]volume=0.009,lowpass=f=620,afade=t=in:st=0:d=1.4,afade=t=out:st=27:d=3[p1];
    [10:a]volume=0.006,lowpass=f=620,afade=t=in:st=0:d=1.4,afade=t=out:st=27:d=3[p2];
    [11:a]highpass=f=120,lowpass=f=650,volume=0.022,afade=t=in:st=0:d=1.5,afade=t=out:st=27:d=3[texture];
    [12:a]highpass=f=700,lowpass=f=6800,afade=t=in:st=0:d=0.07,afade=t=out:st=0.18:d=0.52,volume=0.20,asplit=7[w1][w2][w3][w4][w5][w6][w7];
    [w1]adelay=3600|3600[wd1];[w2]adelay=7300|7300[wd2];[w3]adelay=11000|11000[wd3];[w4]adelay=14700|14700[wd4];[w5]adelay=18400|18400[wd5];[w6]adelay=22100|22100[wd6];[w7]adelay=25800|25800[wd7];
    [13:a]afade=t=out:st=0.04:d=0.11,volume=0.10,asplit=6[t1][t2][t3][t4][t5][t6];
    [t1]adelay=11100|11100[td1];[t2]adelay=14800|14800[td2];[t3]adelay=18500|18500[td3];[t4]adelay=22200|22200[td4];[t5]adelay=25900|25900[td5];[t6]adelay=28400|28400[td6];
    [14:a]afade=t=in:st=0:d=0.02,afade=t=out:st=0.12:d=0.42,volume=0.34,adelay=7380|7380[boom];
    [wd1][wd2][wd3][wd4][wd5][wd6][wd7][td1][td2][td3][td4][td5][td6][boom]amix=inputs=14:normalize=0[sfx];
    [p1][p2][texture]amix=inputs=3:normalize=0,tremolo=f=0.13:d=0.22[ambience];
    [ambience][sfx]amix=inputs=2:normalize=0[bed];
    [bed][voice_sc]sidechaincompress=threshold=0.025:ratio=8:attack=18:release=330[ducked];
    [voice_mix][ducked]amix=inputs=2:duration=longest:dropout_transition=1:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=7,volume=1.35[a]
  " \
  -map "[v]" -map "[a]" \
  -t 30 -r 30 -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart buddy-ai-story-30s-reel.mp4

ffprobe -v error -show_entries format=duration,size -show_entries stream=index,codec_name,width,height,r_frame_rate -of json buddy-ai-story-30s-reel.mp4
