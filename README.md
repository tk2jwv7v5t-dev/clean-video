# Clean Video

ألصق رابط فيديو (MKV أو MP4) أو ارفع ملف، والموقع:

- **يقص** المشاهد المخلة (مع هامش أمان ثانيتين قبل وبعد، ودمج المقاطع القريبة)
- **يكتم** الموسيقى
- يعرض لك قائمة المقاطع لتراجعها وتضيف أو تشيل قبل المشاهدة
- يشغّل الفيديو وهو يطبق الحجب مباشرة، أو **يحفظ نسخة نظيفة** للتنزيل

كل التحليل يصير على السيرفر نفسه بموديلات مفتوحة المصدر (NudeNet للصورة و YAMNet للصوت). الفيلم ما يطلع لأي جهة خارجية، والملفات تنحذف تلقائيًا بعد 6 ساعات من آخر استخدام.

> الحجب ليس مضمونًا 100%. الموديلات ممكن تفوّت لقطة، خصوصًا في المشاهد المظلمة أو السريعة. راجع القائمة قبل المشاهدة.

## التشغيل

```bash
docker compose up --build
```

أو بدون compose:

```bash
docker build -t clean-video .
docker run -p 8000:8000 -v clean-video-data:/data clean-video
```

ثم افتح http://localhost:8000

## الإعدادات (متغيرات البيئة)

| المتغير | الافتراضي | المعنى |
|---|---|---|
| `CV_NSFW_THRESHOLD` | `0.25` | أقل = حجب أكثر |
| `CV_MUSIC_THRESHOLD` | `0.30` | أقل = كتم أكثر |
| `CV_MAX_BYTES` | 20 GB | أكبر حجم ملف |
| `CV_JOB_TTL_HOURS` | `6` | متى تنحذف الملفات |

## التطوير

```bash
python3 -m venv .venv && .venv/bin/pip install -r server/requirements.txt pytest
mkdir -p models && curl -fsSL -o models/yamnet.tflite <رابط YAMNet في Dockerfile>
cd server && ../.venv/bin/python -m pytest -q
../.venv/bin/uvicorn app.main:app --reload
```
