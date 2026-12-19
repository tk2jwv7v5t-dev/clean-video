FROM python:3.12-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY server/requirements.txt server/requirements.txt
RUN pip install --no-cache-dir -r server/requirements.txt

# Music classifier (YAMNet, Apache-2.0). The NudeNet model ships inside its pip package.
RUN mkdir -p models && curl -fsSL -o models/yamnet.tflite \
    https://storage.googleapis.com/download.tensorflow.org/models/tflite/task_library/audio_classification/android/lite-model_yamnet_classification_tflite_1.tflite

COPY server server
COPY web web

ENV CV_DATA_DIR=/data
VOLUME /data
EXPOSE 8000
WORKDIR /srv/server
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fs http://localhost:8000/api/health || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
