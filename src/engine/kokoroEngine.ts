import { KokoroTTS } from 'kokoro-js';
import { AudioResult, DomainContext, VoiceOptions } from './types';
import { DEFAULT_PRONUNCIATION, normalizeForSpeech } from './normalizer';

export class OfflineKokoroTTS {
  private tts: KokoroTTS | null = null;
  private modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
  private cancelled = false;

  async init(
    modelId?: string,
    onProgress?: (status: { stage: string; progress: number; file?: string }) => void
  ): Promise<void> {
    if (modelId) this.modelId = modelId;
    this.tts = await KokoroTTS.from_pretrained(this.modelId, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: any) => {
        if (onProgress && typeof info.progress === 'number') {
          onProgress({ stage: 'tts', progress: Math.round(info.progress), file: info.file });
        }
      },
    });
    await this.tts.generate('Ready.', { voice: 'af_heart', speed: 1.0 });
  }

  cancel() {
    this.cancelled = true;
  }

  async synthesize(
    text: string,
    defaultContext: DomainContext,
    options?: VoiceOptions
  ): Promise<AudioResult> {
    if (!this.tts) {
      throw new Error('TTS engine not initialized. Call initialize() first.');
    }
    this.cancelled = false;

    const ctx = options?.domainContext ?? defaultContext;
    const normalizedSpokenText = normalizeForSpeech(
      text,
      ctx.domain,
      ctx.pronunciation ?? DEFAULT_PRONUNCIATION,
      ctx.language ?? 'en-IN'
    );

    const start = performance.now();
    const sentences = normalizedSpokenText
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks: Float32Array[] = [];
    let sampleRate = 24000;
    let timeToFirstAudioMs = 0;

    for (let i = 0; i < sentences.length; i++) {
      if (this.cancelled) break;
      const audio = await this.tts.generate(sentences[i], {
        voice: (options?.voiceId as any) || 'af_heart',
        speed: options?.speed ?? 1.0,
      });

      if (i === 0) {
        timeToFirstAudioMs = Math.round(performance.now() - start);
      }
      sampleRate = audio.sampling_rate || 24000;
      chunks.push(audio.audio);
    }

    const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLength);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const totalSynthesisMs = Math.round(performance.now() - start);
    const durationMs = Math.round((merged.length / sampleRate) * 1000);

    return {
      originalText: text,
      normalizedSpokenText,
      audioBuffer: merged,
      sampleRate,
      durationMs,
      timeToFirstAudioMs: timeToFirstAudioMs || totalSynthesisMs,
      totalSynthesisMs,
    };
  }

  async dispose() {
    this.tts = null;
  }
}
