/** English for the CAD loader, editor, layer manager and exporters (keys are the Arabic source strings). */
export const EN_CAD: Record<string, string> = {
  // Loading
  "جارٍ قراءة ملف CAD…": "Reading CAD file…",
  "ملف DWG بإصدار قديم جداً ({0}) لا يقرؤه هذا العارض. افتحه في برنامج CAD واحفظه بصيغة DWG 2000 أو أحدث، أو DXF.": "This DWG is in a very old version ({0}) that this viewer cannot read. Open it in a CAD program and save it as DWG 2000 or newer, or as DXF.",
  "ملف DWG أكبر من الذاكرة المتاحة للمتصفح. أغلق التبويبات الأخرى وأعد المحاولة، أو احفظه DXF.": "This DWG needs more memory than the browser has available. Close other tabs and try again, or save it as DXF.",
  "تعذر تحميل قارئ DWG في هذا المتصفح. حدّث المتصفح أو احفظ الملف بصيغة DXF.": "The DWG reader could not start in this browser. Update the browser or save the file as DXF.",
  "تعذر قراءة ملف DWG ({0}). قد يكون الملف تالفاً أو محمياً. احفظه من برنامج CAD بصيغة DXF وأعد فتحه.": "The DWG file ({0}) could not be read. It may be damaged or protected. Save it as DXF from a CAD program and open it again.",
  "الملف ليس ملف DWG أو DXF صالحاً.": "The file is not a valid DWG or DXF file.",
  "الملف فارغ.": "The file is empty.",
  "تعذر قراءة الملف.": "The file could not be read.",
  "تقرير فتح الملف": "File open report",
  "تم تجاوز {0} عنصر تعذرت قراءته ({1}) وعُرض باقي المخطط.": "{0} unreadable elements were skipped ({1}); the rest of the drawing is shown.",
  "{0} عنصر من أنواع لا يرسمها هذا العارض ({1}) تُرك خارج الرسم.": "{0} elements of types this viewer does not draw ({1}) were left out.",
  "الملف مقطوع أو غير مكتمل: عُرض كل ما أمكن قراءته.": "The file is cut short or incomplete: everything that could be read is shown.",
  "أُصلحت أسطر غير منتظمة في الملف ({0}).": "Irregular lines in the file were repaired ({0}).",
  "فراغ النموذج فارغ؛ عُرضت محتويات ورقة التخطيط.": "Model space is empty; the paper-space layout is shown instead.",
  "تعذر رسم {0} عنصر ({1}) وعُرض الباقي.": "{0} elements could not be drawn ({1}); the rest is shown.",
  "فُتح الملف: {0} عنصر، {1} طبقة، {2} بلوك ({3}).": "File opened: {0} elements, {1} layers, {2} blocks ({3}).",
  "تم تحميل الملف مع ملاحظات: راجع تقرير فتح الملف.": "File loaded with notes: see the file open report.",
  "إخفاء التقرير": "Hide report",
  "سماكة الخطوط": "Lineweight",
  "إظهار سماكات الخطوط أو إخفاؤها": "Show or hide lineweights",
};
