import { AgentAdapter, FieldLanguage } from './types';
import { normalizeNativeCodeSwitch } from './itn';

export class LocalSolarMockAgent implements AgentAdapter {
  async sendMessage(input: { sessionId: string; message: string; language?: FieldLanguage }) {
    const normalized = normalizeNativeCodeSwitch(input.message, input.language ?? 'en-IN');
    const q = normalized.toLowerCase();

    if (q.includes('yesterday') && q.includes('generation')) {
      return {
        sessionId: input.sessionId,
        matchedScenarioId: 'M01-T1',
        response: 'Site PV-1024 generated 125.4 kWh yesterday.',
      };
    }
    if (q.includes('expected') && q.includes('generation')) {
      return {
        sessionId: input.sessionId,
        matchedScenarioId: 'M01-T2',
        response: 'Expected generation was 140 kWh. Actual generation was approximately 10.4% below expectations.',
      };
    }
    if (q.includes('alarm') && (q.includes('inverter') || q.includes('three') || q.includes('3'))) {
      return {
        sessionId: input.sessionId,
        matchedScenarioId: 'M02-T1',
        response: 'Inverter 3 reports alarm 039. The cause is not confirmed.',
      };
    }
    if (q.includes('restart')) {
      return {
        sessionId: input.sessionId,
        matchedScenarioId: 'M02-T2',
        response: 'Do not restart until a qualified technician clears the fault.',
      };
    }
    if (q.includes('state of charge') || q.includes('soc') || q.includes('battery')) {
      return {
        sessionId: input.sessionId,
        matchedScenarioId: 'M03-T1',
        response: 'BESS-07 is at 85% SOC.',
      };
    }
    if (q.includes('grid meter') || q.includes('meter reading')) {
      return {
        sessionId: input.sessionId,
        matchedScenarioId: 'M03-T2',
        response: 'The grid meter reads -2.5 kW. Its sign convention is not confirmed.',
      };
    }

    return {
      sessionId: input.sessionId,
      response: `Recorded field note: "${normalized}". Ready for next check.`,
    };
  }
}
