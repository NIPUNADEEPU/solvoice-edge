import { DomainCategory, FieldLanguage, PronunciationDictionary } from './types';
import { normalizeNativeCodeSwitch } from './itn';

export const DEFAULT_PRONUNCIATION: PronunciationDictionary = {
  abbreviations: {
    SOC: 'state of charge',
    MPPT: 'M P P T',
    DC: 'D C',
    AC: 'A C',
    PV: 'P V',
    BESS: 'B E S S',
  },
  units: {
    kWh: { singular: 'kilowatt-hour', plural: 'kilowatt-hours' },
    kWp: { singular: 'kilowatt peak', plural: 'kilowatts peak' },
    MWp: { singular: 'megawatt peak', plural: 'megawatts peak' },
    kW: { singular: 'kilowatt', plural: 'kilowatts' },
    V: { singular: 'volt', plural: 'volts' },
    A: { singular: 'ampere', plural: 'amperes' },
  },
};

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const ORDINALS: Record<number, string> = {
  1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth',
  7: 'seventh', 8: 'eighth', 9: 'ninth', 10: 'tenth', 11: 'eleventh', 12: 'twelfth',
  13: 'thirteenth', 14: 'fourteenth', 15: 'fifteenth', 16: 'sixteenth',
  17: 'seventeenth', 18: 'eighteenth', 19: 'nineteenth', 20: 'twentieth',
  21: 'twenty-first', 22: 'twenty-second', 23: 'twenty-third', 24: 'twenty-fourth',
  25: 'twenty-fifth', 26: 'twenty-sixth', 27: 'twenty-seventh', 28: 'twenty-eighth',
  29: 'twenty-ninth', 30: 'thirtieth', 31: 'thirty-first',
};

export function integerToWords(n: number): string {
  if (n < 0) return `minus ${integerToWords(Math.abs(n))}`;
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r === 0 ? TENS[t] : `${TENS[t]}-${ONES[r]}`;
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return r === 0 ? `${ONES[h]} hundred` : `${ONES[h]} hundred ${integerToWords(r)}`;
  }
  if (n < 1_000_000) {
    const th = Math.floor(n / 1000);
    const r = n % 1000;
    return r === 0 ? `${integerToWords(th)} thousand` : `${integerToWords(th)} thousand ${integerToWords(r)}`;
  }
  const m = Math.floor(n / 1_000_000);
  const r = n % 1_000_000;
  return r === 0 ? `${integerToWords(m)} million` : `${integerToWords(m)} million ${integerToWords(r)}`;
}

export function digitsToSpoken(digits: string): string {
  return digits.split('').map((d) => ONES[parseInt(d, 10)] ?? d).join(' ');
}

export function numberStringToWords(numStr: string): string {
  const clean = numStr.replace(/,/g, '');
  const isNeg = clean.startsWith('-');
  const unsigned = isNeg ? clean.slice(1) : clean;
  const prefix = isNeg ? 'minus ' : '';

  if (unsigned.includes('.')) {
    const [intPart, decPart] = unsigned.split('.');
    const intWords = integerToWords(parseInt(intPart || '0', 10));
    const decWords = digitsToSpoken(decPart);
    return `${prefix}${intWords} point ${decWords}`;
  }
  return `${prefix}${integerToWords(parseInt(unsigned, 10))}`;
}

export function normalizeForSpeech(
  input: string,
  domain: DomainCategory = 'solar',
  dict: PronunciationDictionary = DEFAULT_PRONUNCIATION,
  language: FieldLanguage = 'en-IN'
): string {
  let text = normalizeNativeCodeSwitch(input, language);

  text = text.replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1');
  text = text.replace(/^\s*[-*]\s+/gm, '');
  text = text.replace(/\n+/g, '. ');

  text = text.replace(/\b([A-Z]{2,5})-(\d+)\b/g, (_, prefix: string, digits: string) => {
    const spelledPrefix = prefix.split('').join(' ');
    return `${spelledPrefix} ${digitsToSpoken(digits)}`;
  });

  text = text.replace(/\b(alarm|code|ticket|id)\s+(0\d+)\b/gi, (_, label: string, digits: string) => {
    return `${label} ${digitsToSpoken(digits)}`;
  });

  text = text.replace(
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20)(\d{2})\b/gi,
    (_, dayStr: string, month: string, century: string, yr: string) => {
      const dayOrd = ORDINALS[parseInt(dayStr, 10)] || integerToWords(parseInt(dayStr, 10));
      const cWords = integerToWords(parseInt(century, 10));
      const yWords = parseInt(yr, 10) < 10 ? `oh ${ONES[parseInt(yr, 10)]}` : integerToWords(parseInt(yr, 10));
      return `${dayOrd} of ${month} ${cWords} ${yWords}`;
    }
  );

  text = text.replace(
    /\b(\d{1,2}):(\d{2})\s*(AM|PM)(?:\s+([A-Z]{2,4}))?\b/g,
    (_, hStr: string, mStr: string, ampm: string, tz?: string) => {
      const h = integerToWords(parseInt(hStr, 10));
      const mVal = parseInt(mStr, 10);
      const m = mVal === 0 ? '' : mVal < 10 ? ` oh ${ONES[mVal]}` : ` ${integerToWords(mVal)}`;
      const spokenAmPm = ampm.split('').join(' ');
      const spokenTz = tz ? ` ${tz.split('').join(' ')}` : '';
      return `${h}${m} ${spokenAmPm}${spokenTz}`;
    }
  );

  text = text.replace(/\bINR\s+([\d,]+)(?:\.(\d{2}))?\b/g, (_, whole: string, paise?: string) => {
    const rupees = `${integerToWords(parseInt(whole.replace(/,/g, ''), 10))} rupees`;
    return paise && parseInt(paise, 10) > 0
      ? `${rupees} and ${integerToWords(parseInt(paise, 10))} paise`
      : rupees;
  });

  text = text.replace(/\bAUD\s+([\d,]+)(?:\.(\d{2}))?\b/g, (_, whole: string, cents?: string) => {
    const dollars = `${integerToWords(parseInt(whole.replace(/,/g, ''), 10))} Australian dollars`;
    return cents && parseInt(cents, 10) > 0
      ? `${dollars} and ${integerToWords(parseInt(cents, 10))} cents`
      : dollars;
  });

  const sortedUnits = Object.keys(dict.units).sort((a, b) => b.length - a.length);
  const unitPattern = new RegExp(`(?<![A-Za-z0-9-])(-?[\\d,]+(?:\\.\\d+)?)\\s*(${sortedUnits.join('|')})(?![A-Za-z])`, 'g');
  text = text.replace(unitPattern, (_, numStr: string, unit: string) => {
    const cleanVal = Math.abs(parseFloat(numStr.replace(/,/g, '')));
    const unitForm = cleanVal === 1 ? dict.units[unit].singular : dict.units[unit].plural;
    return `${numberStringToWords(numStr)} ${unitForm}`;
  });

  text = text.replace(/(?<![A-Za-z0-9-])(-?[\d,]+(?:\.\d+)?)%/g, (_, numStr: string) => {
    return `${numberStringToWords(numStr)} percent`;
  });

  text = text.replace(/(?<![A-Za-z0-9-])(-?[\d,]+(?:\.\d+)?)(?![A-Za-z0-9-])/g, (_, numStr: string) => {
    return numberStringToWords(numStr);
  });

  const isTechDomain = domain !== 'general';
  for (const [abbr, spoken] of Object.entries(dict.abbreviations)) {
    if (abbr === 'SOC' && !isTechDomain) continue;
    const abbrRegex = new RegExp(`\\b${abbr}\\b`, 'g');
    text = text.replace(abbrRegex, spoken);
  }

  return text.replace(/\s+/g, ' ').trim();
}
