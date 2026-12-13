# Mobile Architecture & React Native / Expo / Hermes Integration Path

## 1. Separation of Portable Logic vs. Runtime Shell
- **`src/engine/` (100% Portable TypeScript):** Contains `VoiceEngine`, `AgentAdapter`, `normalizeForSpeech`, and `applyConservativeITN`. Zero DOM, `window`, or WebAudio imports.
- **`src/engine/audioUtils.ts` (Platform Audio Bridge):** Isolates browser `AudioContext` / `MediaStream` capture and playback. In React Native, this single adapter swaps to `react-native-audio-api` or Expo AV / `expo-audio` PCM buffers (`Float32Array`).

## 2. Native Android & iOS Binding Strategy (Expo Development Build + Hermes)
1. **ASR Binding (`whisper.rn` + GGML Q5_1):**
   - Install `whisper.rn` with an Expo Config Plugin (`npx expo prebuild`).
   - Direct JSI C++ bindings expose `initWhisper()` and `transcribeRealtime()` directly to the **Hermes** JS engine without base64 bridge serialization overhead.
2. **TTS Binding (`onnxruntime-react-native` + Kokoro-82M INT8):**
   - Load `Kokoro-82M-v1.0-ONNX` (`q8`) via `onnxruntime-react-native` using NNAPI (Android) and CoreML (iOS) execution providers.
   - Reuse the exact TypeScript `normalizeForSpeech()` pre-processor prior to tokenization.
3. **Modular Asset Pack Lifecycle:**
   - Models are stored outside the base app binary in `FileSystem.documentDirectory + 'models/'` (`expo-file-system`), verified via SHA-256 checksums, supporting optional download, version upgrades, and deletion.
