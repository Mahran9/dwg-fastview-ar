import { forwardRef, useState, type InputHTMLAttributes } from "react";

// Numeric input that always shows Latin digits (0-9) in an LTR box.
// <input type="number"> is rendered with the browser UI locale, so an Arabic
// browser shows Arabic-Indic digits even inside lang="en". This is a text input
// with a decimal keyboard; it keeps the typed draft ("12.", "-", "") while the
// parent stores the parsed number, so handlers using Number(e.target.value)
// keep working unchanged. Arabic-Indic digits typed by the user are converted
// to Latin in main.tsx before React reads the value.
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

const asNumber = (s: string) => (s.trim() === "" ? 0 : Number(s));

export const NumInput = forwardRef<HTMLInputElement, Props>(function NumInput(
  { value, onChange, onBlur, inputMode = "decimal", dir = "ltr", lang = "en", ...rest },
  ref,
) {
  const [draft, setDraft] = useState<string | null>(null);
  const controlled = value !== undefined;
  const external = value == null ? "" : String(value);
  const externalNumber = asNumber(external);
  const showDraft = draft !== null && (asNumber(draft) === externalNumber || Number.isNaN(externalNumber));
  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      lang={lang}
      dir={dir}
      inputMode={inputMode}
      autoComplete="off"
      {...(controlled ? { value: showDraft ? (draft as string) : external } : {})}
      onChange={(e) => { setDraft(e.target.value); onChange?.(e); }}
      onBlur={(e) => { setDraft(null); onBlur?.(e); }}
    />
  );
});
