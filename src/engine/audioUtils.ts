export class BrowserAudioController {
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private recordedChunks: Float32Array[] = [];
  private currentPlaybackSource: AudioBufferSourceNode | null = null;

  private getContext(): AudioContext {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new AudioContext();
    }
    return this.audioCtx;
  }

  async startRecording(): Promise<void> {
    this.recordedChunks = [];
    const ctx = this.getContext();
    if (ctx.state === 'suspended') await ctx.resume();

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.sourceNode = ctx.createMediaStreamSource(this.mediaStream);
    this.scriptNode = ctx.createScriptProcessor(4096, 1, 1);

    this.scriptNode.onaudioprocess = (e) => {
      const channelData = e.inputBuffer.getChannelData(0);
      this.recordedChunks.push(new Float32Array(channelData));
    };

    this.sourceNode.connect(this.scriptNode);
    this.scriptNode.connect(ctx.destination);
  }

  stopRecording(): { audio: Float32Array; sampleRate: number } {
    const sampleRate = this.audioCtx?.sampleRate ?? 48000;

    if (this.scriptNode) {
      this.scriptNode.disconnect();
      this.scriptNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }

    const totalLen = this.recordedChunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of this.recordedChunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    this.recordedChunks = [];
    return { audio: merged, sampleRate };
  }

  async decodeAudioFile(file: File): Promise<{ audio: Float32Array; sampleRate: number }> {
    const arrayBuffer = await file.arrayBuffer();
    const ctx = this.getContext();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const mono = new Float32Array(audioBuffer.length);
    const numChannels = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < numChannels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < audioBuffer.length; i++) {
        mono[i] += data[i] / numChannels;
      }
    }
    return { audio: mono, sampleRate: audioBuffer.sampleRate };
  }

  async playBuffer(
    samples: Float32Array,
    sampleRate: number,
    onEnded?: () => void
  ): Promise<void> {
    this.stopPlayback();
    if (!samples || samples.length === 0) return;

    const ctx = this.getContext();
    if (ctx.state === 'suspended') await ctx.resume();

    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      if (this.currentPlaybackSource === source) {
        this.currentPlaybackSource = null;
      }
      onEnded?.();
    };

    this.currentPlaybackSource = source;
    source.start();
  }

  stopPlayback(): void {
    if (this.currentPlaybackSource) {
      try {
        this.currentPlaybackSource.stop();
        this.currentPlaybackSource.disconnect();
      } catch {}
      this.currentPlaybackSource = null;
    }
  }
}
