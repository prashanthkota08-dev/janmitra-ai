# JanMitra AI
A Round 2 working prototype for Telangana income certificate follow-up. Choose Telugu or English first, then prepare for an office visit, rehearse the conversation, and continue the same case afterward.

## Start with one command

```bash
docker compose up --build
```

Open http://localhost:3000. No API key or .env file is needed. Docker Compose keeps the SQLite database in the case-data volume. Use `docker compose down` to stop the app.

## Try the citizen journey

1. Choose **Telugu** or **English**.
2. Choose **Use my voice** or **Manual entry**. In voice mode, tap the microphone to hear the menu, then tap to speak each reply. Say **After the visit**, describe what happened, and say **save** or **change it** after the read-back. Say **my case** to hear the current next step.
3. In manual mode, enter a fictional account that says you applied and visited already. Select **Application pending**, then review and confirm.
4. Rehearse the two officer questions.
5. In **After the visit**, enter “The office asked me for a supporting document.” Select **Suggest outcome**, review the report, and confirm it.
6. The case now asks you to confirm exactly which document the officer needs. Reload to see the saved case. Report receipt to close it.

The app links to the [Telangana services page](https://www.telangana.gov.in/services/state-services/) and the [MeeSeva portal](https://www.meeseva.telangana.gov.in/meeseva/home.htm). The citizen confirms a proposed outcome before it changes the case. Guidance comes from curated steps. JanMitra has no connection to the government's case records.

## Voice options

- **Wispr Flow.** Select **Use installed Wispr Flow** in voice mode. Dictate into the focused reply field and choose **Use this reply** or press Enter. In manual mode, choose **Dictate with Wispr Flow** and use your installed shortcut in the focused field. See [Wispr Flow setup](https://docs.wisprflow.ai/articles/3152211871-setup-guide).
- **Browser voice.** Where supported, the browser microphone transcribes each reply. The Docker build fetches Piper's Padmavathi Telugu neural voice at build time. It runs locally without an API key at runtime. When the model is unavailable, read-aloud uses a compatible browser voice or the bundled eSpeak NG synthesizer. Local runs outside Docker can use `espeak-ng` on PATH or set `JANMITRA_TELUGU_MODEL` to an installed Piper ONNX model and install `piper-tts`.
- **Optional Sarvam API.** Copy .env.example to .env and set SARVAM_API_KEY to enable server transcription, playback where the device lacks a compatible voice, and model-assisted visit classification. Model output is restricted to a few outcome labels. Without a key, or when classification fails, matching rules offer a suggestion and default to clarification.

Use fictional details for the demo. Audio may be processed by the selected dictation or speech provider. The local browser holds the case access token. The server stores confirmed notes and a hash of that token. **Delete my case** removes the case notes and visits.

Telugu playback uses the [Padmavathi model](https://huggingface.co/rhasspy/piper-voices/tree/main/te/te_IN/padmavathi/medium), trained by PravalX from [AI4Bharat IndicVoices-R](https://huggingface.co/datasets/ai4bharat/indicvoices_r) (CC BY 4.0 dataset), and the [Piper engine](https://github.com/OHF-Voice/piper1-gpl).

## Run without Docker

Requires Node.js 20.19 or newer and Python 3.12. From this folder:

```bash
npm ci
npm run build
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 3000
```

Open http://localhost:3000. For public hosting, use HTTPS and keep a persistent mount for the SQLite database.
