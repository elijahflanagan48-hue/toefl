# Voice without the Mac: pip install kokoro-onnx; models: github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0 (next to this file).
# say(text, "af_bella", "out.mp3", speed): A .86, B .92, C .98. Check with audio-check/hoarse.py and text.py.
import subprocess,soundfile as sf,json,sys
from kokoro_onnx import Kokoro
K=Kokoro('kokoro-v1.0.onnx','voices-v1.0.bin')
def say(text,voice,out,speed=.92):
    a,sr=K.create(text,voice=voice,speed=speed,lang='en-us'); sf.write('/tmp/x.wav',a,sr)
    subprocess.run(['ffmpeg','-v','error','-y','-i','/tmp/x.wav','-af','silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.15,areverse,highpass=f=70,acompressor=threshold=-20dB:ratio=3:attack=5:release=120,loudnorm=I=-15:TP=-1:LRA=7,alimiter=limit=0.9,adelay=60,apad=pad_dur=0.25,aresample=24000','-ac','1','-b:a','80k',out],check=True)
