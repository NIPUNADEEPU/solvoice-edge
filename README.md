# SolVoice Edge — Offline AI Voice Interface (SolYield Challenge 2)

100% on-device speech recognition (ASR), deterministic technical text normalization, and neural speech synthesis (TTS) engineered for solar and electrical field technicians.

## Key Engineering Highlights
1. Strictly Offline Inference: Runs entirely inside the browser via WebAssembly/ONNX Runtime Web with Cross-Origin Isolation (COOP/COEP) after initial model caching. Zero external network traffic during inference.
2. Context-Gated Domain ASR + Conservative ITN: Combines RMS/energy VAD gating, domain glossary prompting (solar, battery, electrical, service, billing, general), and reversible Inverse Text Normalization (PV-1024, alarm 039, -2.5 kW, 125.4 kWh) while preserving general speech without overcorrection.
3. Rule-Ordered Technical Text Normalizer: Protects hyphenated identifiers before sign parsing (PV-1024 -> P V one zero two four), preserves leading zeros (alarm 039), expands currencies/dates (INR 12,500, 09:15 AM IST), strips Markdown safely without altering negations (Do not restart), and matches longest units first (kWh before kW).
4. Commercial-Safe Licensing: Uses MIT / Apache-2.0 models and runtimes (whisper-small.en ONNX, Kokoro-82M-v1.0-ONNX, @huggingface/transformers, kokoro-js, lucide-react) with zero GPL dependencies.

## Quickstart
- pnpm install
- pnpm vitest run
- pnpm vite
- Open http://localhost:5173, click Initialize Offline Models, disconnect Wi-Fi/internet, and test all four tabs.
