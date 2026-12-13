export type DomainCategory =
  | 'solar'
  | 'battery'
  | 'electrical'
  | 'service'
  | 'billing'
  | 'general';

export type FieldLanguage = 'en-IN' | 'ml-IN' | 'hi-IN' | 'ta-IN';

export interface GlossaryEntry {
  term: string;
  definition: string;
}

export interface PronunciationDictionary {
  abbreviations: Record<string, string>;
  units: Record<string, { singular: string; plural: string }>;
}

export interface DomainContext {
  domain: DomainCategory;
  language?: FieldLanguage;
  protectedTerms: string[];
  glossary?: GlossaryEntry[];
  pronunciation?: PronunciationDictionary;
}

export interface VoiceConfig {
  asrModelId?: string;
  ttsModelId?: string;
  domainContext?: DomainContext;
  enableDomainAdaptation?: boolean;
  enableVad?: boolean;
  onProgress?: (status: { stage: string; progress: number; file?: string }) => void;
}

export interface TranscriptResult {
  rawText: string;
  normalizedText: string;
  confidence?: number;
  language: string;
  detectedCodeSwitch?: boolean;
  audioDurationMs: number;
  latencyMs: number;
  realTimeFactor: number;
  isSilenceOrNoise: boolean;
}

export interface VoiceOptions {
  voiceId?: string;
  speed?: number;
  domainContext?: DomainContext;
}

export interface AudioResult {
  originalText: string;
  normalizedSpokenText: string;
  audioBuffer: Float32Array;
  sampleRate: number;
  durationMs: number;
  timeToFirstAudioMs: number;
  totalSynthesisMs: number;
}

export interface EngineTelemetry {
  coldStartMs: number;
  asrLatenciesMs: number[];
  ttsFirstAudioMs: number[];
  ttsTotalMs: number[];
  estimatedPeakMemoryMb: number;
  externalNetworkBytes: number;
}

export interface VoiceEngine {
  initialize(config: VoiceConfig): Promise<void>;
  setDomainContext(context: DomainContext): void;
  setAdaptationEnabled(enabled: boolean): void;
  transcribe(audio: Float32Array, sampleRate: number): Promise<TranscriptResult>;
  synthesize(text: string, options?: VoiceOptions): Promise<AudioResult>;
  cancel(): void;
  getTelemetry(): EngineTelemetry;
  dispose(): Promise<void>;
}

export interface AgentAdapter {
  sendMessage(input: { sessionId: string; message: string; language?: FieldLanguage }): Promise<{
    response: string;
    sessionId: string;
    matchedScenarioId?: string;
  }>;
}
