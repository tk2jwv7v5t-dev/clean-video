// English / Arabic UI strings. Elements use data-i18n="key"; scripts call t("key", {vars}).
const STRINGS = {
  en: {
    'doc.title': 'Clean Video',
    'lang.other': 'العربية',
    'theme.aria': 'Toggle theme',
    'nav.home': 'Home', 'nav.features': 'Features', 'nav.pricing': 'Pricing', 'nav.about': 'About', 'nav.help': 'Help',
    'hero.sub': 'Remove unwanted parts. Keep what matters.',
    'tag.fast': 'Fast', 'tag.easy': 'Easy', 'tag.quality': 'High Quality',
    'drop.title': 'Upload Your Video',
    'drop.text': 'Drag and drop your file here, or click to browse',
    'drop.choose': 'Choose File',
    'drop.start': 'Start Cleaning',
    'drop.ready': '{size} · ready to clean',
    'link.or': 'or paste a video link (MKV, MP4…)',
    'link.btn': 'Clean Link',
    'mode.label': 'Process on', 'mode.local': 'This device (private, free)', 'mode.server': 'Server',
    'speed.label': 'Speed', 'speed.fast': 'Fast', 'speed.careful': 'Careful (slower, more precise)',
    'hint.local': 'Your video is analysed on your own device and never uploaded. Keep this tab open and visible while it runs. Works best on a computer with Chrome or Edge.',
    'job.processing': 'Processing…',
    'job.sub.local': 'Your video is analysed on this device. Nothing is uploaded. Keep this tab open and visible.',
    'job.sub.server': 'Your video is being analysed on the server. You can keep this page open; it updates by itself.',
    'job.waiting': 'Waiting in line…',
    'job.opening': 'Opening the file…',
    'job.cancel': 'Cancel', 'job.back': 'Back', 'job.stopped': 'Stopped.', 'job.notfound': 'Not found',
    'job.error': 'Something went wrong.',
    'status.loading': 'Loading models…',
    'status.scanning': 'Scanning…',
    'status.progress': 'Scanning… {pct}% {eta}',
    'status.hidden': 'Keep this tab visible, analysis slows down in the background.',
    'eta.min1': 'about a minute left', 'eta.min': 'about {n} min left', 'eta.h': 'about {n} h left',
    'stage.queued': 'Waiting in line…',
    'stage.downloading': 'Downloading the video…',
    'stage.converting': 'Preparing a copy every browser can play…',
    'stage.frames': 'Sampling frames…',
    'stage.scanning': 'Scanning frames for explicit scenes…',
    'stage.music': 'Listening for music…',
    'stage.working': 'Working…',
    'rev.title': 'Review',
    'rev.intro': 'Cut scenes are skipped and music is muted while you watch. Check the list, add anything the model missed, then watch or save a clean copy.',
    'rev.cut': 'Cut', 'rev.muted': 'Muted', 'rev.mutedMusic': 'Muted (music)', 'rev.mute': 'Mute',
    'rev.timeline': 'Red: cut · Blue: muted',
    'rev.from': 'from 0:00', 'rev.to': 'to 0:00',
    'rev.add': 'Add', 'rev.cutHere': 'Cut here', 'rev.cutHereTitle': 'Cut 5s around the current position',
    'rev.thumbs': 'Thumbnails are blurred. Click one to reveal it.',
    'rev.save': 'Save Clean Copy', 'rev.download': 'Download', 'rev.delete': 'Delete',
    'rev.exportNote': 'Saving a clean copy needs a Clean Video server (see the README). Here you can watch the cleaned version directly.',
    'rev.nothing': 'Nothing was flagged. Watch it through or add sections by hand.',
    'rev.jump': 'Jump just before', 'rev.remove': 'Remove',
    'rev.badge': '🔇 Music muted',
    'rev.sec': '{n}s',
    'rev.audioWarn': 'This browser could not read the audio of this file, so music could not be detected or muted. Scenes were still checked.',
    'rev.confirmLocal': 'Close this video and discard its schedule?',
    'rev.confirmServer': 'Delete this video and its schedule from the server?',
    'export.queued': 'Waiting in line…', 'export.ready': 'Clean copy ready.', 'export.working': 'Saving clean copy… {pct}%',
    'upload.progress': 'Uploading {pct}%',
    'err.timeFormat': 'Enter a start and end like 1:02:30.',
    'err.unsupported': 'This browser is too old for on-device analysis. Use a recent Chrome or Edge on a computer.',
    'err.noLink': 'Links are not set up on this site yet. Upload the file instead, or switch to Server.',
    'err.openLink': 'Could not open that link. It must be a direct link to a video file.',
    'err.openFile': 'This browser cannot open that file. MKV or MP4 with H.264 video and AAC audio works best in Chrome or Edge.',
    'err.upload': 'Upload failed.', 'err.uploadNet': 'Upload failed. Check your connection.',
    'err.length': 'Could not read the length of this video.',
    'err.codec': 'This browser cannot decode the video track of this file (try Chrome or Edge).',
    'err.play': 'The browser could not play this file (unsupported codec?).',
    'err.stalled': 'Playback stalled. The link may be slow or the file unsupported.',
    'feat.fast': 'Ultra Fast', 'feat.fast.d': 'Process your video in seconds',
    'feat.quality': 'High Quality', 'feat.quality.d': 'Keep the best quality',
    'feat.easy': 'Easy to Use', 'feat.easy.d': 'Simple and intuitive',
    'feat.secure': '100% Secure', 'feat.secure.d': 'Your files are safe',
    'foot.tag': 'A smarter way to edit',
  },
  ar: {
    'doc.title': 'Clean Video — نظّف الفيديو',
    'lang.other': 'English',
    'theme.aria': 'تبديل المظهر',
    'nav.home': 'الرئيسية', 'nav.features': 'المميزات', 'nav.pricing': 'الأسعار', 'nav.about': 'عن الموقع', 'nav.help': 'المساعدة',
    'hero.sub': 'احذف الأجزاء غير المرغوبة، وأبقِ ما يهمّك.',
    'tag.fast': 'سريع', 'tag.easy': 'سهل', 'tag.quality': 'جودة عالية',
    'drop.title': 'ارفع الفيديو',
    'drop.text': 'اسحب الملف وأفلته هنا، أو اضغط للاختيار',
    'drop.choose': 'اختر ملفًا',
    'drop.start': 'ابدأ التنظيف',
    'drop.ready': '{size} · جاهز للتنظيف',
    'link.or': 'أو الصق رابط فيديو (MKV أو MP4)',
    'link.btn': 'نظّف الرابط',
    'mode.label': 'المعالجة على', 'mode.local': 'جهازك (خاصة ومجانية)', 'mode.server': 'السيرفر',
    'speed.label': 'السرعة', 'speed.fast': 'سريعة', 'speed.careful': 'دقيقة (أبطأ وأدق)',
    'hint.local': 'يُحلَّل الفيديو على جهازك ولا يُرفع إلى أي مكان. أبقِ هذا التبويب مفتوحًا وظاهرًا أثناء التحليل. يعمل بأفضل شكل على الكمبيوتر بمتصفح Chrome أو Edge.',
    'job.processing': 'جارٍ المعالجة…',
    'job.sub.local': 'يُحلَّل الفيديو على هذا الجهاز ولا يُرفع. أبقِ التبويب مفتوحًا وظاهرًا.',
    'job.sub.server': 'يُحلَّل الفيديو على السيرفر. يمكنك ترك الصفحة مفتوحة وهي تتحدّث تلقائيًا.',
    'job.waiting': 'في الانتظار…',
    'job.opening': 'جارٍ فتح الملف…',
    'job.cancel': 'إلغاء', 'job.back': 'رجوع', 'job.stopped': 'توقّف.', 'job.notfound': 'غير موجود',
    'job.error': 'حدث خطأ ما.',
    'status.loading': 'جارٍ تحميل النماذج…',
    'status.scanning': 'جارٍ الفحص…',
    'status.progress': 'جارٍ الفحص… {pct}% {eta}',
    'status.hidden': 'أبقِ هذا التبويب ظاهرًا، فالتحليل يتباطأ في الخلفية.',
    'eta.min1': 'باقٍ نحو دقيقة', 'eta.min': 'باقٍ نحو {n} دقيقة', 'eta.h': 'باقٍ نحو {n} ساعة',
    'stage.queued': 'في الانتظار…',
    'stage.downloading': 'جارٍ تنزيل الفيديو…',
    'stage.converting': 'جارٍ تجهيز نسخة يشغّلها أي متصفح…',
    'stage.frames': 'جارٍ أخذ اللقطات…',
    'stage.scanning': 'جارٍ فحص اللقطات بحثًا عن مشاهد غير لائقة…',
    'stage.music': 'جارٍ الاستماع للموسيقى…',
    'stage.working': 'جارٍ العمل…',
    'rev.title': 'المراجعة',
    'rev.intro': 'تُتخطّى المشاهد المقصوصة وتُكتم الموسيقى أثناء المشاهدة. راجع القائمة، وأضف ما فات النموذج، ثم شاهد الفيديو أو احفظ نسخة نظيفة.',
    'rev.cut': 'مقصوص', 'rev.muted': 'مكتوم', 'rev.mutedMusic': 'مكتوم (موسيقى)', 'rev.mute': 'كتم',
    'rev.timeline': 'الأحمر: مقصوص · الأزرق: مكتوم',
    'rev.from': 'من 0:00', 'rev.to': 'إلى 0:00',
    'rev.add': 'إضافة', 'rev.cutHere': 'قص هنا', 'rev.cutHereTitle': 'قص 5 ثوانٍ حول الموضع الحالي',
    'rev.thumbs': 'الصور المصغّرة مموّهة. اضغط على الصورة لإظهارها.',
    'rev.save': 'حفظ نسخة نظيفة', 'rev.download': 'تنزيل', 'rev.delete': 'حذف',
    'rev.exportNote': 'حفظ نسخة نظيفة يحتاج سيرفر Clean Video (راجع README). هنا يمكنك مشاهدة النسخة النظيفة مباشرة.',
    'rev.nothing': 'لم يُحدَّد أي شيء. شاهد الفيديو كاملًا أو أضف مقاطع يدويًا.',
    'rev.jump': 'اقفز قبله بقليل', 'rev.remove': 'إزالة',
    'rev.badge': '🔇 تم كتم الموسيقى',
    'rev.sec': '{n} ث',
    'rev.audioWarn': 'لم يتمكن المتصفح من قراءة صوت هذا الملف، فلم يمكن كشف الموسيقى أو كتمها. أما المشاهد فقد فُحصت.',
    'rev.confirmLocal': 'إغلاق هذا الفيديو وتجاهل جدوله؟',
    'rev.confirmServer': 'حذف هذا الفيديو وجدوله من السيرفر؟',
    'export.queued': 'في الانتظار…', 'export.ready': 'النسخة النظيفة جاهزة.', 'export.working': 'جارٍ حفظ النسخة النظيفة… {pct}%',
    'upload.progress': 'جارٍ الرفع {pct}%',
    'err.timeFormat': 'اكتب البداية والنهاية بهذا الشكل: 1:02:30.',
    'err.unsupported': 'هذا المتصفح قديم على التحليل داخل الجهاز. استخدم Chrome أو Edge حديثًا على كمبيوتر.',
    'err.noLink': 'الروابط غير مفعّلة في هذا الموقع بعد. ارفع الملف بدلًا من ذلك، أو بدّل إلى السيرفر.',
    'err.openLink': 'تعذّر فتح الرابط. يجب أن يكون رابطًا مباشرًا لملف فيديو.',
    'err.openFile': 'لا يستطيع هذا المتصفح فتح الملف. ملفات MKV أو MP4 بفيديو H.264 وصوت AAC تعمل بأفضل شكل في Chrome وEdge.',
    'err.upload': 'فشل الرفع.', 'err.uploadNet': 'فشل الرفع. تحقق من اتصالك.',
    'err.length': 'تعذّرت قراءة مدة هذا الفيديو.',
    'err.codec': 'لا يستطيع هذا المتصفح فك ترميز فيديو هذا الملف (جرّب Chrome أو Edge).',
    'err.play': 'لم يستطع المتصفح تشغيل هذا الملف (ربما ترميز غير مدعوم).',
    'err.stalled': 'توقّف التشغيل. ربما الرابط بطيء أو الملف غير مدعوم.',
    'feat.fast': 'سريع جدًا', 'feat.fast.d': 'عالج الفيديو في ثوانٍ',
    'feat.quality': 'جودة عالية', 'feat.quality.d': 'حافظ على أفضل جودة',
    'feat.easy': 'سهل الاستخدام', 'feat.easy.d': 'بسيط وواضح',
    'feat.secure': 'آمن 100%', 'feat.secure.d': 'ملفاتك في أمان',
    'foot.tag': 'طريقة أذكى للتحرير',
  },
};

export const LANGS = Object.keys(STRINGS);
let lang = 'en';

export function getLang() { return lang; }

export function detectLang() {
  const saved = localStorage.getItem('cv-lang');
  if (saved && STRINGS[saved]) return saved;
  return (navigator.language || 'en').toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

export function t(key, vars) {
  let s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

/** Applies the language to every tagged element and flips the page direction. */
export function setLang(next) {
  lang = STRINGS[next] ? next : 'en';
  localStorage.setItem('cv-lang', lang);
  const root = document.documentElement;
  root.lang = lang;
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('doc.title');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
