import {
  AudioResult,
  DomainContext,
  EngineTelemetry,
  TranscriptResult,
  VoiceConfig,
  VoiceEngine,
  VoiceOptions,
} from './types';
import { OfflineWhisperASR } from './whisperEngine';
import { OfflineKokoroTTS } from './kokoroEngine';

export class SolVoiceEngine implements VoiceEngine {
  private asr = new OfflineWhisperASR();
  private tts = new OfflineKokoroTTS();
  private domainContext: DomainContext = { domain: 'solar', protectedTerms: [] };
  private telemetry: EngineTelemetry = {
    coldStartMs: 0,
    asrLatenciesMs: [],
    ttsFirstAudioMs: [],
    ttsTotalMs: [],
    estimatedPeakMemoryMb: 0,
    externalNetworkBytes: 0,
  };

  async initialize(config: VoiceConfig): Promise<void> {
    const t0 = performance.now();
    if (config.domainContext) {
      this.domainContext = config.domainContext;
      this.asr.setDomainContext(config.domainContext);
    }
    if (typeof config.enableDomainAdaptation === 'boolean') {
      this.asr.setAdaptationEnabled(config.enableDomainAdaptation);
    }
    if (typeof config.enableVad === 'boolean') {
      this.asr.setVadEnabled(config.enableVad);
    }

    await this.asr.init(config.asrModelId, config.onProgress);
    await this.tts.init(config.ttsModelId, config.onProgress);

    this.telemetry.coldStartMs = Math.round(performance.now() - t0);
    this.updateMemoryEstimate();
  }

  setDomainContext(context: DomainContext): void {
    this.domainContext = context;
    this.asr.setDomainContext(context);
  }

  setAdaptationEnabled(enabled: boolean): void {
    this.asr.setAdaptationEnabled(enabled);
  }

  async transcribe(audio: Float32Array, sampleRate: number): Promise<TranscriptResult> {
    const res = await this.asr.transcribe(audio, sampleRate);
    this.telemetry.asrLatenciesMs.push(res.latencyMs);
    this.updateMemoryEstimate();
    return res;
  }

  async synthesize(text: string, options?: VoiceOptions): Promise<AudioResult> {
    const res = await this.tts.synthesize(text, this.domainContext, options);
    this.telemetry.ttsFirstAudioMs.push(res.timeToFirstAudioMs);
    this.telemetry.ttsTotalMs.push(res.totalSynthesisMs);
    this.updateMemoryEstimate();
    return res;
  }

  cancel(): void {
    this.tts.cancel();
  }

  getTelemetry(): EngineTelemetry {
    this.updateMemoryEstimate();
    return { ...this.telemetry };
  }

  private updateMemoryEstimate() {
    const perfMem = (performance as any)?.memory?.usedJSHeapSize;
    if (typeof perfMem === 'number') {
      this.telemetry.estimatedPeakMemoryMb = Math.max(
        this.telemetry.estimatedPeakMemoryMb,
        Math.round(perfMem / (1024 * 1024))
      );
    }
  }

  async dispose(): Promise<void> {
    await this.asr.dispose();
    await this.tts.dispose();
  }
}
