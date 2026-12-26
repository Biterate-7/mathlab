# Recorded speech

`tests/e2e/recorded-speech.spec.ts` plays sound into the browser’s microphone and through the real speech model. It needs two things that aren’t kept in the repository, and is skipped without them.

1. **Clips.** On Windows, this speaks every phrase in `phrases.json` with the voices that come with it:

   ```powershell
   New-Item -ItemType Directory -Force tests/audio/clips; powershell -File tests/audio/speak.ps1 tests/audio/phrases.json (Resolve-Path tests/audio/clips)
   ```

   Any recordings with the same names will do, as WAV files with one channel at 16 kHz and 16 bits. A person’s own voice is a better test than these.

2. **The model.** Put the files of [onnx-community/whisper-base.en](https://huggingface.co/onnx-community/whisper-base.en) at the revision in `src/lib/voice/model.ts` in `tests/audio/model`: the JSON files, `onnx/encoder_model_quantized.onnx` and `onnx/decoder_model_merged_quantized.onnx`.

`MATHLAB_SPEECH_CLIPS` and `MATHLAB_SPEECH_MODEL` name other folders to use instead.

The clips are clear synthetic voices in a silent room. Passing shows that the parts work together. It doesn’t show how well a real voice, accent or noisy room is recognised.
