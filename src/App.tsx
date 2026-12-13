import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic, Square, Volume2, Upload, ShieldCheck, WifiOff,
  CheckCircle2, RotateCcw, Download
} from 'lucide-react';
import { SolVoiceEngine } from './engine/voiceEngine';
import { LocalSolarMockAgent } from './engine/mockAgent';
import { BrowserAudioController } from './engine/audioUtils';
import { DEFAULT_PRONUNCIATION, normalizeForSpeech } from './engine/normalizer';
import { AudioResult, DomainCategory, FieldLanguage, TranscriptResult } from './engine/types';

type Tab = 'asr' | 'tts' | 'agent' | 'benchmark';

const TTS_PRESETS = [
  { id: 'T01', domain: 'solar' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'Site PV-1024 generated 125.4 kWh yesterday, against an expected 140 kWh.' },
  { id: 'T03', domain: 'electrical' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'MPPT 2: string 1 = 650 V DC; string 2 = 320 V DC.' },
  { id: 'T04', domain: 'battery' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'SOC is 85%. The grid meter reads -2.5 kW; the sign convention is not confirmed.' },
  { id: 'T05', domain: 'electrical' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'Alarm 039: insulation fault. Do not restart until a qualified technician clears the fault.' },
  { id: 'T06', domain: 'battery' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: 'BESS-07 has 50 kWh of storage and is charging at 5 kW.' },
  { id: 'T07', domain: 'billing' as DomainCategory, lang: 'en-IN' as FieldLanguage, text: '**Invoice:** INR 12,500. Discount: 15%, not 50%.' },
  { id: 'T08 (ML/HI Code-Switch)', domain: 'electrical' as DomainCategory, lang: 'ml-IN' as FieldLanguage, text: 'സൈറ്റ് PV-1024: ഇൻവെർട്ടർ മൂന്ന് reports അലാം 039 (125.4 kWh).' },
];

export default function App() {
  const engineRef = useRef<SolVoiceEngine | null>(null);
  const audioCtrlRef = useRef<BrowserAudioController>(new BrowserAudioController());
  const agentRef = useRef<LocalSolarMockAgent>(new LocalSolarMockAgent());

  const [tab, setTab] = useState<Tab>('asr');
  const [engineReady, setEngineReady] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('Click "Initialize Offline Models" to cache Whisper & Kokoro locally');
  const [domain, setDomain] = useState<DomainCategory>('solar');
  const [language, setLanguage] = useState<FieldLanguage>('en-IN');
  const [adaptationEnabled, setAdaptationEnabled] = useState(true);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [externalRequestsCount, setExternalRequestsCount] = useState(0);

  const [isRecording, setIsRecording] = useState(false);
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
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'assistant'; text: string; spoken?: string }>>([]);

  const liveSpokenPreview = useMemo(
    () => normalizeForSpeech(ttsInput, domain, DEFAULT_PRONUNCIATION, language),
    [ttsInput, domain, language]
  );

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
    try {
      const engine = new SolVoiceEngine();
      setLoadingMsg('Loading offline ASR (Whisper) & TTS (Kokoro-82M) weights...');
      await engine.initialize({
        domainContext: { domain, language, protectedTerms: [] },
        enableDomainAdaptation: adaptationEnabled,
        enableVad: true,
        onProgress: ({ stage, progress, file }) => {
          setLoadingMsg(`Caching ${stage.toUpperCase()} model (${progress}%)${file ? ` — ${file}` : ''}`);
        },
      });
      engineRef.current = engine;
      setEngineReady(true);
      setExternalRequestsCount(0);
      setLoadingMsg('Offline models ready (0 network bytes required for inference).');
    } catch (err: any) {
      setLoadingMsg(`Initialization error: ${err?.message || String(err)}`);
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
    setChatHistory((prev) => [...prev, { role: 'user', text: userMsg }, { role: 'assistant', text: reply.response, spoken }]);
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

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', background: '#090d16', color: '#f1f5f9', minHeight: '100vh', padding: '20px' }}>
      <div style={{ maxWidth: 1040, margin: '0 auto' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #1e293b', paddingBottom: 16, marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, color: '#38bdf8' }}>SolVoice Edge — Offline Field Voice Interface</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>100% Local WASM Inference • Whisper ASR + Bilingual Field ITN/Normalizer + Kokoro-82M TTS</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span style={{ padding: '6px 12px', borderRadius: 20, fontSize: 12, background: isOnline ? '#1e293b' : '#064e3b', color: isOnline ? '#fbbf24' : '#34d399', display: 'flex', alignItems: 'center', gap: 6 }}>
              <WifiOff size={14} /> {isOnline ? 'Online (Turn off Wi-Fi to verify)' : 'Offline Mode Verified'}
            </span>
            <span style={{ padding: '6px 12px', borderRadius: 20, fontSize: 12, background: '#0f172a', border: '1px solid #334155', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={14} /> External Calls: {externalRequestsCount}
            </span>
          </div>
        </header>

        <div style={{ background: '#111827', border: '1px solid #1f2937', borderRadius: 10, padding: 14, marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ fontSize: 13, color: '#cbd5e1' }}>
            <strong>Status:</strong> {loadingMsg}
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={language} onChange={(e) => setLanguage(e.target.value as FieldLanguage)} style={{ background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '6px 10px' }}>
              <option value="en-IN">Lang: English (India)</option>
              <option value="ml-IN">Lang: Malayalam + EN (Code-Switch)</option>
              <option value="hi-IN">Lang: Hindi + EN (Code-Switch)</option>
              <option value="ta-IN">Lang: Tamil + EN (Code-Switch)</option>
            </select>
            <select value={domain} onChange={(e) => setDomain(e.target.value as DomainCategory)} style={{ background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '6px 10px' }}>
              <option value="solar">Domain: Solar</option>
              <option value="battery">Domain: Battery (BESS)</option>
              <option value="electrical">Domain: Electrical</option>
              <option value="service">Domain: Service</option>
              <option value="billing">Domain: Billing</option>
              <option value="general">Domain: General (No Bias)</option>
            </select>
            <button
              onClick={handleInitModels}
              disabled={engineReady}
              style={{ background: engineReady ? '#059669' : '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', fontWeight: 600, cursor: engineReady ? 'default' : 'pointer' }}
            >
              {engineReady ? 'Models Loaded Offline' : 'Initialize Offline Models'}
            </button>
          </div>
        </div>

        <nav style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
          {[
            { id: 'asr', label: '1. ASR Playground' },
            { id: 'tts', label: '2. TTS Playground' },
            { id: 'agent', label: '3. Push-to-Talk Agent (M01–M03)' },
            { id: 'benchmark', label: '4. Live Benchmarks & Manifest' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as Tab)}
              style={{
                padding: '10px 16px',
                borderRadius: 8,
                border: '1px solid',
                borderColor: tab === t.id ? '#38bdf8' : '#1e293b',
                background: tab === t.id ? '#0c4a6e' : '#111827',
                color: '#f8fafc',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {tab === 'asr' && (
          <section style={{ background: '#111827', padding: 20, borderRadius: 12, border: '1px solid #1f2937' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Offline Speech Recognition (Whisper + Bilingual Field ITN)</h2>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={adaptationEnabled} onChange={(e) => setAdaptationEnabled(e.target.checked)} />
                Enable Domain Prompting & Technical ITN (A/B Comparison)
              </label>
            </div>

            <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
              <button
                onClick={() => handleToggleRecord('asr')}
                disabled={!engineReady || isTranscribing}
                style={{ background: isRecording ? '#dc2626' : '#2563eb', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                {isRecording ? <><Square size={16} /> Stop Recording</> : <><Mic size={16} /> Record Microphone</>}
              </button>

              <label style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: '10px 16px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <Upload size={16} /> Upload WAV / Audio File
                <input type="file" accept="audio/*" onChange={handleWavUpload} disabled={!engineReady} style={{ display: 'none' }} />
              </label>
            </div>

            {isTranscribing && <p style={{ color: '#38bdf8' }}>Running local offline ASR inference...</p>}

            {asrResult && (
              <div style={{ display: 'grid', gap: 14 }}>
                <div style={{ display: 'flex', gap: 16, fontSize: 13, color: '#94a3b8', flexWrap: 'wrap' }}>
                  <span>Audio: <strong>{asrResult.audioDurationMs} ms</strong></span>
                  <span>Latency: <strong>{asrResult.latencyMs} ms</strong></span>
                  <span>RTF: <strong>{asrResult.realTimeFactor}x</strong></span>
                  <span>Profile: <strong>{asrResult.language}</strong></span>
                  <span>VAD Gate: <strong>{asrResult.isSilenceOrNoise ? 'Silence/Noise Filtered' : 'Speech Detected'}</strong></span>
                </div>

                <div style={{ background: '#0f172a', padding: 12, borderRadius: 8, border: '1px solid #1e293b' }}>
                  <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>RAW BASELINE ASR OUTPUT (Unmodified)</div>
                  <div style={{ fontFamily: 'monospace', fontSize: 14 }}>{asrResult.rawText || '(silence / no speech)'}</div>
                </div>

                <div style={{ background: '#0f172a', padding: 12, borderRadius: 8, border: '1px solid #0284c7' }}>
                  <div style={{ fontSize: 12, color: '#38bdf8', marginBottom: 4 }}>DOMAIN-ADAPTED + ITN TRANSCRIPT (Editable Confirmation)</div>
                  <textarea
                    rows={3}
                    value={editableTranscript}
                    onChange={(e) => setEditableTranscript(e.target.value)}
                    style={{ width: '100%', background: '#020617', color: '#f8fafc', border: '1px solid #334155', borderRadius: 6, padding: 8, fontSize: 15 }}
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {tab === 'tts' && (
          <section style={{ background: '#111827', padding: 20, borderRadius: 12, border: '1px solid #1f2937' }}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>Offline Technical Normalization & Speech Synthesis</h2>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {TTS_PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => { setDomain(p.domain); setLanguage(p.lang); setTtsInput(p.text); }}
                  style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '5px 10px', fontSize: 12, cursor: 'pointer' }}
                >
                  Load {p.id} ({p.domain})
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={ttsInput}
              onChange={(e) => setTtsInput(e.target.value)}
              placeholder="Enter arbitrary technical, bilingual code-switched, or general English text..."
              style={{ width: '100%', background: '#020617', color: '#f8fafc', border: '1px solid #334155', borderRadius: 8, padding: 10, fontSize: 15, marginBottom: 12 }}
            />

            <div style={{ background: '#0f172a', padding: 12, borderRadius: 8, border: '1px solid #1e293b', marginBottom: 14 }}>
              <div style={{ fontSize: 12, color: '#34d399', marginBottom: 4 }}>NORMALIZED SPOKEN TEXT (Live Preview — Longest Unit First, IDs & Native Terms Normalized)</div>
              <div style={{ fontSize: 14, color: '#e2e8f0' }}>{liveSpokenPreview}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} style={{ background: '#1e293b', color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '8px 10px' }}>
                <option value="af_heart">Voice: af_heart (Natural Female)</option>
                <option value="bf_emma">Voice: bf_emma (British Female)</option>
                <option value="bm_george">Voice: bm_george (British Male)</option>
                <option value="am_adam">Voice: am_adam (American Male)</option>
              </select>

              <label style={{ fontSize: 13 }}>
                Speed: {speed.toFixed(1)}x
                <input type="range" min="0.8" max="1.3" step="0.1" value={speed} onChange={(e) => setSpeed(parseFloat(e.target.value))} style={{ marginLeft: 8 }} />
              </label>

              <button
                onClick={() => handleSynthesize()}
                disabled={!engineReady || isSynthesizing}
                style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                <Volume2 size={16} /> {isSynthesizing ? 'Synthesizing...' : 'Generate & Play Offline'}
              </button>

              {(isPlaying || isSynthesizing) && (
                <button onClick={handleCancelAudio} style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 14px', fontWeight: 600, cursor: 'pointer' }}>
                  Stop / Cancel
                </button>
              )}
            </div>

            {ttsResult && (
              <div style={{ marginTop: 14, fontSize: 13, color: '#94a3b8', display: 'flex', gap: 16 }}>
                <span>Time to First Audio: <strong>{ttsResult.timeToFirstAudioMs} ms</strong></span>
                <span>Total Synthesis: <strong>{ttsResult.totalSynthesisMs} ms</strong></span>
                <span>Audio Duration: <strong>{ttsResult.durationMs} ms</strong></span>
              </div>
            )}
          </section>
        )}

        {tab === 'agent' && (
          <section style={{ background: '#111827', padding: 20, borderRadius: 12, border: '1px solid #1f2937' }}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>Push-to-Talk Field Assistant (Scenarios M01–M03 + Bilingual Input)</h2>
            <p style={{ fontSize: 13, color: '#94a3b8' }}>Try English or code-switched queries: <em>"What was yesterday's generation?"</em>, <em>"ഇൻവെർട്ടർ മൂന്ന് alarm എന്താണ്?"</em>, or <em>"What is the battery state of charge?"</em></p>

            <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
              <button
                onClick={() => handleToggleRecord('agent')}
                disabled={!engineReady}
                style={{ background: isRecording ? '#dc2626' : '#2563eb', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 16px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              >
                {isRecording ? <><Square size={16} /> Stop & Transcribe</> : <><Mic size={16} /> Push to Talk</>}
              </button>
              <button onClick={() => setChatHistory([])} style={{ background: '#1e293b', color: '#cbd5e1', border: '1px solid #334155', borderRadius: 8, padding: '10px 14px', cursor: 'pointer' }}>
                <RotateCcw size={14} /> Clear
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <input
                value={agentTranscript}
                onChange={(e) => setAgentTranscript(e.target.value)}
                placeholder="Confirm or edit recognized technician query before sending..."
                style={{ flex: 1, background: '#020617', color: '#fff', border: '1px solid #334155', borderRadius: 8, padding: '10px 12px' }}
              />
              <button onClick={handleSendToAgent} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <CheckCircle2 size={16} /> Confirm & Ask
              </button>
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              {chatHistory.map((m, idx) => (
                <div key={idx} style={{ background: m.role === 'user' ? '#1e293b' : '#0f172a', padding: 12, borderRadius: 8, borderLeft: `4px solid ${m.role === 'user' ? '#38bdf8' : '#34d399'}` }}>
                  <div style={{ fontSize: 11, textTransform: 'uppercase', color: '#94a3b8' }}>{m.role}</div>
                  <div style={{ fontSize: 15, marginTop: 2 }}>{m.text}</div>
                  {m.spoken && <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>Spoken form: "{m.spoken}"</div>}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'benchmark' && (
          <section style={{ background: '#111827', padding: 20, borderRadius: 12, border: '1px solid #1f2937' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Live Resource Telemetry & Offline Proof</h2>
              <button onClick={exportEvaluationJson} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 14px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <Download size={16} /> Export Live Telemetry JSON
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div style={{ background: '#0f172a', padding: 14, borderRadius: 8 }}>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>Cold Start Time</div>
                <div style={{ fontSize: 22, fontWeight: 700, color: '#38bdf8' }}>{telemetry?.coldStartMs ?? 0} ms</div>
              </div>
              <div style={{ background: '#0f172a', padding: 14, borderRadius: 8 }}>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>Last ASR Latency</div>
                <div style={{ fontSize: 22, fontWeight: 700, color: '#34d399' }}>{telemetry?.asrLatenciesMs.slice(-1)[0] ?? 0} ms</div>
              </div>
              <div style={{ background: '#0f172a', padding: 14, borderRadius: 8 }}>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>Last TTS First Audio</div>
                <div style={{ fontSize: 22, fontWeight: 700, color: '#fbbf24' }}>{telemetry?.ttsFirstAudioMs.slice(-1)[0] ?? 0} ms</div>
              </div>
              <div style={{ background: '#0f172a', padding: 14, borderRadius: 8 }}>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>Peak JS Heap Estimate</div>
                <div style={{ fontSize: 22, fontWeight: 700, color: '#c084fc' }}>{telemetry?.estimatedPeakMemoryMb ?? 0} MB</div>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
