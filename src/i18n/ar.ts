export type Lang = "ar" | "en";

export const AR: Record<string, string> = {
  "Quick Command": "الأوامر السريعة",
  "Search tools and commands…": "ابحث في الأدوات والأوامر…",
  "No results": "لا نتائج",
  "Activate tool": "تفعيل الأداة",
  "Command executed": "تم تنفيذ الأمر",
  "Center": "مركز",
  "Intersection": "تقاطع",
  "Endpoint": "نهاية",
  "Midpoint": "منتصف",
  "Object Snap": "التقاط الأجسام",
  "Snap mode": "وضع الالتقاط",
  "Engineering drawings": "المخططات الهندسية",
  "Structural and architectural drawings": "المخططات الإنشائية والمعمارية",
  "Measurement and snap tools": "أدوات القياس والتقاط",
  "Choose a drawing to start": "اختر مخططاً للبدء",
  "You have drawings loaded": "لديك مخططات محملة",
  "Open drawing from the sidebar or below": "افتح المخطط من القائمة الجانبية أو من الأسفل",
  "Welcome to CAD Studio": "مرحباً بك في CAD Studio",
  "Engineering drawing viewer and editor": "عارض ومُعدّل المخططات الهندسية",
  "Supports DWG, DXF, PDF and images": "يدعم DWG وDXF وPDF والصور",
  "Measure, snap and annotate": "قم بالقياس والالتقاط والتعليق التوضيحي",
  "For engineers and contractors": "للمهندسين والمقاولين",
};

export function arLabel(en: string): string {
  return AR[en] ?? en;
}
