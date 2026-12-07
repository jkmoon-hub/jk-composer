"""stage1 보컬(반주만 뺀 것)에 잔향 빼기만 적용 → <작업>/vocals_dry/<id>.wav (merge_lead.py 용)."""
import shutil
import sys
from pathlib import Path

from audio_separator.separator import Separator

W = Path(sys.argv[1])
out = W / "vocals_dry"
out.mkdir(exist_ok=True)
tmp = W / "vdr_tmp"
tmp.mkdir(exist_ok=True)
sep = Separator(output_dir=str(tmp), model_file_dir="/workspace/sep-models", output_format="WAV")
sep.load_model(model_filename="dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt")
for f in sorted((W / "vocals").glob("v*_vocals.wav")):
    sid = f.name.split("_")[0]
    outs = [tmp / Path(o).name for o in sep.separate(str(f))]
    keep = [o for o in outs if "(noreverb)" in o.name.lower()][0]
    shutil.move(str(keep), out / f"{sid}.wav")
    for o in outs:
        if o.exists():
            o.unlink()
    print("dereverb", sid, flush=True)
print("DEREVERB_DONE", flush=True)
