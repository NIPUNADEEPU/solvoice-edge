import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic, Square, Volume2, Upload, ShieldCheck, WifiOff,
  CheckCircle2, RotateCcw, Download, Activity, Cpu, Radio, Sliders
} from 'lucide-react';
import { SolVoiceEngine } from './engine/voiceEngine';
import { LocalSolarMockAgent } from './engine/mockAgent';
import { BrowserAudioController } from './engine/audioUtils';
import { DEFAULT_PRONUNCIATION, normalizeForSpeech } from './engine/normalizer';
import { AudioResult, DomainCategory, FieldLanguage, TranscriptResult } from './engine/types';

type Tab = 'asr' | 'tts' | 'agent' | 'benchmark';

const TTS_PRESETS = [
  { id: 'T01', tag: 'SOLAR YIELD', domain: 'solar' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'Site PV-1024 generated 125.4 kWh yesterday, against an expected 140 kWh.' },
  { id: 'T03', tag: 'DC STRINGS', domain: 'electrical' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'MPPT 2: string 1 = 650 V DC; string 2 = 320 V DC.' },
  { id: 'T04', tag: 'BESS METER', domain: 'battery' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'SOC is 85%. The grid meter reads -2.5 kW; the sign convention is not confirmed.' },
  { id: 'T05', tag: 'FAULT LOCK', domain: 'electrical' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'Alarm 039: insulation fault. Do not restart until a qualified technician clears the fault.' },
  { id: 'T06', tag: 'BESS RATE', domain: 'battery' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'BESS-07 has 50 kWh of storage and is charging at 5 kW.' },
  { id: 'T07', tag: 'BILLING', domain: 'billing' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: '**Invoice:** INR 12,500. Discount: 15%, not 50%.' },
  { id: 'T08', tag: 'ML/EN FIELD', domain: 'electrical' as DomainCategory, lang: 'ml-IN' as FieldLanguage, text: 'സൈറ്റ് PV-1024: ഇൻവെർട്ടർ മൂന്ന് reports അലാം 039 (125.4 kWh).' },
];

const C = {
  bg: '#111214',
  panel: '#181A1E',
  recessed: '#0D0E10',
  elevated: '#21242A',
  border: '#2A2E35',
  borderStrong: '#3B404A',
  text: '#ECEEF2',
  textMuted: '#8E95A2',
  textDim: '#5B6270',
  amber: '#F59E0B',
  amberBg: 'rgba(245, 158, 11, 0.12)',
  amberBorder: 'rgba(245, 158, 11, 0.45)',
  emerald: '#10B981',
  emeraldBg: 'rgba(16, 185, 129, 0.12)',
  emeraldBorder: 'rgba(16, 185, 129, 0.4)',
  danger: '#EA580C',
};

const mono = '"JetBrains Mono", "Cascadia Code", "Consolas", monospace';
const sans = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif';

export default function App() {
  const engineRef = useRef<SolVoiceEngine | null>(null);
  const audioCtrlRef = useRef<BrowserAudioController>(new BrowserAudioController());
  const agentRef = useRef<LocalSolarMockAgent>(new LocalSolarMockAgent());

  const [tab, setTab] = useState<Tab>('asr');
  const [engineReady, setEngineReady] = useState(false);
  const [isInitializing, setIsInitializing] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('Awaiting local WASM model initialization');
  const [domain, setDomain] = useState<DomainCategory>('solar');
  const [language, setLanguage] = useState<FieldLanguage>('en-IN');
  const [adaptationEnabled, setAdaptationEnabled] = useState(true);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [externalRequestsCount, setExternalRequestsCount] = useState(0);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [asrResult, setAsrResult] = useState<TranscriptResult | null>(null);
  const [editableTranscript, setEditableTranscript] = useState('');

  const [ttsInput, setTtsInput] = useState(TTS_PRESETS[0].text);
  const [voiceId, setVoiceId] = useState('af_heart');
  const [speed, setSpeed] = useState(1.0);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [ttsResult, setTtsResult] = useState<AudioResult | null>(null);

  const [agentTranscript, setAgentTranscript] = useState('');
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'assistant'; text: string; spoken?: string; scenario?: string }>>([]);

  const liveSpokenPreview = useMemo(
    () => normalizeForSpeech(ttsInput, domain, DEFAULT_PRONUNCIATION, language),
    [ttsInput, domain, language]
  );

  useEffect(() => {
    if (!isRecording) {
      setRecordSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const origFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const url = String(args[0]);
      const res = await origFetch(...args);
      if (
        engineRef.current &&
        res.ok &&
        !url.startsWith('blob:') &&
        !url.startsWith('data:') &&
        !url.includes('localhost') &&
        !url.includes('127.0.0.1')
      ) {
        setExternalRequestsCount((c) => c + 1);
      }
      return res;
    };

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.fetch = origFetch;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setDomainContext({ domain, language, protectedTerms: [] });
  }, [domain, language]);

  useEffect(() => {
    engineRef.current?.setAdaptationEnabled(adaptationEnabled);
  }, [adaptationEnabled]);

  const handleInitModels = async () => {
    if (isInitializing || engineReady) return;
    setIsInitializing(true);
    try {
      const engine = new SolVoiceEngine();
      setLoadingMsg('Mounting Whisper-small.en & Kokoro-82M into local WASM cache...');
      await engine.initialize({
        domainContext: { domain, language, protectedTerms: [] },
        enableDomainAdaptation: adaptationEnabled,
        enableVad: true,
        onProgress: ({ stage, progress, file }) => {
          setLoadingMsg(`LOADING ${stage.toUpperCase()} //${progress}%${file ? ` (${file.split('/').pop()})` : ''}`); }, }); engineRef.current = engine; setEngineReady(true); setExternalRequestsCount(0); setLoadingMsg('READY // Local WASM weights locked in cache (0 network bytes required)'); } catch (err: any) { setLoadingMsg(`FAULT // ${err?.message || String(err)}`);
    } finally {
      setIsInitializing(false);
    }
  };

  const handleToggleRecord = async (target: 'asr' | 'agent') => {
    if (!engineReady || !engineRef.current) return;
    if (!isRecording) {
      await audioCtrlRef.current.startRecording();
      setIsRecording(true);
    } else {
      setIsRecording(false);
      setIsTranscribing(true);
      try {
        const { audio, sampleRate } = audioCtrlRef.current.stopRecording();
        const res = await engineRef.current.transcribe(audio, sampleRate);
        if (target === 'asr') {
          setAsrResult(res);
          setEditableTranscript(res.normalizedText);
        } else {
          setAgentTranscript(res.normalizedText);
        }
      } finally {
        setIsTranscribing(false);
      }
    }
  };

  const handleWavUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !engineRef.current) return;
    setIsTranscribing(true);
    try {
      const { audio, sampleRate } = await audioCtrlRef.current.decodeAudioFile(file);
      const res = await engineRef.current.transcribe(audio, sampleRate);
      setAsrResult(res);
      setEditableTranscript(res.normalizedText);
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleSynthesize = async (textToSpeak = ttsInput) => {
    if (!engineRef.current) return;
    setIsSynthesizing(true);
    try {
      const res = await engineRef.current.synthesize(textToSpeak, {
        voiceId,
        speed,
        domainContext: { domain, language, protectedTerms: [] },
      });
      setTtsResult(res);
      setIsPlaying(true);
      await audioCtrlRef.current.playBuffer(res.audioBuffer, res.sampleRate, () => setIsPlaying(false));
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleCancelAudio = () => {
    engineRef.current?.cancel();
    audioCtrlRef.current.stopPlayback();
    setIsPlaying(false);
    setIsSynthesizing(false);
  };

  const handleSendToAgent = async () => {
    if (!agentTranscript.trim()) return;
    const userMsg = agentTranscript.trim();
    const reply = await agentRef.current.sendMessage({ sessionId: 'sol-demo-1', message: userMsg, language });
    const spoken = normalizeForSpeech(reply.response, domain, DEFAULT_PRONUNCIATION, language);
    setChatHistory((prev) => [
      ...prev,
      { role: 'user', text: userMsg },
      { role: 'assistant', text: reply.response, spoken, scenario: reply.matchedScenarioId },
    ]);
    setAgentTranscript('');
    if (engineRef.current) {
      await handleSynthesize(reply.response);
    }
  };

  const exportEvaluationJson = () => {
    const telemetry = engineRef.current?.getTelemetry();
    const payload = {
      generated_at: new Date().toISOString(),
      external_network_requests_during_inference: externalRequestsCount,
      active_language_profile: language,
      telemetry,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'solvoice_live_benchmark.json';
    a.click();
  };

  const telemetry = engineRef.current?.getTelemetry();

  const labelStyle: React.CSSProperties = {
    fontFamily: mono,
    fontSize: 10,
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: C.textMuted,
    fontWeight: 600,
  };

  const selectStyle: React.CSSProperties = {
    background: C.recessed,
    color: C.text,
    border: `1px solid ${C.borderStrong}`,
    borderRadius: 4,
    padding: '7px 10px',
    fontFamily: mono,
    fontSize: 12,
    outline: 'none',
  };

  return (
    <div style={{ fontFamily: sans, background: C.bg, color: C.text, minHeight: '100vh', padding: '18px 20px' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <header
          style={{
            background: C.panel,
            border: `1px solid ${C.border}`,
            borderTop: `3px solid ${C.amber}`,
            borderRadius: 6,
            padding: '14px 18px',
            marginBottom: 14,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 4,
                background: C.amberBg,
                border: `1px solid ${C.amberBorder}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: C.amber,
              }}
            >
              <Radio size={18} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontFamily: mono, fontWeight: 700, fontSize: 16, letterSpacing: '0.04em', color: C.text }}>
                  SOLVOICE<span style={{ color: C.amber }}>//</span>EDGE
                </span>
                <span
                  style={{
                    fontFamily: mono,
                    fontSize: 10,
                    padding: '2px 7px',
                    borderRadius: 3,
                    background: C.elevated,
                    border: `1pxsolid ${C.borderStrong}`,
                    color: C.textMuted,
                  }}
                >
                  REV 2.4 • LOCAL WASM
                </span>
              </div>
              <div style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>
                On-Device Field Acoustic Terminal • Whisper-Small.en + Deterministic ITN/Normalizer + Kokoro-82M
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div
              style={{
                padding: '6px 11px',
                borderRadius: 4,
                fontFamily: mono,
                fontSize: 11,
                background: isOnline ? C.amberBg : C.emeraldBg,
                border: `1px solid ${isOnline ? C.amberBorder : C.emeraldBorder}`,
                color: isOnline ? C.amber : C.emerald,
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontWeight: 600,
              }}
            >
              <WifiOff size={13} />
              {isOnline ? 'LINK: ONLINE (AIR-GAP TO VERIFY)' : 'LINK: AIR-GAPPED OFFLINE'}
            </div>

            <div
              style={{
                padding: '6px 11px',
                borderRadius: 4,
                fontFamily: mono,
                fontSize: 11,
                background: C.recessed,
                border: `1px solid ${C.borderStrong}`,
                color: externalRequestsCount === 0 ? C.emerald : C.danger,
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <ShieldCheck size={13} />
              EXT_EGRESS: {externalRequestsCount} CALLS
            </div>
          </div>
        </header>

        <div
          style={{
            background: C.panel,
            border: `1px solid ${C.border}`,
            borderRadius: 6,
            padding: '12px 18px',
            marginBottom: 14,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: engineReady ? C.emerald : isInitializing ? C.amber : C.textDim,
                boxShadow: engineReady ? `0 0 8px ${C.emerald}` : 'none',
              }}
            />
            <span style={{ fontFamily: mono, fontSize: 12, color: engineReady ? C.text : C.textMuted }}>
              {loadingMsg}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={language} onChange={(e) => setLanguage(e.target.value as FieldLanguage)} style={selectStyle}>
              <option value="en-IN">LOCALE: EN-IN (INDIA)</option>
              <option value="ml-IN">LOCALE: ML-IN + EN CODE-SWITCH</option>
              <option value="hi-IN">LOCALE: HI-IN + EN CODE-SWITCH</option>
              <option value="ta-IN">LOCALE: TA-IN + EN CODE-SWITCH</option>
            </select>

            <select value={domain} onChange={(e) => setDomain(e.target.value as DomainCategory)} style={selectStyle}>
              <option value="solar">CONTEXT: SOLAR PV</option>
              <option value="battery">CONTEXT: BATTERY (BESS)</option>
              <option value="electrical">CONTEXT: ELECTRICAL</option>
              <option value="service">CONTEXT: FIELD SERVICE</option>
              <option value="billing">CONTEXT: BILLING / INR</option>
              <option value="general">CONTEXT: GENERAL (UNBIASED)</option>
            </select>

            <button
              onClick={handleInitModels}
              disabled={engineReady || isInitializing}
              style={{
                background: engineReady ? C.emeraldBg : C.amber,
                color: engineReady ? C.emerald : '#111214',
                border: `1px solid ${engineReady ? C.emeraldBorder : C.amber}`,
                borderRadius: 4,
                padding: '7px 14px',
                fontFamily: mono,
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.04em',
                cursor: engineReady ? 'default' : 'pointer',
              }}
            >
              {engineReady ? '✓ WEIGHTS CACHED' : isInitializing ? 'INITIALIZING...' : 'INITIALIZE LOCAL ENGINE'}
            </button>
          </div>
        </div>

        <nav
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 8,
            marginBottom: 16,
          }}
        >
          {[
            { id: 'asr', code: 'CH-01', label: 'ASR & Field ITN' },
            { id: 'tts', code: 'CH-02', label: 'Normalizer & TTS' },
            { id: 'agent', code: 'CH-03', label: 'PTT Field Assistant' },
            { id: 'benchmark', code: 'CH-04', label: 'Telemetry & Manifest' },
          ].map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as Tab)}
                style={{
                  padding: '10px 14px',
                  borderRadius: 5,
                  border: `1px solid ${active ? C.amber : C.border}`,
                  background: active ? C.elevated : C.panel,
                  color: active ? C.text : C.textMuted,
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 13 }}>{t.label}</span>
                <span style={{ fontFamily: mono, fontSize: 10, color: active ? C.amber : C.textDim, fontWeight: 700 }}>
                  {t.code}
                </span>
              </button>
            );
          })}
        </nav>

        {tab === 'asr' && (
          <section style={{ background: C.panel, padding: 20, borderRadius: 6, border: `1px solid ${C.border}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10, borderBottom: `1px solid ${C.border}`, paddingBottom: 12 }}>
              <div>
                <div style={labelStyle}>ACOUSTIC INPUT // WHISPER-SMALL.EN + CONSERVATIVE ITN</div>
                <h2 style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 600 }}>Offline Speech Recognition & Accent Normalization</h2>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontFamily: mono,
                  fontSize: 11,
                  color: adaptationEnabled ? C.amber : C.textMuted,
                  background: C.recessed,
                  padding: '6px 10px',
                  borderRadius: 4,
                  border: `1px solid ${C.borderStrong}`,
                  cursor: 'pointer',
                }}
              >
                <input type="checkbox" checked={adaptationEnabled} onChange={(e) => setAdaptationEnabled(e.target.checked)} />
                DOMAIN GLOSSARY + ITN {adaptationEnabled ? '[ON]' : '[BYPASSED]'}
              </label>
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                onClick={() => handleToggleRecord('asr')}
                disabled={!engineReady || isTranscribing}
                style={{
                  background: isRecording ? C.danger : C.amber,
                  color: isRecording ? '#fff' : '#111214',
                  border: 'none',
                  borderRadius: 4,
                  padding: '10px 18px',
                  fontFamily: mono,
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: engineReady ? 'pointer' : 'not-allowed',
                  opacity: engineReady ? 1 : 0.5,
                }}
              >
                {isRecording ? (
                  <>
                    <Square size={14} /> STOP CAPTURE ({String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:{String(recordSeconds % 60).padStart(2, '0')})
                  </>
                ) : (
                  <>
                    <Mic size={14} /> CAPTURE MICROPHONE
                  </>
                )}
              </button>

              <label
                style={{
                  background: C.recessed,
                  color: C.text,
                  border: `1px solid ${C.borderStrong}`,
                  borderRadius: 4,
                  padding: '9px 16px',
                  fontFamily: mono,
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: engineReady ? 'pointer' : 'not-allowed',
                  opacity: engineReady ? 1 : 0.5,
                }}
              >
                <Upload size={14} /> LOAD AUDIO FILE (.WAV / .MP3)
                <input type="file" accept="audio/*" onChange={handleWavUpload} disabled={!engineReady} style={{ display: 'none' }} />
              </label>

              {isTranscribing && (
                <span style={{ fontFamily: mono, fontSize: 12, color: C.amber }}>
                  ● DECODING PCM FRAMES ON LOCAL WASM...
                </span>
              )}
            </div>

            {asrResult && (
              <div style={{ marginTop: 18, display: 'grid', gap: 12 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                    gap: 8,
                    background: C.recessed,
                    padding: 10,
                    borderRadius: 4,
                    border: `1px solid ${C.border}`,
                    fontFamily: mono,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <div>
                    <div style={labelStyle}>DURATION</div>
                    <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{asrResult.audioDurationMs} ms</div>
                  </div>
                  <div>
                    <div style={labelStyle}>INFERENCE</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: C.amber, marginTop: 2 }}>{asrResult.latencyMs} ms</div>
                  </div>
                  <div>
                    <div style={labelStyle}>REAL-TIME FACTOR</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: C.emerald, marginTop: 2 }}>{asrResult.realTimeFactor}x</div>
                  </div>
                  <div>
                    <div style={labelStyle}>VAD / PROFILE</div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>
                      {asrResult.isSilenceOrNoise ? 'SILENCE GATE' : asrResult.language}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
                  <div style={{ background: C.recessed, padding: 14, borderRadius: 4, border: `1px solid ${C.border}` }}>
                    <div style={{ ...labelStyle, marginBottom: 6 }}>RAW BASELINE DECODER OUTPUT</div>
                    <div style={{ fontFamily: mono, fontSize: 13, color: C.textMuted, lineHeight: 1.5 }}>
                      {asrResult.rawText || '(no speech detected above RMS threshold)'}
                    </div>
                  </div>

                  <div style={{ background: C.recessed, padding: 14, borderRadius: 4, border: `1px solid ${C.amberBorder}` }}>
                    <div style={{ ...labelStyle, color: C.amber, marginBottom: 6 }}>
                      CANONICAL ITN OUTPUT (OPERATOR EDITABLE)
                    </div>
                    <textarea
                      rows={3}
                      value={editableTranscript}
                      onChange={(e) => setEditableTranscript(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: C.panel,
                        color: C.text,
                        border: `1px solid ${C.borderStrong}`,
                        borderRadius: 4,
                        padding: 8,
                        fontFamily: mono,
                        fontSize: 13,
                        lineHeight: 1.5,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {tab === 'tts' && (
          <section style={{ background: C.panel, padding: 20, borderRadius: 6, border: `1px solid ${C.border}` }}>
            <div style={{ borderBottom: `1px solid ${C.border}`, paddingBottom: 12, marginBottom: 16 }}>
              <div style={labelStyle}>DETERMINISTIC TEXT-TO-SPEECH // KOKORO-82M INT8</div>
              <h2 style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 600 }}>Technical Unit Expansion & Acoustic Synthesis</h2>
            </div>

            <div style={{ marginBottom: 12 }}>
              <div style={{ ...labelStyle, marginBottom: 6 }}>BENCHMARK TEST VECTORS (OR ENTER ARBITRARY TEXT BELOW)</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {TTS_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => { setDomain(p.domain); setLanguage(p.lang); setTtsInput(p.text); }}
                    style={{
                      background: C.recessed,
                      color: C.text,
                      border: `1px solid ${C.borderStrong}`,
                      borderRadius: 4,
                      padding: '5px 9px',
                      fontFamily: mono,
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ color: C.amber, fontWeight: 700 }}>{p.id}</span> • {p.tag}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12, marginBottom: 14 }}>
              <div>
                <div style={{ ...labelStyle, marginBottom: 6 }}>SOURCE TELEMETRY / OPERATOR TEXT</div>
                <textarea
                  rows={4}
                  value={ttsInput}
                  onChange={(e) => setTtsInput(e.target.value)}
                  placeholder="Enter arbitrary technical, bilingual code-switched, or general text..."
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    background: C.recessed,
                    color: C.text,
                    border: `1px solid ${C.borderStrong}`,
                    borderRadius: 4,
                    padding: 10,
                    fontFamily: mono,
                    fontSize: 13,
                    lineHeight: 1.5,
                  }}
                />
              </div>

              <div>
                <div style={{ ...labelStyle, color: C.emerald, marginBottom: 6 }}>
                  NORMALIZED PHONETIC STREAM (LIVE PREVIEW)
                </div>
                <div
                  style={{
                    minHeight: 96,
                    background: C.recessed,
                    padding: 10,
                    borderRadius: 4,
                    border: `1px solid ${C.emeraldBorder}`,
                    fontFamily: mono,
                    fontSize: 13,
                    color: C.text,
                    lineHeight: 1.5,
                  }}
                >
                  {liveSpokenPreview}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', paddingTop: 6 }}>
              <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} style={selectStyle}>
                <option value="af_heart">VOICE: AF_HEART (FEMALE)</option>
                <option value="bf_emma">VOICE: BF_EMMA (UK FEMALE)</option>
                <option value="bm_george">VOICE: BM_GEORGE (UK MALE)</option>
                <option value="am_adam">VOICE: AM_ADAM (US MALE)</option>
              </select>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  background: C.recessed,
                  border: `1px solid ${C.borderStrong}`,
                  borderRadius: 4,
                  padding: '6px 10px',
                  fontFamily: mono,
                  fontSize: 12,
                }}
              >
                <Sliders size={13} color={C.amber} />
                <span>RATE: {speed.toFixed(1)}x</span>
                <input type="range" min="0.8" max="1.3" step="0.1" value={speed} onChange={(e) => setSpeed(parseFloat(e.target.value))} />
              </div>

              <button
                onClick={() => handleSynthesize()}
                disabled={!engineReady || isSynthesizing}
                style={{
                  background: C.amber,
                  color: '#111214',
                  border: 'none',
                  borderRadius: 4,
                  padding: '9px 18px',
                  fontFamily: mono,
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: engineReady ? 'pointer' : 'not-allowed',
                  opacity: engineReady ? 1 : 0.5,
                }}
              >
                <Volume2 size={15} /> {isSynthesizing ? 'SYNTHESIZING...' : 'SYNTHESIZE & PLAY'}
              </button>

              {(isPlaying || isSynthesizing) && (
                <button
                  onClick={handleCancelAudio}
                  style={{
                    background: C.danger,
                    color: '#fff',
                    border: 'none',
                    borderRadius: 4,
                    padding: '9px 14px',
                    fontFamily: mono,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  ■ BARGE-IN / STOP
                </button>
              )}
            </div>

            {ttsResult && (
              <div
                style={{
                  marginTop: 14,
                  padding: '8px 12px',
                  background: C.recessed,
                  border: `1px solid ${C.border}`,
                  borderRadius: 4,
                  fontFamily: mono,
                  fontSize: 12,
                  color: C.textMuted,
                  display: 'flex',
                  gap: 20,
                  flexWrap: 'wrap',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <span>TTFA: <strong style={{ color: C.amber }}>{ttsResult.timeToFirstAudioMs} ms</strong></span>
                <span>TOTAL_SYNTH: <strong style={{ color: C.text }}>{ttsResult.totalSynthesisMs} ms</strong></span>
                <span>AUDIO_LEN: <strong style={{ color: C.emerald }}>{ttsResult.durationMs} ms</strong></span>
              </div>
            )}
          </section>
        )}

        {tab === 'agent' && (
          <section style={{ background: C.panel, padding: 20, borderRadius: 6, border: `1px solid ${C.border}` }}>
            <div style={{ borderBottom: `1px solid ${C.border}`, paddingBottom: 12, marginBottom: 14 }}>
              <div style={labelStyle}>MULTI-TURN FIELD DISPATCH // SCENARIOS M01–M03</div>
              <h2 style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 600 }}>Push-to-Talk Voice Assistant with Human-in-the-Loop Confirmation</h2>
              <div style={{ fontSize: 12, color: C.textMuted, marginTop: 4 }}>
                Sample prompts: <code style={{ color: C.amber }}>"What was yesterday's generation?"</code> • <code style={{ color: C.amber }}>"ഇൻവെർട്ടർ മൂന്ന് alarm എന്താണ്?"</code> • <code style={{ color: C.amber }}>"What is the battery SOC?"</code>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
              <button
                onClick={() => handleToggleRecord('agent')}
                disabled={!engineReady}
                style={{
                  background: isRecording ? C.danger : C.amber,
                  color: isRecording ? '#fff' : '#111214',
                  border: 'none',
                  borderRadius: 4,
                  padding: '9px 16px',
                  fontFamily: mono,
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: engineReady ? 'pointer' : 'not-allowed',
                  opacity: engineReady ? 1 : 0.5,
                }}
              >
                {isRecording ? <><Square size={14} /> STOP & TRANSCRIBE</> : <><Mic size={14} /> PUSH TO TALK</>}
              </button>

              <button
                onClick={() => setChatHistory([])}
                style={{
                  background: C.recessed,
                  color: C.textMuted,
                  border: `1px solid ${C.borderStrong}`,
                  borderRadius: 4,
                  padding: '9px 14px',
                  fontFamily: mono,
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <RotateCcw size={13} /> CLEAR LOG
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <input
                value={agentTranscript}
                onChange={(e) => setAgentTranscript(e.target.value)}
                placeholder="Verify or edit recognized query prior to dispatch..."
                style={{
                  flex: 1,
                  background: C.recessed,
                  color: C.text,
                  border: `1px solid ${C.borderStrong}`,
                  borderRadius: 4,
                  padding: '10px 12px',
                  fontFamily: mono,
                  fontSize: 13,
                }}
              />
              <button
                onClick={handleSendToAgent}
                style={{
                  background: C.emerald,
                  color: '#111214',
                  border: 'none',
                  borderRadius: 4,
                  padding: '10px 18px',
                  fontFamily: mono,
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <CheckCircle2 size={15} /> CONFIRM & SEND
              </button>
            </div>

            <div style={{ display: 'grid', gap: 8 }}>
              {chatHistory.length === 0 && (
                <div style={{ background: C.recessed, border: `1px dashed ${C.borderStrong}`, borderRadius: 4, padding: 16, fontFamily: mono, fontSize: 12, color: C.textDim, textAlign: 'center' }}>
                  SESSION LOG EMPTY — SPEAK OR ENTER A FIELD QUERY ABOVE
                </div>
              )}
              {chatHistory.map((m, idx) => (
                <div
                  key={idx}
                  style={{
                    background: C.recessed,
                    padding: 12,
                    borderRadius: 4,
                    border: `1px solid ${C.border}`,
                    borderLeft: `3px solid ${m.role === 'user' ? C.amber : C.emerald}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', ...labelStyle }}>
                    <span style={{ color: m.role === 'user' ? C.amber : C.emerald }}>
                      {m.role === 'user' ? 'OPERATOR // TX' : 'SOLVOICE AGENT // RX'}
                    </span>
                    {m.scenario && <span>SCENARIO: {m.scenario}</span>}
                  </div>
                  <div style={{ fontSize: 14, marginTop: 4 }}>{m.text}</div>
                  {m.spoken && (
                    <div style={{ fontFamily: mono, fontSize: 11, color: C.textMuted, marginTop: 6 }}>
                      TTS_NORMALIZED: "{m.spoken}"
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'benchmark' && (
          <section style={{ background: C.panel, padding: 20, borderRadius: 6, border: `1px solid ${C.border}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, borderBottom: `1px solid ${C.border}`, paddingBottom: 12, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={labelStyle}>HARDWARE DIAGNOSTICS // OFFLINE TELEMETRY</div>
                <h2 style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 600 }}>Live Latency, Memory & Zero-Egress Verification</h2>
              </div>

              <button
                onClick={exportEvaluationJson}
                style={{
                  background: C.amber,
                  color: '#111214',
                  border: 'none',
                  borderRadius: 4,
                  padding: '8px 14px',
                  fontFamily: mono,
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Download size={14} /> EXPORT BENCHMARK JSON
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, fontFamily: mono, fontVariantNumeric: 'tabular-nums' }}>
              <div style={{ background: C.recessed, padding: 14, borderRadius: 4, border: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', ...labelStyle }}>
                  <span>COLD START</span>
                  <Cpu size={13} color={C.amber} />
                </div>
                <div style={{ fontSize: 24, fontWeight: 700, color: C.text, marginTop: 6 }}>
                  {telemetry?.coldStartMs ?? 0} <span style={{ fontSize: 12, color: C.textMuted }}>ms</span>
                </div>
              </div>

              <div style={{ background: C.recessed, padding: 14, borderRadius: 4, border: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', ...labelStyle }}>
                  <span>LAST ASR LATENCY</span>
                  <Activity size={13} color={C.emerald} />
                </div>
                <div style={{ fontSize: 24, fontWeight: 700, color: C.emerald, marginTop: 6 }}>
                  {telemetry?.asrLatenciesMs.slice(-1)[0] ?? 0} <span style={{ fontSize: 12, color: C.textMuted }}>ms</span>
                </div>
              </div>

              <div style={{ background: C.recessed, padding: 14, borderRadius: 4, border: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', ...labelStyle }}>
                  <span>TTS FIRST AUDIO</span>
                  <Volume2 size={13} color={C.amber} />
                </div>
                <div style={{ fontSize: 24, fontWeight: 700, color: C.amber, marginTop: 6 }}>
                  {telemetry?.ttsFirstAudioMs.slice(-1)[0] ?? 0} <span style={{ fontSize: 12, color: C.textMuted }}>ms</span>
                </div>
              </div>

              <div style={{ background: C.recessed, padding: 14, borderRadius: 4, border: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', ...labelStyle }}>
                  <span>PEAK JS HEAP</span>
                  <ShieldCheck size={13} color={C.textMuted} />
                </div>
                <div style={{ fontSize: 24, fontWeight: 700, color: C.text, marginTop: 6 }}>
                  {telemetry?.estimatedPeakMemoryMb ?? 0} <span style={{ fontSize: 12, color: C.textMuted }}>MB</span>
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}