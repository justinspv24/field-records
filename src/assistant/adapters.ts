// Where the teammates' models plug in. The assistant only talks to these three interfaces:
//
//   NoteParser    text -> entry draft     (chat model)
//   SpeechInput   microphone -> text      (voice model, speech-to-text)
//   SpeechOutput  text -> spoken reply    (voice model, text-to-speech)
//
// The defaults: notes are read by Claude through the dashboard's server (claude-reader.ts),
// which falls back to the rule-based parser in parser.ts without a connection; speech is
// the browser's own recognition and synthesis (Chrome and Edge). Register a replacement
// with farmApp.setNoteParser / setSpeechInput / setSpeechOutput (see INTEGRATION.md).
// Whatever produces the draft, the legal rule checks decide what is saved.
import { claudeParser } from "./claude-reader.ts";
import { parseNote, type Draft, type ParseContext, type ParseResult } from "./parser.ts";
import { forSpeech, sentences } from "./voice.ts";

export interface NoteParser {
  name: string;
  /** `earlier`: the farmer's earlier messages about the same record, oldest first. */
  parse(text: string, ctx: ParseContext, previous: Draft, earlier?: string[]): ParseResult | Promise<ParseResult>;
}

export interface ListenHandlers {
  /** Words heard so far, updated while the farmer speaks. */
  onPartial(text: string): void;
  /** The finished sentence. */
  onFinal(text: string): void;
  onError(message: string): void;
  onEnd(): void;
}

export interface SpeechInput {
  name: string;
  available(): boolean;
  /** Starts listening; returns a function that stops it. */
  listen(handlers: ListenHandlers): () => void;
}

export interface SpeechOutput {
  name: string;
  available(): boolean;
  /** Reads the text aloud; calls `onEnd` once it has finished (not when it was stopped). */
  speak(text: string, onEnd?: () => void): void;
  stop(): void;
  /** Called on a tap: some phones only allow speech that a tap has unlocked. */
  prepare?(): void;
}

// ---------- built-in defaults ----------

export const ruleParser: NoteParser = { name: "Built-in rule parser", parse: parseNote };

type RecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

const recognitionCtor = (): RecognitionCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

const SPEECH_ERRORS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in the browser's address bar and try again.",
  "service-not-allowed": "The microphone is blocked. Allow it in the browser's address bar and try again.",
  "no-speech": "I did not hear anything. Tap the microphone and speak again.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection in this browser.",
};

export const browserSpeechInput: SpeechInput = {
  name: "Browser speech recognition",
  available: () => recognitionCtor() !== null,
  listen(h) {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      h.onError("Voice input needs Chrome or Edge.");
      h.onEnd();
      return () => {};
    }
    const rec = new Ctor();
    rec.lang = "en-GB";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      h.onPartial((finalText + interim).trim());
    };
    rec.onerror = (e) => {
      if (e.error !== "aborted") h.onError(SPEECH_ERRORS[e.error] ?? `Speech recognition stopped: ${e.error}.`);
    };
    rec.onend = () => {
      if (finalText.trim()) h.onFinal(finalText.trim());
      h.onEnd();
    };
    rec.start();
    return () => rec.stop();
  },
};

// Each reply gets a number; stopping or a newer reply makes the older one's onEnd a no-op.
let speechRun = 0;
let unlocked = false;
// Kept here so the browser does not drop an utterance (and its end event) while it plays.
let playing: SpeechSynthesisUtterance[] = [];

function englishVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === "en-GB" && v.localService) ??
    voices.find((v) => v.lang === "en-GB") ??
    voices.find((v) => v.lang.startsWith("en") && v.localService) ??
    voices.find((v) => v.lang.startsWith("en"))
  );
}

export const browserSpeechOutput: SpeechOutput = {
  name: "Browser speech synthesis",
  available: () => "speechSynthesis" in window,
  speak(text, onEnd) {
    if (!("speechSynthesis" in window)) {
      onEnd?.();
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const run = ++speechRun;
    let finished = false;
    const finish = () => {
      if (finished || run !== speechRun) return;
      finished = true;
      playing = [];
      onEnd?.();
    };
    // Short pieces: some browsers cut off a long utterance and never report its end.
    const parts = sentences(forSpeech(text));
    const voice = englishVoice();
    playing = parts.map((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = voice?.lang ?? "en-GB";
      if (voice) u.voice = voice;
      u.rate = 1;
      if (i === parts.length - 1) {
        u.onend = finish;
        u.onerror = finish;
      }
      return u;
    });
    for (const u of playing) synth.speak(u);
    if (playing.length === 0) {
      finish();
      return;
    }
    // In case the end event never comes: finish once the browser has gone quiet.
    const watch = window.setInterval(() => {
      if (finished || run !== speechRun) window.clearInterval(watch);
      else if (!synth.speaking && !synth.pending) {
        window.clearInterval(watch);
        finish();
      }
    }, 400);
  },
  stop() {
    speechRun += 1;
    playing = [];
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  },
  prepare() {
    if (unlocked || !("speechSynthesis" in window)) return;
    unlocked = true;
    const silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    window.speechSynthesis.speak(silent);
  },
};

// ---------- registry ----------

type Active = { parser: NoteParser; input: SpeechInput; output: SpeechOutput };

// Replaced, never changed in place: the assistant only re-renders when this object is new.
let active: Active = { parser: claudeParser, input: browserSpeechInput, output: browserSpeechOutput };
const listeners = new Set<() => void>();

export const adapters = () => active;
export function onAdaptersChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function change(next: Partial<Active>) {
  active = { ...active, ...next };
  for (const fn of listeners) fn();
}

export function setNoteParser(p: NoteParser | null): void {
  change({ parser: p ?? claudeParser });
}
export function setSpeechInput(s: SpeechInput | null): void {
  change({ input: s ?? browserSpeechInput });
}
export function setSpeechOutput(s: SpeechOutput | null): void {
  change({ output: s ?? browserSpeechOutput });
}
