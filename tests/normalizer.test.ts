import { describe, expect, it } from 'vitest';
import { normalizeForSpeech } from '../src/engine/normalizer';
import { applyConservativeITN } from '../src/engine/itn';
import { LocalSolarMockAgent } from '../src/engine/mockAgent';

describe('SolYield Technical Normalization Rules (N01–N18)', () => {
  it('handles decimals and longest units first (kWh vs kW)', () => {
    expect(normalizeForSpeech('125.4 kWh', 'solar')).toBe('one hundred twenty-five point four kilowatt-hours');
    expect(normalizeForSpeech('25 kW', 'solar')).toBe('twenty-five kilowatts');
    expect(normalizeForSpeech('1 kWh', 'solar')).toBe('one kilowatt-hour');
    expect(normalizeForSpeech('5.2 MWp', 'solar')).toBe('five point two megawatts peak');
  });

  it('protects equipment IDs and leading zeros without speaking minus signs', () => {
    expect(normalizeForSpeech('PV-1024', 'solar')).toBe('P V one zero two four');
    expect(normalizeForSpeech('BESS-07', 'battery')).toBe('B E S S zero seven');
    expect(normalizeForSpeech('Alarm 039', 'electrical')).toBe('Alarm zero three nine');
  });

  it('preserves negative signs, percentages, currency, and dates/times', () => {
    expect(normalizeForSpeech('-2.5 kW', 'battery')).toBe('minus two point five kilowatts');
    expect(normalizeForSpeech('SOC 85%', 'battery')).toBe('state of charge eighty-five percent');
    expect(normalizeForSpeech('INR 12,500', 'billing')).toBe('twelve thousand five hundred rupees');
    expect(normalizeForSpeech('09:15 AM IST', 'service')).toBe('nine fifteen A M I S T');
    expect(normalizeForSpeech('15%, not 50%', 'billing')).toBe('fifteen percent, not fifty percent');
  });

  it('strips Markdown without altering safety prohibitions', () => {
    expect(normalizeForSpeech('**Output:** 18 kW', 'solar')).toBe('Output: eighteen kilowatts');
    expect(normalizeForSpeech('Do not restart', 'electrical')).toBe('Do not restart');
  });

  it('avoids overcorrecting general non-solar text', () => {
    expect(normalizeForSpeech('The string on my bag is damaged.', 'general')).toBe('The string on my bag is damaged.');
  });

  it('normalizes Malayalam, Hindi, and Tamil code-switched technical terms for speech', () => {
    expect(normalizeForSpeech('സൈറ്റ് PV-1024: ഇൻവെർട്ടർ മൂന്ന് reports അലാം 039 (125.4 kWh)', 'electrical', undefined, 'ml-IN'))
      .toBe('site P V one zero two four: inverter three reports alarm zero three nine (one hundred twenty-five point four kilowatt-hours)');
  });
});

describe('Conservative ASR Inverse Text Normalization (ITN) & Bilingual Field Support', () => {
  it('reconstructs canonical field IDs and units from spoken transcripts', () => {
    expect(applyConservativeITN('I am at site P V one zero two four and alarm zero three nine', 'solar'))
      .toBe('I am at site PV-1024 and alarm 039');
    expect(applyConservativeITN('The grid meter reads minus 2.5 kilowatts', 'battery'))
      .toBe('The grid meter reads -2.5 kW');
  });

  it('normalizes Indian-English accent variations and grouped site IDs', () => {
    expect(applyConservativeITN('I am at site PV 1024 and inverter tree stopped', 'solar'))
      .toBe('I am at site PV-1024 and inverter 3 stopped');
  });

  it('normalizes Malayalam, Hindi, and Tamil code-switched field queries', () => {
    expect(applyConservativeITN('ഇൻവെർട്ടർ മൂന്ന് അലാം zero three nine', 'electrical', 'ml-IN'))
      .toBe('inverter 3 alarm 039');
    expect(applyConservativeITN('इन्वर्टर तीन अलार्म 039', 'electrical', 'hi-IN'))
      .toBe('inverter 3 alarm 039');
  });

  it('routes multi-turn and code-switched queries accurately in LocalSolarMockAgent', async () => {
    const agent = new LocalSolarMockAgent();
    const res = await agent.sendMessage({
      sessionId: 'test-1',
      message: 'ഇൻവെർട്ടർ മൂന്ന് alarm എന്താണ്?',
      language: 'ml-IN',
    });
    expect(res.matchedScenarioId).toBe('M02-T1');
    expect(res.response).toContain('alarm 039');
  });
});
