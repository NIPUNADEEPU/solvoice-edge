import { pipeline, AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { DomainContext, TranscriptResult } from './types';
import { applyConservativeITN } from './itn';

export class OfflineWhisperASR {
  private transcriber: AutomaticSpeechRecognitionPipeline | null = null;
  private modelId = 'onnx-community/whisper-small.en';
  private domainContext: DomainContext = { domain: 'solar', language: 'en-IN', protectedTerms: [] };
  private adaptationEnabled = true;
  private vadEnabled = true;

  async init(
    modelId?: string,
    onProgress?: (status: { stage: string; progress: number; file?: string }) => void
  ): Promise<void> {
    if (modelId) this.modelId = modelId;
    this.transcriber = await pipeline('automatic-speech-recognition', this.modelId, {
      dtype: {
        encoder_model: 'fp16',
        decoder_model_merged: 'q4',
      },
      device: 'wasm',
      progress_callback: (info: any) => {
        if (onProgress && typeof info.progress === 'number') {
          onProgress({ stage: 'asr', progress: Math.round(info.progress), file: info.file });
        }
      },
    });
  }

  setDomainContext(ctx: DomainContext) {
    this.domainContext = ctx;
  }

  setAdaptationEnabled(enabled: boolean) {
    this.adaptationEnabled = enabled;
  }

  setVadEnabled(enabled: boolean) {
    this.vadEnabled = enabled;
  }

  private detectSilenceOrNoise(audio: Float32Array): boolean {
    if (!audio || audio.length === 0) return true;
    let sumSq = 0;
    for (let i = 0; i < audio.length; i++) {
      sumSq += audio[i] * audio[i];
    }
    const rms = Math.sqrt(sumSq / audio.length);
    return rms < 0.004;
  }

  private buildContextPrompt(): string | undefined {
    if (!this.adaptationEnabled || this.domainContext.domain === 'general') {
      return undefined;
    }
    const terms = [
      'PV-1024', 'MPPT', 'BESS-07', 'kWh', 'kW', 'kWp', 'MWp', 'V DC', 'V AC',
      'SOC', 'inverter', 'derating', 'soiling', 'irradiance', 'insulation fault',
      ...(this.domainContext.protectedTerms || []),
    ];
    return `Field technician solar and electrical report (${this.domainContext.language ?? 'en-IN'}): ${Array.from(new Set(terms)).join(', ')}.`;
  }

  async transcribe(audio: Float32Array, sampleRate: number): Promise<TranscriptResult> {
    if (!this.transcriber) {
      throw new Error('ASR engine not initialized. Call initialize() first.');
    }

    const audioDurationMs = Math.round((audio.length / sampleRate) * 1000);
    const start = performance.now();

    if (this.vadEnabled && this.detectSilenceOrNoise(audio)) {
      const latencyMs = Math.round(performance.now() - start);
      return {
        rawText: '',
        normalizedText: '',
        language: this.domainContext.language ?? 'en-IN',
        audioDurationMs,
        latencyMs,
        realTimeFactor: audioDurationMs > 0 ? Number((latencyMs / audioDurationMs).toFixed(3)) : 0,
        isSilenceOrNoise: true,
      };
    }

    const pcm16k = sampleRate === 16000 ? audio : this.resampleLinear(audio, sampleRate, 16000);
    const prompt = this.buildContextPrompt();

    const output: any = await this.transcriber(pcm16k, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: false,
      ...(prompt ? { initial_prompt: prompt } : {}),
    });

    const rawText = (output?.text ?? '').trim();
    const lang = this.domainContext.language ?? 'en-IN';
    const normalizedText = this.adaptationEnabled
      ? applyConservativeITN(rawText, this.domainContext.domain, lang)
      : rawText;

    const latencyMs = Math.round(performance.now() - start);
    return {
      rawText,
      normalizedText,
      language: lang,
      detectedCodeSwitch: lang !== 'en-IN' && normalizedText !== rawText,
      audioDurationMs,
      latencyMs,
      realTimeFactor: audioDurationMs > 0 ? Number((latencyMs / audioDurationMs).toFixed(3)) : 0,
      isSilenceOrNoise: rawText.length === 0,
    };
  }

  private resampleLinear(input: Float32Array, srcRate: number, dstRate: number): Float32Array {
    const ratio = srcRate / dstRate;
    const outLength = Math.round(input.length / ratio);
    const output = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = input[idx] ?? 0;
      const b = input[idx + 1] ?? a;
      output[i] = a + frac * (b - a);
    }
    return output;
  }

  async dispose() {
    this.transcriber = null;
  }
}
