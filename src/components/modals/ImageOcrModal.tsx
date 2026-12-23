import React, { useState, useEffect, useRef } from 'react';
import { useDialogFocus } from '../../app/useDialogFocus';
import {
  X,
  Upload,
  Sparkles,
  Loader2,
  CheckCircle2,
  Trash2,
  Plus,
  Key,
  Cpu,
  Eye,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { BOQItem } from '../../types/tender';
import { extractBOQFromImage, extractBOQWithGeminiVision, testGeminiApiKey, geminiFailureKind, GEMINI_CREDIT_MESSAGE, GEMINI_SPEND_CAP_MESSAGE, GEMINI_QUOTA_MESSAGE, compressImageDataUrl, detectWriting, ReadingPages, ReadItem, Writing } from '../../utils/ocrService';
import { lowResolutionPages, LOW_RESOLUTION_EDGE } from '../../utils/readAdvice';
import { auditRowAmounts, quantityMismatches } from '../../utils/bidderAuditEngine';
import { isPdfFile, pdfToImages } from '../../utils/pdfService';
import { QuantityMismatchNotice } from '../QuantityMismatchNotice';
import { EstimateMergeNotice } from '../EstimateMergeNotice';
import { estimateMergeConfirmText, planEstimateMerge, EstimateTableRow } from '../../utils/estimateMerge';

/**
 * ملفات PDF أو صور سلّمتها نافذة الاستيراد الموحّدة مع وجهتها (جدول المجهز أو الكلفة التخمينية):
 * تُحمَّل عند الفتح وتُضبط الوجهة، فلا يبحث المستخدم عن قائمة الوجهة بعد الرفع. id يميّز كل تسليم
 */
export interface OcrHandoff {
  id: number;
  files: File[];
  destination: 'bidder_only' | 'estimated_only';
}

interface ImageOcrModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyExtractedItems: (
    items: Partial<BOQItem>[],
    mode: 'estimated_only' | 'bidder_only' | 'new_bidder' | 'full_replace' | boolean,
    bidderName?: string,
    statedTotal?: number
  ) => void;
  handoff?: OcrHandoff | null;
  // فقرات الجدول الحالية: إدراج عطاء مجهز يُبقي كميتها ويُفحص بها، فتُقارن بها الكمية المقروءة قبل الإدراج،
  // وجدول الكلفة التخمينية يُطابَق معها برقم الفقرة
  tableRows?: EstimateTableRow[];
}

export const ImageOcrModal: React.FC<ImageOcrModalProps> = ({
  isOpen,
  onClose,
  onApplyExtractedItems,
  handoff,
  tableRows = []
}) => {
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  // أطول بُعد (بكسل) للصورة الأصلية لكل صفحة (مفتاحها الصورة المعروضة)، قبل أن يحدّها الرسم والضغط بـ 2000؛ null مجهول أو صفحة رقمية
  const [scanEdges, setScanEdges] = useState<Record<string, number | null>>({});
  // نوع كتابة الأرقام (فُحصت صفحة واحدة بالذكاء الاصطناعي قبل القراءة). الفحص مرة لكل مفتاح بين تصفيرين (writingTriedKey):
  // التدوير والحذف يغيّران رابط الصفحة الأولى فلا يصلحان مفتاحاً، وتبديل المفتاح بعد فشل يعيد المحاولة.
  // writingGen يُبطل ردّ فحص بدأ قبل التصفير فلا يُنسب إلى ملف جديد
  const [writing, setWriting] = useState<Writing | null>(null);
  const writingTriedKey = useRef<string | null>(null);
  const writingGen = useRef(0);
  // اختيار المستخدم اليدوي للقراءة الثانية في هذا الملف يغلب الضبط التلقائي؛ يُصفَّر مع تنبيه القراءة
  const [doubleReadTouched, setDoubleReadTouched] = useState(false);
  const resetReadAdvice = () => {
    setScanEdges({});
    setWriting(null);
    setDoubleReadTouched(false);
    writingTriedKey.current = null;
    writingGen.current += 1;
  };
  const [activeImageIndex, setActiveImageIndex] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(false);
  const [progressStatus, setProgressStatus] = useState<string>('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [extractedItems, setExtractedItems] = useState<ReadItem[]>([]);
  // صفحات قرأها المحرك الموضعي بثقة منخفضة: تنبيه فوق النتائج وتأكيد صريح قبل الإدراج
  const [lowConfidencePages, setLowConfidencePages] = useState<{ page: number; confidence: number }[]>([]);
  // جرت قراءة على الصفحات الحالية (لتمييز «لم تبدأ القراءة» عن «انتهت بلا أسطر»)
  const [readAttempted, setReadAttempted] = useState(false);
  // نتيجة قراءة Gemini الأخيرة: الإجمالي المكتوب في العطاء (للمقارنة بمجموع الفقرات) والنموذج المستخدم
  const [geminiCheck, setGeminiCheck] = useState<{ statedTotal: number | null; statedText?: string; modelUsed: string; doubleRead?: { onlyInSecond: number; secondReadError?: string } } | null>(null);
  // نفد رصيد Google: لافتة دائمة برابط الدفع (التنبيه المنبثق لا يحمل رابطاً)
  const [accountNotice, setAccountNotice] = useState<null | 'credit' | 'spendCap'>(null);
  // قراءة مزدوجة تعلّم الفقرات المختلفة وتضاعف كلفة القراءة؛ الاختيار يُحفظ في المتصفح
  const [doubleRead, setDoubleRead] = useState<boolean>(() => localStorage.getItem('gemini_double_read') !== '0');
  // الضبط التلقائي تبعاً لفحص الكتابة: لا يُكتب في localStorage، وتعذّر الفحص يُبقي التفضيل المحفوظ (لا يُطفأ الفحص بصمت)
  useEffect(() => {
    if (doubleReadTouched) return;
    setDoubleRead(writing === 'handwritten' || writing === 'mixed' ? true : writing === 'printed' ? false : localStorage.getItem('gemini_double_read') !== '0');
  }, [writing, doubleReadTouched]);
  // الصفحات التي تُقرأ الآن: تنتقل إليها المعاينة وتُعلَّم في شريط الصفحات، وما قبلها مقروء
  const [readingRange, setReadingRange] = useState<ReadingPages | null>(null);
  const lastReading = useRef('');
  const thumbRefs = useRef<(HTMLDivElement | null)[]>([]);
  // شريط الصفحات وسهما طرفيه: يظهران حين لا يتسع الشريط لكل الصفحات، ويخفت كلٌّ منهما عند طرفه
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [stripEdges, setStripEdges] = useState({ overflows: false, atStart: true, atEnd: true });

  // دفعة جديدة تنقل المعاينة إلى أول صفحاتها مرة واحدة (لا مع كل رسالة تقدم)، فيبقى للمستخدم أن يفتح
  // غيرها أثناء الانتظار. Gemini يقرأ صفحات الدفعة معاً، فالمتابعة بالدفعة لا بالصفحة
  const followReading = (reading?: ReadingPages) => {
    if (!reading) return;
    const key = `${reading.start}:${reading.count}`;
    if (key === lastReading.current) return;
    lastReading.current = key;
    setReadingRange(reading);
    setActiveImageIndex(reading.start);
  };

  // الصفحة المعروضة تبقى ظاهرة في الشريط أثناء القراءة (ملف من 19 صفحة لا يتسع له الشريط)
  useEffect(() => {
    if (readingRange) thumbRefs.current[activeImageIndex]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [activeImageIndex, readingRange]);

  // في الاتجاه من اليمين إلى اليسار يبدأ scrollLeft من 0 عند الصفحة الأولى ويصير سالباً نحو الأخيرة
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const update = () => {
      const max = strip.scrollWidth - strip.clientWidth;
      const pos = Math.abs(strip.scrollLeft);
      const next = { overflows: max > 1, atStart: pos <= 1, atEnd: pos >= max - 1 };
      // حدث التمرير يتكرر مع كل إطار: الحالة نفسها تُعاد كما هي فلا تُرسم النافذة وجدول فقراتها من جديد
      setStripEdges(prev => prev.overflows === next.overflows && prev.atStart === next.atStart && prev.atEnd === next.atEnd ? prev : next);
    };
    update();
    strip.addEventListener('scroll', update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(strip);
    return () => {
      strip.removeEventListener('scroll', update);
      resize.disconnect();
    };
  }, [imagePreviews.length, isOpen]);

  const scrollStrip = (towardEnd: boolean) => {
    const strip = stripRef.current;
    if (!strip) return;
    const sign = getComputedStyle(strip).direction === 'rtl' ? -1 : 1;
    strip.scrollBy({ left: (towardEnd ? sign : -sign) * strip.clientWidth * 0.8, behavior: 'smooth' });
  };

  // ملف كبير قد تكون أغلب صفحاته منخفضة الجودة: تُذكر أول خمس فقط
  const summarizePages = (withConfidence: boolean) => {
    const shown = lowConfidencePages.slice(0, 5)
      .map(p => withConfidence ? `${p.page} — ثقة ${p.confidence}%` : String(p.page)).join('، ');
    const rest = lowConfidencePages.length - 5;
    return rest > 0 ? `${shown} و(${rest}) صفحة أخرى` : shown;
  };
  const [bidderName, setBidderName] = useState<string>('');
  const [destinationMode, setDestinationMode] = useState<'bidder_only' | 'estimated_only' | 'new_bidder'>('bidder_only');
  const [engineMode, setEngineMode] = useState<'ai_vision' | 'local_ocr'>('ai_vision');
  const [apiKey, setApiKey] = useState<string>('');
  const [showKeyInput, setShowKeyInput] = useState<boolean>(false);
  const [keyTestStatus, setKeyTestStatus] = useState<{ isTesting: boolean; success?: boolean; message?: string }>({ isTesting: false });

  // تنبيه ما قبل القراءة: نوع كتابة الأرقام من صفحة واحدة مصغّرة، مرة لكل ملف، وبالمحرك السحابي ومفتاح محفوظ فقط.
  // استشاري: تعذّره (رصيد، شبكة) صامت ولا يمنع القراءة
  useEffect(() => {
    if (!isOpen || engineMode !== 'ai_vision' || imagePreviews.length === 0) return;
    const key = apiKey.trim() || localStorage.getItem('gemini_ocr_api_key') || '';
    if (!key || writingTriedKey.current === key) return;
    writingTriedKey.current = key;
    const gen = writingGen.current;
    const sample = imagePreviews[Math.floor(imagePreviews.length / 2)];
    detectWriting(sample, key).then(w => { if (writingGen.current === gen) setWriting(w); });
  }, [isOpen, engineMode, apiKey, imagePreviews]);

  useEffect(() => {
    const savedKey = localStorage.getItem('gemini_ocr_api_key') || '';
    setApiKey(savedKey);
  }, []);

  const handleTestKey = async () => {
    if (!apiKey.trim()) return;
    setKeyTestStatus({ isTesting: true });
    try {
      const res = await testGeminiApiKey(apiKey, true);
      if (res.success) setAccountNotice(null);
      else if (res.message === GEMINI_CREDIT_MESSAGE) setAccountNotice('credit');
      else if (res.message === GEMINI_SPEND_CAP_MESSAGE) setAccountNotice('spendCap');
      setKeyTestStatus({ isTesting: false, success: res.success, message: res.message });
    } catch (e: any) {
      setKeyTestStatus({ isTesting: false, success: false, message: e.message });
    }
  };

  const handleSaveApiKey = (key: string) => {
    setApiKey(key);
    localStorage.setItem('gemini_ocr_api_key', key.trim());
  };

  const readFileAsDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  };

  // أبعاد الصورة الأصلية قبل الضغط (الضغط والرسم يحدّانها بـ 2000 فيخفيان ضعف المسح)
  const imageLongEdge = (dataUrl: string): Promise<number | null> => new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(Math.max(img.naturalWidth, img.naturalHeight) || null);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });

  const handleImageUpload = async (file: File) => {
    const dataUrl = await readFileAsDataUrl(file);
    const edge = await imageLongEdge(dataUrl);
    // تصغير الصورة تلقائياً لتقليل حجم الطلب وتسريع الاستخراج وتفادي فشل الشبكة
    const compressed = await compressImageDataUrl(dataUrl);
    setScanEdges(prev => ({ ...prev, [compressed]: edge }));
    setImagePreviews(prev => [...prev, compressed]);
  };

  const handleMultipleFiles = async (files: FileList | File[]) => {
    const accepted = Array.from(files).filter(f => f.type.startsWith('image/') || isPdfFile(f));
    if (accepted.length === 0) return;
    // ملف بحجم 0 بايت (حفظ أو نقل لم يكتمل) لا يُقرأ؛ نوقف قبل pdf.js لأن رسالته إنجليزية وتوحي بأن الملف محمي
    const empty = accepted.filter(f => f.size === 0);
    if (empty.length > 0) {
      alert(empty.length === 1
        ? `الملف (${empty[0].name}) فارغ: حجمه 0 بايت، أي أن حفظه أو نقله لم يكتمل وليس فيه ما يُقرأ. أعد تصديره من تطبيق المسح الضوئي أو انسخه من مصدره من جديد، ثم ارفعه.`
        : `هذه الملفات فارغة (حجمها 0 بايت)، أي أن حفظها أو نقلها لم يكتمل: ${empty.map(f => `(${f.name})`).join('، ')}. أعد تصديرها أو نسخها من مصدرها، ثم ارفعها من جديد.`);
      return;
    }
    // نقرأ ونضغط كل الصفحات أولاً، ثم نضيفها دفعة واحدة بترتيب الرفع الأصلي
    // (القراءة الفردية كانت تُدرج الصفحات بترتيب اكتمال القراءة لا ترتيب الاختيار، فيختل ترتيب الصفحات عند الدمج)
    // ملف PDF (رقمي أو ممسوح ضوئياً) يُحوَّل صفحةً صفحة إلى صور في مكانه من الترتيب
    const pages: string[] = [];
    const edges: Record<string, number | null> = {};
    let currentFile: File | null = null;
    setIsLoading(true);
    try {
      for (const file of accepted) {
        currentFile = file;
        if (isPdfFile(file)) {
          setProgressStatus(`جاري تحويل صفحات ملف PDF (${file.name})...`);
          setProgressPercent(0);
          const nativeEdges: (number | null)[] = [];
          const rendered = await pdfToImages(file, (n, total) => {
            setProgressStatus(`جاري تحويل صفحات ملف PDF: الصفحة (${n}) من (${total})...`);
            setProgressPercent(Math.round((n / total) * 100));
          }, (i, edge) => { nativeEdges[i] = edge; });
          const compressed = await Promise.all(rendered.map(d => compressImageDataUrl(d)));
          compressed.forEach((c, i) => { edges[c] = nativeEdges[i] ?? null; });
          pages.push(...compressed);
        } else {
          const raw = await readFileAsDataUrl(file);
          const edge = await imageLongEdge(raw);
          const compressed = await compressImageDataUrl(raw);
          edges[compressed] = edge;
          pages.push(compressed);
        }
      }
    } catch (err) {
      // الرسالة تخص نوع الملف الذي فشل فعلاً (كانت تقول «ملف PDF» حتى لو فشلت صورة)
      const failedPdf = currentFile ? isPdfFile(currentFile) : false;
      alert((failedPdf ? `تعذّرت قراءة ملف PDF (${currentFile?.name}): ` : `تعذّرت قراءة الملف${currentFile ? ` (${currentFile.name})` : ''}: `)
        + (err instanceof Error ? err.message : String(err))
        + (failedPdf ? ' — تأكد أن الملف سليم وغير محمي بكلمة مرور.' : ''));
    } finally {
      setIsLoading(false);
      setProgressStatus('');
      setProgressPercent(0);
    }
    if (pages.length > 0) {
      setScanEdges(prev => ({ ...prev, ...edges }));
      setImagePreviews(prev => [...prev, ...pages]);
      setReadAttempted(false);
      setLowConfidencePages([]);
    }
  };

  // تسليم من نافذة الاستيراد الموحّدة: بداية نظيفة بالوجهة المختارة ثم تحميل الملفات، مرة واحدة لكل تسليم
  const lastHandoffId = useRef<number | null>(null);
  useEffect(() => {
    if (!isOpen || !handoff || handoff.id === lastHandoffId.current) return;
    lastHandoffId.current = handoff.id;
    setImagePreviews([]);
    resetReadAdvice();
    setExtractedItems([]);
    setGeminiCheck(null);
    setLowConfidencePages([]);
    setReadAttempted(false);
    setActiveImageIndex(0);
    setDestinationMode(handoff.destination);
    handleMultipleFiles(handoff.files);
    // handleMultipleFiles تُعرَّف من جديد مع كل رسم؛ التسليم وحده هو ما يُطلق التحميل
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, handoff]);

  const handleRemoveImage = (index: number) => {
    if (imagePreviews.length === 1) resetReadAdvice();
    else setScanEdges(prev => { const next = { ...prev }; delete next[imagePreviews[index]]; return next; });
    setImagePreviews(prev => prev.filter((_, i) => i !== index));
    if (activeImageIndex >= index && activeImageIndex > 0) {
      setActiveImageIndex(activeImageIndex - 1);
    }
  };

  // متوسط ثقة المحرك الموضعي دون هذا الحد = قراءة غير موثوقة. قيس على عينات: جدول بخطوط شبكية 47%،
  // ومقلوب 90° 41%، وصفحة ممسوحة 51% (كلها مشوّهة)، وجدول بلا خطوط 82% (صحيح)
  const LOW_CONFIDENCE = 65;

  // نتيجة قراءة صفحة واحدة بالمحرك الموضعي: نجاح بنسبة الثقة، أو خطأ يوقف المعالجة
  type PageResult = { ok: true; confidence: number } | { ok: false; error: string };

  const processImage = async (dataUrl: string): Promise<PageResult> => {
    setProgressPercent(10);
    setProgressStatus('جاري تهيئة معالجة الصورة...');
    try {
      const result = await extractBOQFromImage(dataUrl, (p, status) => {
        setProgressPercent(p);
        setProgressStatus(status);
      });
      setExtractedItems(prev => [...prev, ...result.items]);
      return { ok: true, confidence: result.confidence };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'تأكد من صحة المفتاح أو الاتصال' };
    }
  };

  // أشهر أخطاء Gemini تُعرض بالعربية بدل نص الخادم الخام (JSON بالإنجليزية)
  const explainGeminiError = (message: string) => {
    const kind = geminiFailureKind(message);
    if (kind === 'key') {
      setShowKeyInput(true);
      setKeyTestStatus({ isTesting: false, success: false, message: 'مفتاح Gemini المحفوظ غير صالح. تحقق منه أو أدخل مفتاحاً جديداً ثم أعد القراءة.' });
      return 'مفتاح Gemini غير صالح.';
    }
    if (kind === 'credit') {
      setAccountNotice('credit');
      return GEMINI_CREDIT_MESSAGE;
    }
    if (kind === 'spendCap') {
      setAccountNotice('spendCap');
      return GEMINI_SPEND_CAP_MESSAGE;
    }
    return kind === 'quota' ? GEMINI_QUOTA_MESSAGE : message;
  };

  // Gemini: كل الصفحات في استدعاء واحد يقسمها طلبات (GEMINI_PAGES_PER_REQUEST صفحة لكل طلب)، تُرسل أربعة معاً
  const processWithGemini = async (activeKey: string) => {
    try {
      const result = await extractBOQWithGeminiVision(imagePreviews, activeKey, (p, status, reading) => {
        setProgressPercent(p);
        setProgressStatus(status);
        followReading(reading);
      }, undefined, doubleRead);
      setExtractedItems(result.items);
      setAccountNotice(null);
      setGeminiCheck({ statedTotal: result.grandTotal, statedText: result.grandTotalText, modelUsed: result.modelUsed, doubleRead: result.doubleRead });
      if (result.doubleRead?.secondReadError) {
        alert(`القراءة الثانية (للتحقق) لم تكتمل: ${explainGeminiError(result.doubleRead.secondReadError)}\nالجدول من القراءة الأولى وحدها، بلا تعليم للفقرات المختلفة.`);
      }
      if (result.stoppedAtPage) {
        alert(`القراءة ناقصة: توقفت عند الصفحة (${result.stoppedAtPage}) من (${imagePreviews.length}): ${explainGeminiError(result.error || '')}\nما استُخرج من الصفحات السابقة باقٍ في الجدول، وما بعدها لم يُقرأ، فلا تعتمد الجدول قبل إكماله.`);
      }
    } catch (err: any) {
      alert(`تعذّرت قراءة الصفحات: ${explainGeminiError(err?.message || 'تأكد من صحة المفتاح أو الاتصال')}\nتوقفت المعالجة.`);
    }
  };

  const processAllImages = async () => {
    if (imagePreviews.length === 0) return;

    // المفتاح يُفحص مرة واحدة قبل البدء، لا عند كل صفحة: كان غيابه يُظهر رسالة منبثقة لكل صفحة
    // على التوالي (7 صفحات = 7 رسائل)، فيبدو زر «OK» كأنه لا يستجيب
    const activeKey = engineMode === 'ai_vision'
      ? (apiKey.trim() || localStorage.getItem('gemini_ocr_api_key') || '')
      : '';
    if (engineMode === 'ai_vision' && !activeKey) {
      setShowKeyInput(true);
      setKeyTestStatus({
        isTesting: false,
        success: false,
        message: 'لم يُحفظ مفتاح Gemini في هذه النسخة من النظام بعد. أدخله في الخانة أعلاه ثم اضغط «بدء القراءة»، أو اختر محرك «OCR موضعي».'
      });
      return;
    }

    setExtractedItems([]); // تنظيف النتائج السابقة
    setLowConfidencePages([]);
    setGeminiCheck(null);
    setReadAttempted(true);
    lastReading.current = '';
    setIsLoading(true);
    try {
      if (engineMode === 'ai_vision') {
        await processWithGemini(activeKey);
        return;
      }
      for (let i = 0; i < imagePreviews.length; i++) {
        followReading({ start: i, count: 1 });
        setProgressStatus(`جاري معالجة الصفحة (${i + 1}) من (${imagePreviews.length})...`);
        const result = await processImage(imagePreviews[i]);
        if (!result.ok) {
          // خطأ واحد يوقف المعالجة برسالة واحدة (لا رسالة لكل صفحة متبقية)
          alert(
            `تعذّرت قراءة الصفحة (${i + 1}) من (${imagePreviews.length}): ${result.error}` +
            (i > 0 ? '\nتوقفت المعالجة، وما استُخرج من الصفحات السابقة باقٍ في الجدول.' : '\nتوقفت المعالجة.')
          );
          break;
        }
        if (result.confidence < LOW_CONFIDENCE) {
          const confidence = result.confidence;
          setLowConfidencePages(prev => [...prev, { page: i + 1, confidence }]);
        }
      }
    } finally {
      setIsLoading(false);
      setReadingRange(null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleMultipleFiles(e.dataTransfer.files);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const blob = items[i].getAsFile();
        if (blob) handleImageUpload(blob);
      }
    }
  };

  // تصحيح رقم قُرئ خطأً: الرقم المصحح هو ما كتبه المجهز، فيُحدَّث المبلغ المدون معه وتُعاد علامتا التدقيق
  // (كانتا تبقيان على القراءة الأولى، فيعرض الجدول بعد الإدراج «المدون في العطاء» بالرقم المقروء خطأً،
  // أو خطأ ضرب لم يرتكبه المجهز)
  const handleUpdateExtractedItem = (index: number, field: keyof BOQItem, val: any) => {
    const updated = [...extractedItems];
    const item: ReadItem = { ...updated[index], [field]: val };
    // الفقرة المعلَّمة راجعتها اللجنة بتعديلها: يزول التعليم
    if (field === 'quantity' || field === 'enteredUnitPrice' || field === 'bidderTotal' || field === 'writtenText') item.readDiff = undefined;
    if (field === 'bidderTotal') item.enteredBidderTotal = val;
    // مبلغ أُدخل لفقرة عُدّت غير مسعّرة: لم تكن «-» في الأصل
    if ((field === 'bidderTotal' || field === 'enteredUnitPrice') && val > 0) item.unpriced = undefined;
    if (field === 'quantity' || field === 'enteredUnitPrice' || field === 'bidderTotal' || field === 'writtenText') {
      Object.assign(item, auditRowAmounts(item.quantity || 1, item.enteredUnitPrice || 0, item.bidderTotal || 0, item.writtenText));
    }
    updated[index] = item;
    setExtractedItems(updated);
  };

  const handleDeleteItem = (index: number) => {
    setExtractedItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleAddItem = () => {
    const nextNo = extractedItems.length + 1;
    setExtractedItems(prev => [
      ...prev,
      {
        itemNo: nextNo,
        description: `فقرة جديدة ${nextNo}`,
        quantity: 1,
        enteredUnitPrice: 0,
        bidderTotal: 0,
        estimatedTotal: 0
      }
    ]);
  };

  // تدوير الصورة النشطة 90 درجة لتصحيح اتجاه المسح الضوئي / الكاميرا
  // تدوير صورة 90° مع عقارب الساعة
  const rotateDataUrl = (src: string): Promise<string> => new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.height;
      canvas.height = img.width;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(src); return; }
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((90 * Math.PI) / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      resolve(canvas.toDataURL('image/jpeg', 0.95));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });

  const handleRotateImage = async () => {
    const currentImg = imagePreviews[activeImageIndex];
    if (!currentImg) return;
    const index = activeImageIndex;
    const rotated = await rotateDataUrl(currentImg);
    setScanEdges(prev => { const { [currentImg]: edge, ...rest } = prev; return { ...rest, [rotated]: edge ?? null }; });
    setImagePreviews(prev => prev.map((p, i) => i === index ? rotated : p));
  };

  // ملف ممسوح بالعرض تكون كل صفحاته مقلوبة عادةً: تدويرها كلها بضغطة بدل صفحة صفحة
  // صفحة بعد صفحة لا كلها معاً: ملف كبير كان سيفتح عشرات اللوحات في الذاكرة في آن واحد
  const handleRotateAll = async () => {
    if (imagePreviews.length === 0) return;
    setIsLoading(true);
    try {
      const rotated: string[] = [];
      const carried: Record<string, number | null> = {};
      for (let i = 0; i < imagePreviews.length; i++) {
        setProgressStatus(`جاري تدوير الصفحات: (${i + 1}) من (${imagePreviews.length})...`);
        setProgressPercent(Math.round(((i + 1) / imagePreviews.length) * 100));
        rotated.push(await rotateDataUrl(imagePreviews[i]));
        carried[rotated[i]] = scanEdges[imagePreviews[i]] ?? null;
      }
      setScanEdges(carried);
      setImagePreviews(rotated);
      setReadAttempted(false);
      setLowConfidencePages([]);
    } finally {
      setIsLoading(false);
      setProgressStatus('');
      setProgressPercent(0);
    }
  };

  // فحص الاكتمال: الإجمالي المكتوب في العطاء مقابل مجموع المبالغ كما كتبها المجهز، ومقابل مجموع
  // «العدد × المفرد». فرق تفسره أخطاء الضرب خطأ من المجهز يُدرج كما هو، ويؤشره النظام لتقرر اللجنة
  // تصحيحه. أما فرق لا تفسره فقد يكون فقرة سقطت عند القراءة، وهذه لا يكتشفها النظام بعد الإدراج،
  // فيُطلب تأكيد بمطابقة الأصل
  const rowMath = extractedItems.map(i => auditRowAmounts(i.quantity || 1, i.enteredUnitPrice || 0, i.bidderTotal || 0).hasMathError);
  const mathErrorCount = rowMath.filter(Boolean).length;
  const extractedSum = extractedItems.reduce((s, i) => s + (i.bidderTotal || 0), 0);
  const productsSum = extractedItems.reduce(
    (s, i, idx) => s + (rowMath[idx] ? (i.enteredUnitPrice || 0) * (i.quantity || 1) : (i.bidderTotal || 0)), 0);
  const statedTotal = geminiCheck?.statedTotal ?? null;
  const totalMismatch = statedTotal !== null && Math.abs(extractedSum - statedTotal) >= 1;
  const explainedByMath = totalMismatch && mathErrorCount > 0 && Math.abs(productsSum - statedTotal!) < 1;
  const unexplainedMismatch = totalMismatch && !explainedByMath;
  const unpricedCount = extractedItems.filter(i => i.unpriced).length;
  const missingAmountCount = extractedItems.filter(i => !i.unpriced && !((i.bidderTotal || 0) > 0)).length;
  const fmt = (n: number) => n.toLocaleString('en-US');
  // اتجاه الفرق بالكلمات بدل إشارة سالبة تربك القراءة في السياق العربي
  const diffWords = statedTotal === null ? ''
    : `${extractedSum < statedTotal ? 'أقل' : 'أكثر'} منه بـ ${fmt(Math.abs(extractedSum - statedTotal))}`;
  // الفحص نفسه يجري على جدول الكلفة التخمينية: كان نصه يذكر «العطاء» و«المجهز» دائماً، فيظن المستخدم
  // أن إجمالي التخميني المقروء هو مبلغ عطاء المجهز. وعلامات أخطاء الضرب لا تُنقل إلى الكلفة التخمينية
  const toEstimateDoc = destinationMode === 'estimated_only';
  const docName = toEstimateDoc ? 'جدول الكلفة التخمينية' : 'العطاء';
  const sumErrorCause = toEstimateDoc ? 'أو جُمع الإجمالي في الجدول نفسه خطأً' : 'أو أخطأ المجهز في جمع الإجمالي';
  // عطاء مجهز (الحالي أو جديد): تبقى كمية الجدول ويُفحص بها الضرب بعد الإدراج، فتُعرض الفقرات المخالفة.
  // جدول الكلفة التخمينية يضع كميته فلا يُقارن
  const qtyMismatchList = toEstimateDoc ? [] : quantityMismatches(extractedItems, tableRows);
  // جدول الكلفة التخمينية يُطابَق مع الجدول برقم الفقرة (planEstimateMerge)، كما في الإدراج
  const estimatePlan = toEstimateDoc && extractedItems.length > 0 ? planEstimateMerge(extractedItems, tableRows) : null;

  const unreviewedDiffs = extractedItems.filter(i => i.readDiff).length;

  const handleApply = () => {
    if (extractedItems.length === 0) return;
    if (lowConfidencePages.length > 0 && !window.confirm(
      `جودة القراءة منخفضة في الصفحة (${summarizePages(false)})، وقد تكون الفقرات المستخرجة مشوّهة.\n\n` +
      'هل تريد إدراجها في جدول المناقصة رغم ذلك؟'
    )) return;
    if (unexplainedMismatch && !window.confirm(
      `مجموع الفقرات المستخرجة (${fmt(extractedSum)}) لا يساوي الإجمالي المكتوب في ${docName} (${fmt(statedTotal!)}): ${diffWords}، ` +
      `ولا تفسر أخطاء الضرب في الفقرات هذا الفرق.\n` +
      `قد تكون فقرة سقطت أو قُرئت خطأً، ${sumErrorCause}. ` +
      (toEstimateDoc
        ? 'تُدرج الكلفة التخمينية بمبالغ الفقرات لا بالإجمالي المكتوب، ولا يُحفظ هذا الإجمالي، والنظام '
        : 'بعد الإدراج يؤشر النظام أخطاء الضرب والتفقيط، لكنه ') +
      'لا يكتشف فقرة سقطت عند القراءة.\n\nهل طابقت عدد الفقرات ومبالغها مع الأصل وتريد إدراجها؟'
    )) return;
    const mergeText = estimatePlan && estimateMergeConfirmText(estimatePlan);
    if (mergeText && !window.confirm(mergeText)) return;
    if (unreviewedDiffs > 0 && !window.confirm(
      `القراءتان اختلفتا في (${unreviewedDiffs}) فقرة لم تُراجَع (معلَّمة في الجدول)، وإحدى القراءتين خطأ فيها.\n\nهل طابقتها مع الأصل وتريد إدراجها؟`
    )) return;
    // المبالغ المقروءة توضع في bidderTotal؛ عند «تعبئة الكلفة التخمينية» تُنقل إلى estimatedTotal
    // (كانت تصل صفراً فتُمسح الكلفة التخمينية في الجدول). مبلغ غير مقروء لا يمس التخميني القائم
    const toEstimate = destinationMode === 'estimated_only';
    // تعليم القراءة المزدوجة للمعاينة وحدها: لا يُدرج
    // أما عطاء المجهز فيحمل أثر قراءته (المحرك، واختلاف القراءتين) لبطاقة موثوقية القراءة لا لأي حساب
    const readItems = extractedItems.map(({ readDiff, ...rest }) => toEstimate ? rest : {
      ...rest,
      readBy: engineMode === 'ai_vision' ? 'ai' as const : 'ocr' as const,
      readCheck: readDiff ? { fields: readDiff.fields, second: readDiff.second } : undefined
    });
    const items = toEstimate
      ? readItems.map(i => ({ ...i, estimatedTotal: (i.bidderTotal || 0) > 0 ? i.bidderTotal : undefined }))
      : readItems;
    // الإجمالي المكتوب يُحفظ مع عطاء المجهز ليظهر المبلغ قبل التصحيح الحسابي وبعده
    onApplyExtractedItems(items, destinationMode, bidderName.trim() || undefined,
      toEstimate ? undefined : statedTotal ?? undefined);
    onClose();
  };

  // الخروج المبكر هنا لا في أول المكوّن: كل الخطافات (ومنها useEffect التسليم أعلاه) قبله
  // التركيز يدخل النافذة ويدور Tab داخلها ويعود إلى ما فتحها؛ لا Escape: فيها قراءة قد تكلّف مالاً ومعاينة لم تُدرج
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, { active: isOpen });
  if (!isOpen) return null;

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200"
      role="dialog" aria-modal="true" aria-labelledby="image-ocr-title">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        
        {/* Modal Header */}
        <div className="p-4 sm:p-5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-gradient-to-tr from-indigo-600 to-purple-600 rounded-2xl shadow-md">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2 id="image-ocr-title" className="text-base sm:text-lg font-black flex items-center gap-2">
                <span>استخراج جداول العطاءات من الصور والمستندات (OCR / AI)</span>
              </h2>
              <p className="text-xs text-slate-400">
                يدعم الصور الورقية والممسوحة ضوئياً والمكتوبة بخط اليد مع التدقيق الحسابي الفوري
              </p>
            </div>
          </div>

          <button 
            onClick={onClose} 
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Engine Selector & API Key Bar */}
        <div className="bg-slate-100 p-3 sm:px-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-700">محرك المعالجة:</span>
            
            <button
              onClick={() => setEngineMode('ai_vision')}
              className={`px-3 py-1.5 rounded-xl font-black transition flex items-center gap-1.5 cursor-pointer ${
                engineMode === 'ai_vision'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>الذكاء الاصطناعي الرؤيوي (AI Vision) • يدعم خط اليد ⭐</span>
            </button>

            <button
              onClick={() => setEngineMode('local_ocr')}
              className={`px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer ${
                engineMode === 'local_ocr'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>OCR موضعي (بدون إنترنت • للمطبوع فقط)</span>
            </button>
          </div>

          {engineMode === 'ai_vision' && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowKeyInput(!showKeyInput)}
                aria-expanded={showKeyInput}
                className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 flex items-center gap-1 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg cursor-pointer"
              >
                <Key className="w-3 h-3" />
                <span>{apiKey ? 'تعديل مفتاح Gemini API' : 'إدخال مفتاح Gemini API'}</span>
              </button>
            </div>
          )}

        </div>

        {accountNotice && (
          <div role="alert" className="bg-rose-50 border-b border-rose-300 px-4 sm:px-6 py-2.5 text-xs text-rose-950 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-black">{accountNotice === 'credit'
              ? '⚠️ نفد رصيد حسابك في Google، فلا تتم القراءة بالذكاء الاصطناعي حتى تُضيف رصيداً.'
              : '⚠️ بلغ مشروعك في Google سقف الإنفاق الشهري، فلا تتم القراءة بالذكاء الاصطناعي حتى ترفع السقف أو يتجدد الشهر.'}</span>
            <a
              href={accountNotice === 'credit' ? 'https://aistudio.google.com/billing' : 'https://ai.studio/spend'}
              target="_blank"
              rel="noopener noreferrer"
              className="font-black text-indigo-700 underline hover:text-indigo-900"
            >
              {accountNotice === 'credit' ? 'إضافة رصيد (aistudio.google.com/billing)' : 'رفع السقف (ai.studio/spend)'}
            </a>
            <button onClick={() => setAccountNotice(null)} className="ms-auto text-rose-700 hover:text-rose-900 font-bold cursor-pointer">إخفاء</button>
          </div>
        )}

        {/* API Key Drawer (if expanded) */}
        {showKeyInput && (
          <div className="bg-indigo-50 p-4 border-b border-indigo-200 flex flex-col gap-3 text-xs animate-in slide-in-from-top-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-[280px]">
                <label htmlFor="gemini-api-key" className="block font-black text-indigo-950 mb-1">
                  مفتاح Google Gemini API (من aistudio.google.com؛ القراءة تستهلك من رصيد حسابك أو حصته):
                </label>
                <div className="flex flex-wrap sm:flex-nowrap gap-2">
                  <input
                    id="gemini-api-key"
                    type="password"
                    placeholder="ألصق المفتاح هنا..."
                    value={apiKey}
                    onChange={(e) => handleSaveApiKey(e.target.value)}
                    className="flex-1 bg-white border border-indigo-300 rounded-xl px-3 py-1.5 font-mono text-xs focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    onClick={handleTestKey}
                    disabled={keyTestStatus.isTesting || !apiKey.trim()}
                    className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <span>{keyTestStatus.isTesting ? 'جاري الفحص...' : '🔍 فحص واختبار المفتاح'}</span>
                  </button>
                  <button
                    onClick={() => setShowKeyInput(false)}
                    className="bg-indigo-600 text-white px-3 py-1.5 rounded-xl font-bold hover:bg-indigo-700 cursor-pointer"
                  >
                    حفظ وإغلاق
                  </button>
                </div>
              </div>
              <div className="text-[11px] text-slate-600 max-w-sm">
                يُحفظ المفتاح محلياً في متصفحك فقط، ويتيح قراءة أصعب الجداول المكتوبة بخط اليد والصور الملتقطة بكاميرا الهاتف في ثانية واحدة.
              </div>
            </div>

            {/* Test result feedback banner */}
            {keyTestStatus.message && (
              <div role={keyTestStatus.success ? 'status' : 'alert'} className={`p-2 rounded-xl text-[11px] font-bold border flex items-center gap-2 ${
                keyTestStatus.success 
                  ? 'bg-emerald-50 text-emerald-950 border-emerald-300' 
                  : 'bg-rose-50 text-rose-950 border-rose-300'
              }`}>
                <span>{keyTestStatus.success ? '✅' : '❌'}</span>
                <span>{keyTestStatus.message}</span>
              </div>
            )}
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 flex flex-col gap-5" onPaste={handlePaste}>
          
          {/* Upload Dropzone (if no image or want to re-upload) */}
          {imagePreviews.length === 0 ? (
            <div
              onDrop={handleDrop}
              onDragOver={(e) => e.preventDefault()}
              className="border-2 border-dashed border-slate-300 hover:border-indigo-500 bg-white rounded-3xl p-8 sm:p-12 text-center transition flex flex-col items-center justify-center gap-4 cursor-pointer group"
              onClick={() => { if (!isLoading) document.getElementById('ocr-file-input')?.click(); }}
            >
              <input
                id="ocr-file-input"
                type="file"
                accept="image/*,application/pdf,.pdf"
                multiple
                className="hidden"
                onChange={(e) => e.target.files && handleMultipleFiles(e.target.files)}
              />
              
              {isLoading ? (
                // تحويل ملف PDF قد يستغرق ثوانٍ: بلا مؤشر يبدو الرفع كأنه فشل
                <div role="status" className="flex flex-col items-center gap-3">
                  <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
                  <p className="text-sm font-black text-slate-800">{progressStatus || 'جاري تحضير الملفات...'}</p>
                  <div className="w-64 bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div className="bg-indigo-600 h-2 transition-all duration-300 rounded-full" style={{ width: `${progressPercent}%` }} />
                  </div>
                </div>
              ) : (<>
              <div className="p-4 bg-indigo-50 text-indigo-600 rounded-2xl group-hover:scale-110 transition shadow-xs">
                <Upload className="w-8 h-8" />
              </div>

              <div>
                <p className="text-sm sm:text-base font-black text-slate-800">
                  اسحب وأفلت صور جدول العطاء أو ملف PDF هنا، أو انقر للاختيار
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  يدعم صور الكاميرا، وملفات PDF الرقمية والممسوحة ضوئياً (تُحوَّل كل صفحة إلى صورة)، أو النسخ واللصق بـ <kbd className="bg-slate-100 px-1.5 py-0.5 border rounded font-bold">Ctrl+V</kbd>
                </p>
              </div>

              <div className="inline-flex items-center gap-2 text-xs font-bold text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-xl border border-indigo-200">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                <span>يدعم قراءة خط اليد وتفكيك أسعار المفرد والتفقيط آلياً</span>
              </div>
              </>)}
            </div>
          ) : (
            /* Split View: Image Preview on Right, Extracted Table on Left */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              
              {/* Left Column: Image Preview Card */}
              <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2 flex-wrap gap-2">
                  <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-indigo-600" />
                    الصور المرفوعة ({imagePreviews.length} صفحة):
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => document.getElementById('ocr-add-more')?.click()}
                      disabled={isLoading}
                      className="text-xs text-emerald-700 hover:text-emerald-900 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-3 h-3" />
                      <span>إضافة صفحة</span>
                    </button>
                    <input id="ocr-add-more" type="file" accept="image/*,application/pdf,.pdf" multiple className="hidden" onChange={(e) => e.target.files && handleMultipleFiles(e.target.files)} />
                    <button
                      onClick={handleRotateImage}
                      disabled={isLoading}
                      className="text-xs text-indigo-700 hover:text-indigo-900 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
                      title="تدوير الصورة النشطة 90 درجة"
                    >
                      <span>🔄 تدوير 90°</span>
                    </button>
                    {imagePreviews.length > 1 && (
                      <button
                        onClick={handleRotateAll}
                        disabled={isLoading}
                        className="text-xs text-indigo-700 hover:text-indigo-900 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
                        title="تدوير كل الصفحات 90 درجة مع عقارب الساعة"
                      >
                        <span>🔄 تدوير الكل</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setImagePreviews([]);
                        resetReadAdvice();
                        setReadAttempted(false);
                        setLowConfidencePages([]);
                        setExtractedItems([]);
                        setGeminiCheck(null);
                        setActiveImageIndex(0);
                      }}
                      disabled={isLoading}
                      className="text-xs text-rose-600 hover:text-rose-800 font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      مسح الكل ↺
                    </button>
                  </div>
                </div>

                {/* Thumbnail Strip for multiple pages */}
                {imagePreviews.length > 1 && (
                  <div className="flex items-start gap-1">
                  {stripEdges.overflows && (
                    <button
                      type="button"
                      onClick={() => scrollStrip(false)}
                      disabled={stripEdges.atStart}
                      aria-label="الصفحات السابقة"
                      title="الصفحات السابقة"
                      className="shrink-0 h-16 w-7 flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 cursor-pointer transition disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-slate-50 disabled:hover:text-slate-700 disabled:hover:border-slate-200"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                  <div ref={stripRef} className="flex-1 min-w-0 flex gap-2 overflow-x-auto pb-1">
                    {imagePreviews.map((img, idx) => {
                      // أثناء القراءة: ما قبل الدفعة الحالية مقروء، وصفحاتها قيد القراءة، وما بعدها ينتظر
                      const pageState = !readingRange ? null
                        : idx < readingRange.start ? 'done'
                        : idx < readingRange.start + readingRange.count ? 'reading' : null;
                      return (
                      <div
                        key={idx}
                        ref={el => { thumbRefs.current[idx] = el; }}
                        onClick={() => setActiveImageIndex(idx)}
                        title={pageState === 'reading' ? 'تُقرأ الآن' : pageState === 'done' ? 'قُرئت' : undefined}
                        className={`relative shrink-0 w-16 h-16 rounded-xl border-2 overflow-hidden cursor-pointer transition ${
                          idx === activeImageIndex ? 'border-indigo-600 ring-2 ring-indigo-300'
                            : pageState === 'reading' ? 'border-amber-400 ring-2 ring-amber-200'
                            : 'border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <img src={img} alt={`صفحة ${idx + 1}`} className="w-full h-full object-cover" />
                        <span className={`absolute bottom-0 left-0 right-0 text-white text-[9px] text-center font-bold ${
                          pageState === 'reading' ? 'bg-amber-500 animate-pulse'
                            : pageState === 'done' ? 'bg-emerald-600/90'
                            : 'bg-slate-900/70'
                        }`}>
                          {idx + 1}{pageState === 'reading' ? ' ⏳' : pageState === 'done' ? ' ✓' : ''}
                        </span>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleRemoveImage(idx); }}
                          disabled={isLoading}
                          aria-label={`حذف الصفحة ${idx + 1}`}
                          className="absolute top-0 right-0 bg-rose-600 text-white rounded-bl-lg p-0.5 text-[8px] font-bold cursor-pointer hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed"
                        >✕</button>
                      </div>
                      );
                    })}
                  </div>
                  {stripEdges.overflows && (
                    <button
                      type="button"
                      onClick={() => scrollStrip(true)}
                      disabled={stripEdges.atEnd}
                      aria-label="الصفحات التالية"
                      title="الصفحات التالية"
                      className="shrink-0 h-16 w-7 flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 cursor-pointer transition disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-slate-50 disabled:hover:text-slate-700 disabled:hover:border-slate-200"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  )}
                  </div>
                )}

                {readingRange && (
                  <div role="status" className="text-[11px] font-bold text-amber-950 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1">
                    ⏳ {readingRange.count > 1
                      ? `يقرأ النموذج الآن الصفحات (${readingRange.start + 1}–${readingRange.start + readingRange.count}) من (${imagePreviews.length}) معاً`
                      : `تُقرأ الآن الصفحة (${readingRange.start + 1}) من (${imagePreviews.length})`}
                    {' · '}المعروضة: الصفحة ({activeImageIndex + 1})
                  </div>
                )}

                <div className="max-h-[350px] overflow-auto rounded-2xl border border-slate-200 bg-slate-900 flex items-center justify-center p-2">
                  <img 
                    src={imagePreviews[activeImageIndex]} 
                    alt="Document Preview" 
                    className="max-w-full max-h-[330px] object-contain rounded-lg shadow-sm"
                  />
                </div>

                {(() => {
                  const low = lowResolutionPages(imagePreviews.map(p => scanEdges[p]));
                  const handwritten = engineMode === 'ai_vision' && (writing === 'handwritten' || writing === 'mixed');
                  if (low.length === 0 && !handwritten) return null;
                  const shown = low.slice(0, 5).map(i => i + 1).join('، ');
                  return (
                    <div role="status" className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs leading-relaxed space-y-1.5">
                      {low.length > 0 && (
                        <div>
                          <strong>⚠️ دقة المسح الأصلية منخفضة</strong> في الصفحات ({shown}{low.length > 5 ? ` و${low.length - 5} أخرى` : ''}): أطول بُعد في الصورة الأصلية أقل من {LOW_RESOLUTION_EDGE} بكسل، فقد تُقرأ الأرقام الصغيرة خطأً. أعد المسح بدقة 200 نقطة في البوصة فأعلى إن أمكن.
                        </div>
                      )}
                      {handwritten && (
                        <div>
                          <strong>✍️ {writing === 'mixed' ? 'أرقام هذا العطاء مكتوبة بخط اليد في بعضها' : 'أرقام هذا العطاء مكتوبة بخط اليد'}</strong> (فحص الذكاء الاصطناعي صفحة واحدة): القراءة الآلية للخط اليدوي أقل دقة، وتبقى أخطاؤها محتملة حتى مع القراءة الثانية، فتوقّع مطابقة فقرات بالورقة. اطلب من المجهز نسخة مطبوعة أو ملف Excel إن أمكن.
                          {!doubleRead && <> وفعّل «قراءة ثانية للتحقق» أدناه.</>}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {engineMode === 'ai_vision' && (
                  <label className="flex items-start gap-2 text-[11px] text-slate-700 leading-relaxed cursor-pointer">
                    <input
                      type="checkbox"
                      checked={doubleRead}
                      disabled={isLoading}
                      onChange={(e) => { setDoubleReadTouched(true); setDoubleRead(e.target.checked); localStorage.setItem('gemini_double_read', e.target.checked ? '1' : '0'); }}
                      className="mt-0.5"
                    />
                    <span><strong>قراءة ثانية للتحقق</strong>: بعد القراءة الكاملة يعيد النموذج قراءة عمود المبلغ وحده (بلا كمية ولا مفرد، فلا يحسب المبلغ بل ينقل المكتوب) ويعلّم الفقرات التي يختلف مبلغها عن القراءة الأولى لتراجعها مع الأصل. تزيد الكلفة والوقت.
                      {writing === 'printed' && !doubleReadTouched && !doubleRead && <span className="block text-slate-500">عُطّلت لأن الصفحة المفحوصة مطبوعة؛ فعّلها بيدك إن كانت أرقام بعض الصفحات بخط اليد.</span>}
                    </span>
                  </label>
                )}

                {/* Main Action Button */}
                <button
                  onClick={processAllImages}
                  disabled={isLoading}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black py-3 rounded-2xl shadow-md transition transform active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>{extractedItems.length === 0 ? `🚀 بدء القراءة واستخراج الجدول (${imagePreviews.length} صفحة)` : `إعادة القراءة (${imagePreviews.length} صفحة) ↺`}</span>
                </button>
              </div>

              {/* Right Column: Extracted Table & Verification */}
              <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-col gap-4">
                
                {/* Destination & Action Selector */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <span className="text-xs font-black text-slate-800">
                      الفقرات المستخرجة ({extractedItems.length} فقرة):
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={destinationMode}
                      onChange={(e: any) => setDestinationMode(e.target.value)}
                      className="bg-indigo-50 text-indigo-950 border border-indigo-300 text-xs font-black rounded-xl px-3 py-1.5 focus:outline-none"
                    >
                      <option value="bidder_only">تعبئة أسعار المجهز الحالي</option>
                      <option value="new_bidder">إنشاء مجهز / شركة جديدة</option>
                      <option value="estimated_only">تعبئة الكلفة التخمينية</option>
                    </select>

                    {destinationMode === 'new_bidder' && (
                      <input
                        type="text"
                        placeholder="اسم المجهز الجديد..."
                        value={bidderName}
                        onChange={(e) => setBidderName(e.target.value)}
                        className="border border-slate-300 rounded-xl px-2.5 py-1 text-xs font-bold w-40"
                      />
                    )}
                  </div>
                </div>

                {/* تنبيه جودة القراءة: يظهر حتى لو لم يُستخرج أي سطر، فلا تبدو القراءة الفاشلة كأنها لم تبدأ */}
                {!isLoading && lowConfidencePages.length > 0 && (
                  <div role="alert" className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs leading-relaxed">
                    <div className="font-black mb-0.5">
                      ⚠️ جودة القراءة منخفضة في الصفحة ({summarizePages(true)})
                      {extractedItems.length === 0 && ' — لم يُستخرج أي سطر'}
                    </div>
                    <div>قد تكون الفقرات مشوّهة. الأسباب الشائعة: صفحة مقلوبة، أو خطوط الجدول، أو مسح غير واضح. دوّر الصفحات وأعد القراءة، أو استخدم محرك الذكاء الاصطناعي (Gemini)، وراجع الفقرات قبل الإدراج.</div>
                  </div>
                )}

                {/* فحص الاكتمال بعد قراءة Gemini: مجموع الفقرات مقابل الإجمالي المكتوب في العطاء */}
                {!isLoading && geminiCheck && extractedItems.length > 0 && (
                  <div
                    role={unexplainedMismatch ? 'alert' : 'status'}
                    className={`p-3 rounded-xl border text-xs leading-relaxed ${
                      statedTotal === null ? 'bg-slate-50 border-slate-200 text-slate-700'
                        : unexplainedMismatch ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : explainedByMath ? 'bg-sky-50 border-sky-300 text-sky-950'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    }`}
                  >
                    <div className="font-black">
                      {statedTotal === null
                        ? `لم يُعثر على إجمالي مكتوب في ${docName} لمقارنته بمجموع الفقرات — راجع الفقرات مع الأصل.`
                        : unexplainedMismatch
                        ? <>⚠️ مجموع الفقرات المستخرجة (<bdi>{fmt(extractedSum)}</bdi>) لا يساوي الإجمالي المكتوب في {docName} (<bdi>{fmt(statedTotal)}</bdi>): {diffWords}، ولا تفسر أخطاء الضرب{mathErrorCount > 0 ? ` في (${mathErrorCount}) فقرة` : ''} هذا الفرق. قد تكون فقرة سقطت أو قُرئت خطأً، {sumErrorCause}: طابق عدد الفقرات ومبالغها مع الأصل قبل الإدراج.</>
                        : explainedByMath
                        ? <>مجموع المبالغ كما {toEstimateDoc ? 'كُتبت في الجدول' : 'كتبها المجهز'} (<bdi>{fmt(extractedSum)}</bdi>) لا يساوي الإجمالي المكتوب في {docName} (<bdi>{fmt(statedTotal)}</bdi>)، لكن الإجمالي يساوي مجموع «العدد × المفرد»: الفرق سببه أخطاء ضرب في ({mathErrorCount}) فقرة مؤشرة في الجدول.</>
                        : <>✓ مجموع الفقرات المستخرجة يطابق الإجمالي المكتوب في {docName} (<bdi>{fmt(statedTotal)}</bdi>).</>}
                    </div>
                    {mathErrorCount > 0 && !unexplainedMismatch && (
                      <div className="mt-0.5">
                        {!explainedByMath && <>في ({mathErrorCount}) فقرة لا يساوي «العدد × المفرد» المبلغ المكتوب (مؤشرة في الجدول). </>}
                        {toEstimateDoc
                          ? 'تُدرج الكلفة التخمينية بالمبلغ المكتوب في كل فقرة، ولا تُؤشَّر بعد الإدراج: طابقها مع الصورة وصحح هنا ما يلزم قبل الإدراج.'
                          : 'تُدرج كما كتبها المجهز، ويؤشرها النظام لتقرر اللجنة تصحيحها. طابقها مع الصورة أولاً، وما قُرئ خطأً صححه هنا.'}
                      </div>
                    )}
                    {geminiCheck.statedText && <div className="mt-0.5">الإجمالي كتابةً في {docName}: {geminiCheck.statedText}</div>}
                    {statedTotal !== null && destinationMode !== 'estimated_only' && (
                      <div className="mt-0.5">يُحفظ هذا الإجمالي مع العطاء، فيظهر المبلغ قبل التصحيح الحسابي وبعده في الشاشة والمحضر.</div>
                    )}
                    {(unpricedCount > 0 || missingAmountCount > 0) && (
                      <div className="mt-0.5">
                        {unpricedCount > 0 && <>({unpricedCount}) فقرة غير مسعّرة في {docName} («-»). </>}
                        {missingAmountCount > 0 && <>({missingAmountCount}) فقرة تعذّرت قراءة مبلغها — أدخله من الأصل. </>}
                      </div>
                    )}
                    {geminiCheck.modelUsed && <div className="mt-0.5 text-[11px] opacity-75">قُرئت بالنموذج: <bdi dir="ltr">{geminiCheck.modelUsed}</bdi></div>}
                  </div>
                )}

                {!isLoading && geminiCheck?.doubleRead && !geminiCheck.doubleRead.secondReadError && extractedItems.length > 0 && (
                  <div role={unreviewedDiffs > 0 || geminiCheck.doubleRead.onlyInSecond > 0 ? 'alert' : 'status'}
                    className={`p-3 rounded-xl border text-xs leading-relaxed ${unreviewedDiffs > 0 || geminiCheck.doubleRead.onlyInSecond > 0 ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-300 text-emerald-950'}`}>
                    <div className="font-black">
                      {unreviewedDiffs > 0
                        ? `⚠️ اختلف مبلغ (${unreviewedDiffs}) فقرة بين القراءة الكاملة وقراءة عمود المبلغ: معلَّمة بالأصفر مع ما قُرئ من الخانة. طابقها مع الأصل وصحح ما يلزم، فتزول العلامة بتعديلها.`
                        : `${geminiCheck.doubleRead.onlyInSecond > 0 ? '' : '✓ '}لم يختلف مبلغ أي فقرة مقروءة بين القراءتين. هذا لا يضمن صحة الأرقام: قد يتفق الخطأ في القراءتين، أو يختلف عدد الأصفار فقط (لا تقارنه القراءة الثانية)، فراجع المجاميع مع الأصل.`}
                    </div>
                    {geminiCheck.doubleRead.onlyInSecond > 0 && (
                      <div className="mt-0.5">وردت في القراءة الثانية وحدها ({geminiCheck.doubleRead.onlyInSecond}) فقرة لم تُقرأ في الأولى: قد تكون سقطت من الجدول، فقارن عدد الفقرات بالأصل.</div>
                    )}
                  </div>
                )}

                {/* مركّب دائماً (فارغ أثناء القراءة): منطقة الإعلان فيه يجب أن تسبق محتواها ليُعلن عنه */}
                <QuantityMismatchNotice mismatches={isLoading ? [] : qtyMismatchList} source="العطاء المقروء" />
                <EstimateMergeNotice plan={isLoading ? null : estimatePlan} />

                {/* Progress / Loading State */}
                {isLoading ? (
                  <div className="p-12 text-center flex flex-col items-center justify-center gap-3">
                    <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
                    <p className="text-sm font-black text-slate-800">{progressStatus}</p>
                    <div className="w-64 bg-slate-200 rounded-full h-2 overflow-hidden">
                      <div 
                        className="bg-indigo-600 h-2 transition-all duration-300 rounded-full"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>
                ) : extractedItems.length === 0 ? (
                  <div className="p-12 text-center flex flex-col items-center justify-center gap-3 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200">
                    <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl">
                      <Sparkles className="w-6 h-6" />
                    </div>
                    {readAttempted ? (
                      <>
                        <p className="text-sm font-black text-slate-800">لم يُستخرج أي سطر من الصفحات</p>
                        <p className="text-xs text-slate-500 max-w-sm">
                          تأكد أن النص أفقي (زر <strong>🔄 تدوير الكل</strong>)، أو استخدم محرك الذكاء الاصطناعي، ثم أعد القراءة.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-black text-slate-800">
                          تم تحميل الصورة بنجاح!
                        </p>
                        <p className="text-xs text-slate-500 max-w-sm">
                          تأكد من تعديل اتجاه الصورة لتكون أفقية مستقيمة باستخدام زر <strong>(🔄 تدوير 90°)</strong>، ثم انقر على زر <strong>(🚀 بدء القراءة واستخراج الجدول)</strong> بالأسفل.
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <>
                  <div className="max-h-[380px] overflow-auto border border-slate-200 rounded-2xl">
                    <table className="w-full text-xs text-right border-collapse">
                      <thead className="bg-slate-900 text-white sticky top-0 z-10 font-black">
                        <tr>
                          <th className="p-2 w-10 text-center border-l border-slate-800">ت</th>
                          <th className="p-2 min-w-[140px] border-l border-slate-800">اسم المادة / الوصف</th>
                          <th className="p-2 w-24 text-center border-l border-slate-800">العدد</th>
                          <th className="p-2 w-24 text-center border-l border-slate-800 bg-indigo-950 text-indigo-200">المفرد (د.ع)</th>
                          <th className="p-2 w-28 text-center border-l border-slate-800 bg-indigo-900 text-indigo-100">المبلغ الإجمالي</th>
                          <th className="p-2 min-w-[120px] border-l border-slate-800 bg-amber-950 text-amber-200">التفقيط</th>
                          <th className="p-2 w-10 text-center">حذف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-medium bg-white">
                        {extractedItems.map((item, idx) => {
                          // «-» في العطاء، أو مبلغ تعذّرت قراءته: يُميَّز الصف ليُراجع مع الأصل
                          const missingAmount = !item.unpriced && !((item.bidderTotal || 0) > 0);
                          return (
                          <tr key={idx} className={item.unpriced ? 'bg-slate-50' : missingAmount ? 'bg-rose-50/60' : item.readDiff ? 'bg-yellow-100/80' : rowMath[idx] ? 'bg-amber-50/70' : 'hover:bg-indigo-50/40'}>
                            <td className="p-1.5 text-center font-bold bg-slate-50">
                              <input
                                type="text"
                                value={item.itemNo}
                                onChange={(e) => handleUpdateExtractedItem(idx, 'itemNo', e.target.value)}
                                className="w-full min-w-[3rem] text-center bg-transparent border-0 font-black"
                              />
                            </td>
                            {/* كما في جدول المناقصة: أول الوصف الإنجليزي ظاهر والنص كاملاً عند التمرير،
                                وحقول المبالغ بحد أدنى للعرض كي لا يُقص أول الرقم فيبدو كأن القراءة خاطئة */}
                            <td className="p-1.5">
                              <input
                                type="text"
                                dir="auto"
                                title={item.description}
                                value={item.description}
                                onChange={(e) => handleUpdateExtractedItem(idx, 'description', e.target.value)}
                                className="w-full bg-transparent border-0 font-bold text-slate-800 text-ellipsis"
                              />
                              {item.readDiff && (
                                <span className="inline-block mt-0.5 text-[10px] font-bold text-yellow-950 bg-yellow-300 px-1.5 rounded">
                                  {item.readDiff.second
                                    ? <>اختلفت القراءتان في ({item.readDiff.fields.join('، ')}) — الثانية: <bdi>{item.readDiff.second}</bdi></>
                                    : item.readDiff.fields[0]}
                                </span>
                              )}
                              {item.unpriced && (
                                <span className="inline-block mt-0.5 text-[10px] font-bold text-slate-600 bg-slate-200 px-1.5 rounded">غير مسعّرة في العطاء («-»)</span>
                              )}
                              {missingAmount && (
                                <span className="inline-block mt-0.5 text-[10px] font-bold text-rose-700 bg-rose-100 px-1.5 rounded">تعذّرت قراءة المبلغ — أدخله من الأصل</span>
                              )}
                              {!item.quantity && (
                                <span className="inline-block mt-0.5 text-[10px] font-bold text-slate-700 bg-slate-200 px-1.5 rounded">تعذّرت قراءة الكمية — تبقى كمية الجدول، أو أدخلها من الأصل</span>
                              )}
                              {rowMath[idx] && (
                                <span className="inline-block mt-0.5 text-[10px] font-bold text-amber-900 bg-amber-100 px-1.5 rounded">
                                  العدد × المفرد = <bdi>{fmt((item.enteredUnitPrice || 0) * (item.quantity || 1))}</bdi> ≠ المبلغ — طابقه مع الصورة
                                </span>
                              )}
                            </td>
                            {/* عرض يتسع لكمية من خمسة أرقام مع أسهم الحقل: بعرض w-12 ظهرت 11550 «550» */}
                            <td className="p-1.5 text-center">
                              <input
                                type="number"
                                value={item.quantity || ''}
                                placeholder="—"
                                onChange={(e) => handleUpdateExtractedItem(idx, 'quantity', parseFloat(e.target.value) || undefined)}
                                aria-label={`كمية الفقرة ${item.itemNo ?? idx + 1}`}
                                className="w-20 text-center bg-slate-50 border border-slate-200 rounded p-1 font-bold"
                              />
                            </td>
                            <td className="p-1.5 text-center bg-indigo-50/20">
                              <input
                                type="number"
                                value={item.enteredUnitPrice || ''}
                                onChange={(e) => handleUpdateExtractedItem(idx, 'enteredUnitPrice', parseFloat(e.target.value) || 0)}
                                className="w-full min-w-[6rem] no-spinner text-center bg-white border border-indigo-200 rounded p-1 font-bold text-indigo-950"
                              />
                            </td>
                            <td className="p-1.5 text-center bg-indigo-50/40 font-mono font-black">
                              <input
                                type="number"
                                value={item.bidderTotal || ''}
                                onChange={(e) => handleUpdateExtractedItem(idx, 'bidderTotal', parseFloat(e.target.value) || 0)}
                                className="w-full min-w-[6rem] no-spinner text-center bg-white border border-indigo-300 rounded p-1 font-bold text-indigo-950"
                              />
                            </td>
                            <td className="p-1.5 text-[10px] text-slate-700">
                              <input
                                type="text"
                                value={item.writtenText || ''}
                                onChange={(e) => handleUpdateExtractedItem(idx, 'writtenText', e.target.value)}
                                className="w-full bg-transparent border-0 font-medium text-slate-700"
                                placeholder="التفقيط المكتوب..."
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <button
                                onClick={() => handleDeleteItem(idx)}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}

                {/* Add Row & Total Summary */}
                {extractedItems.length > 0 && (
                  <div className="flex items-center justify-between text-xs pt-2">
                    <button
                      onClick={handleAddItem}
                      className="text-indigo-600 hover:text-indigo-800 font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ إضافة سطر يدوياً</span>
                    </button>

                    <div className="font-black text-slate-800 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
                      مجموع مبالغ الفقرات: <span className="text-indigo-700 font-mono text-sm">{extractedItems.reduce((s, i) => s + (i.bidderTotal || 0), 0).toLocaleString('en-US')} د.ع</span>
                    </div>
                  </div>
                )}

              </div>

            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="p-4 sm:p-5 bg-white border-t border-slate-200 flex items-center justify-between gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
          >
            إلغاء
          </button>

          <button
            onClick={handleApply}
            disabled={extractedItems.length === 0 || isLoading}
            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl shadow-md transition transform active:scale-95 flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>إدراج وتطبيق في جدول المناقصة ({extractedItems.length} فقرة)</span>
          </button>
        </div>

      </div>
    </div>
  );
};
