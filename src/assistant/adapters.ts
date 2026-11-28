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
  speak(text: string): void;
  stop(): void;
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

export const browserSpeechOutput: SpeechOutput = {
  name: "Browser speech synthesis",
  available: () => "speechSynthesis" in window,
  speak(text) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB";
    u.rate = 1;
    window.speechSynthesis.speak(u);
  },
  stop() {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  },
};

// ---------- registry ----------

const active: { parser: NoteParser; input: SpeechInput; output: SpeechOutput } = {
  parser: claudeParser,
  input: browserSpeechInput,
  output: browserSpeechOutput,
};
const listeners = new Set<() => void>();

export const adapters = () => active;
export function onAdaptersChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function changed() {
  for (const fn of listeners) fn();
}

export function setNoteParser(p: NoteParser | null): void {
  active.parser = p ?? claudeParser;
  changed();
}
export function setSpeechInput(s: SpeechInput | null): void {
  active.input = s ?? browserSpeechInput;
  changed();
}
export function setSpeechOutput(s: SpeechOutput | null): void {
  active.output = s ?? browserSpeechOutput;
  changed();
}
