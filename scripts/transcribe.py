"""Emit the spoken words and their times on the reviewed media's own clock."""
import json
import sys
import subprocess
import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel("small", device="cpu", compute_type="int8")
pcm = subprocess.check_output(["ffmpeg", "-nostdin", "-v", "error", "-i", sys.argv[1],
                               "-map", "0:a:0", "-vn", "-ar", "16000", "-ac", "1", "-f", "f32le", "-"])
segments, _ = model.transcribe(np.frombuffer(pcm, dtype=np.float32), word_timestamps=True, vad_filter=True)
words = []
for segment in segments:
    for word in segment.words or []:
        if word.word.strip():
            words.append({"text": word.word.strip(), "start": word.start, "end": word.end})
print(json.dumps(words, ensure_ascii=False))
