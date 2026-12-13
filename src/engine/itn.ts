import { DomainCategory, FieldLanguage } from './types';

const WORD_DIGITS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  // Malayalam / Hindi / Tamil phonetic & native digits for field code-switching
  onnu: '1', randu: '2', moonnu: '3', naalu: '4', anchu: '5',
  ek: '1', do: '2', teen: '3', char: '4', paanch: '5',
  onru: '1', irandu: '2', moondru: '3', naanku: '4', ainthu: '5',
};

export function normalizeNativeCodeSwitch(text: string, language: FieldLanguage = 'en-IN'): string {
  let out = text;

  // Map native Malayalam, Hindi, and Tamil technical words & scripts into canonical field tokens
  const nativeLexicon: Array<[RegExp, string]> = [
    // Malayalam script + transliteration
    [/ഇൻവെർട്ടർ/g, 'inverter'],
    [/ബാറ്ററി/g, 'battery'],
    [/അലാം/g, 'alarm'],
    [/സൈറ്റ്/g, 'site'],
    [/ചാർജ്/g, 'SOC'],
    [/ജനറേഷൻ/g, 'generation'],
    [/റീസ്റ്റാർട്ട്/g, 'restart'],
    [/മൂന്ന്/g, '3'],
    [/രണ്ട്/g, '2'],
    [/ഒന്ന്/g, '1'],
    // Hindi script + transliteration
    [/इन्वर्टर/g, 'inverter'],
    [/बैटरी/g, 'battery'],
    [/अलार्म/g, 'alarm'],
    [/साइट/g, 'site'],
    [/चार्ज/g, 'SOC'],
    [/उत्पादन/g, 'generation'],
    [/रीस्टार्ट/g, 'restart'],
    [/तीन/g, '3'],
    [/दो/g, '2'],
    [/एक/g, '1'],
    // Tamil script + transliteration
    [/இன்வெர்ட்டர்/g, 'inverter'],
    [/பேட்டரி/g, 'battery'],
    [/அலாரம்/g, 'alarm'],
    [/தளம்/g, 'site'],
    [/சார்ஜ்/g, 'SOC'],
    [/மூன்று/g, '3'],
    [/இரண்டு/g, '2'],
    [/ஒன்று/g, '1'],
  ];

  for (const [pattern, replacement] of nativeLexicon) {
    out = out.replace(pattern, replacement);
  }

  if (language !== 'en-IN') {
    out = out
      .replace(/\b(inverter|string|mppt|row|platform)\s+(onnu|ek|onru)\b/gi, '$1 1')
      .replace(/\b(inverter|string|mppt|row|platform)\s+(randu|do|irandu)\b/gi, '$1 2')
      .replace(/\b(inverter|string|mppt|row|platform)\s+(moonnu|teen|moondru)\b/gi, '$1 3')
      .replace(/\b(inverter|string|mppt|row|platform)\s+(naalu|char|naanku)\b/gi, '$1 4');
  }

  return out;
}

export function applyConservativeITN(
  rawTranscript: string,
  domain: DomainCategory,
  language: FieldLanguage = 'en-IN'
): string {
  if (domain === 'general') return rawTranscript.trim();
  let text = normalizeNativeCodeSwitch(rawTranscript.trim(), language);

  // 1. Spelled-out equipment IDs: "P V one zero two four" -> "PV-1024"
  text = text.replace(
    /\b(P\s*V|B\s*E\s*S\s*S|S\s*Y)\s+((?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b\s*){2,5})/gi,
    (_, prefix: string, digitWords: string) => {
      const cleanPrefix = prefix.replace(/\s+/g, '').toUpperCase();
      const trailingSpace = /\s$/.test(digitWords) ? ' ' : '';
      const digits = digitWords
        .trim()
        .split(/\s+/)
        .map((w) => WORD_DIGITS[w.toLowerCase()] ?? '')
        .join('');
      return `${cleanPrefix}-${digits}${trailingSpace}`;
    }
  );

  // 2. Digit-grouped equipment IDs from Whisper: "PV 1024" -> "PV-1024", "BESS 07" -> "BESS-07"
  text = text.replace(/\b(PV|BESS|SY)\s+(\d{2,5})\b/g, '$1-$2');

  // 3. Leading-zero alarm codes: "alarm zero three nine" -> "alarm 039"
  text = text.replace(
    /\balarm\s+((?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b\s*){2,4})/gi,
    (_, digitWords: string) => {
      const trailingSpace = /\s$/.test(digitWords) ? ' ' : '';
      const digits = digitWords
        .trim()
        .split(/\s+/)
        .map((w) => WORD_DIGITS[w.toLowerCase()] ?? '')
        .join('');
      return `alarm ${digits}${trailingSpace}`;
    }
  );

  // 4. Accent-robust equipment index normalization (e.g. Indian-English "inverter tree" -> "inverter 3")
  text = text
    .replace(/\b(inverter|string|mppt|row|platform)\s+tree\b/gi, '$1 3')
    .replace(/\b(inverter|string|mppt|row|platform)\s+one\b/gi, '$1 1')
    .replace(/\b(inverter|string|mppt|row|platform)\s+two\b/gi, '$1 2')
    .replace(/\b(inverter|string|mppt|row|platform)\s+three\b/gi, '$1 3')
    .replace(/\b(inverter|string|mppt|row|platform)\s+four\b/gi, '$1 4');

  // 5. Spoken acronyms & units
  text = text
    .replace(/\bM\s*P\s*P\s*T\b/gi, 'MPPT')
    .replace(/\bvolts?\s+D\s*C\b/gi, 'V DC')
    .replace(/\bvolts?\s+A\s*C\b/gi, 'V AC')
    .replace(/\bkilowatt[- ]hours?\b/gi, 'kWh')
    .replace(/\bkilowatts?\s+peak\b/gi, 'kWp')
    .replace(/\bmegawatts?\s+peak\b/gi, 'MWp')
    .replace(/\bkilowatts?\b/gi, 'kW')
    .replace(/\bminus\s+(\d+(?:\.\d+)?)\b/gi, '-$1');

  return text;
}
