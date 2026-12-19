import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("CV_DATA_DIR", ROOT / "data"))
WEB_DIR = Path(os.environ.get("CV_WEB_DIR", ROOT / "web"))
YAMNET_PATH = Path(os.environ.get("CV_YAMNET", ROOT / "models" / "yamnet.tflite"))

MAX_BYTES = int(os.environ.get("CV_MAX_BYTES", 20 * 1024**3))        # 20 GB
JOB_TTL_HOURS = float(os.environ.get("CV_JOB_TTL_HOURS", 6))
ALLOW_PRIVATE_URLS = os.environ.get("CV_ALLOW_PRIVATE_URLS") == "1"   # local testing only

# Detection (high sensitivity by default: cut on any doubt)
FRAME_STEP = 0.5          # seconds between sampled frames
NSFW_THRESHOLD = float(os.environ.get("CV_NSFW_THRESHOLD", 0.25))
CUT_PAD = 2.0             # safety margin before/after each cut
CUT_GAP = 3.0             # merge cuts closer than this
MUSIC_THRESHOLD = float(os.environ.get("CV_MUSIC_THRESHOLD", 0.30))
MUTE_PAD = 0.5
MUTE_GAP = 2.0
