import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PRODUCTS } from "../domain/farm.ts";
import type { CheckResult, Entry } from "../domain/rules.ts";
import { adapters, onAdaptersChange } from "../assistant/adapters.ts";
import { readPhoto } from "../assistant/claude-reader.ts";
import { readConfirmation, type Draft, type ParseResult } from "../assistant/parser.ts";
import { fmt, niceDate, productOf } from "../format.ts";
import { addPlan, preview, submitEntry, today, useStore } from "../state/store.ts";
import { Verdict } from "./Verdict.tsx";

type Mode = "chat" | "voice";

interface Proposal {
  entry: Entry;
  plan: boolean;
  check: CheckResult;
  /** Waiting for yes / no. False once answered or when the rules block it. */
  open: boolean;
}

interface Message {
  id: number;
  from: "farmer" | "helper";
  text: string;
  proposal?: Proposal;
  /** A photo the farmer took, as an object URL. */
  image?: string;
}

const EXAMPLES = [
  "20 cubic metres of dairy slurry on Church Lane on 15 April",
  "10 t manure on Cross Field today",
  "Plan 200 kg CAN on Long Acres on 10 February",
];

const WELCOME =
  "Tell me what you spread, where and how much, for example: 20 cubic metres of dairy slurry on Church Lane today. " +
  "You can also take a photo of the bill or delivery note. I check it against the rules before anything is saved.";

function useAdapters() {
  return useSyncExternalStore(onAdaptersChange, adapters);
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12Z" />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13.5" r="3.5" />
    </svg>
  );
}

/** Chat and voice: the farmer says what he did, the helper checks it and asks before saving. */
export function Assistant({ notify }: { notify: (text: string) => void }) {
  const state = useStore();
  const { parser, input, output } = useAdapters();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("chat");
  const [messages, setMessages] = useState<Message[]>([{ id: 0, from: "helper", text: WELCOME }]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Draft>({});
  /** The farmer's messages about the record in progress, so a reply like "Church Lane" keeps its context. */
  const [notes, setNotes] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState("Reading the note");
  const cameraRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const stopListening = useRef<(() => void) | null>(null);
  const logRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    logRef.current?.lastElementChild?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages]);
  useEffect(() => () => stopListening.current?.(), []);

  const fieldName = (id: string) => state.fields.find((f) => f.id === id)?.name ?? id;
  const describe = (e: Entry) => {
    const p = productOf(e.productId);
    return `${fmt(e.amount)} ${p?.unit} ${p?.short.toLowerCase()} on ${fieldName(e.fieldId)}, ${niceDate(e.appliedDate)}`;
  };

  const say = (reply: string, proposal?: Proposal, speakIt = mode === "voice") => {
    setMessages((m) => [...m, { id: nextId.current++, from: "helper", text: reply, proposal }]);
    if (speakIt && output.available()) output.speak(reply);
  };

  const openProposal = () => [...messages].reverse().find((m) => m.proposal?.open)?.proposal ?? null;
  const closeProposals = () =>
    setMessages((m) => m.map((x) => (x.proposal?.open ? { ...x, proposal: { ...x.proposal, open: false } } : x)));

  const commit = (p: Proposal) => {
    closeProposals();
    setNotes([]);
    if (p.plan) {
      addPlan({ fieldId: p.entry.fieldId, productId: p.entry.productId, amount: p.entry.amount, date: p.entry.appliedDate });
      say(`Planned: ${describe(p.entry)}. It is on the Today tab.`);
      notify(`Planned: ${describe(p.entry)}`);
      return;
    }
    const result = submitEntry({ ...p.entry }, mode);
    if (result.status === "block") {
      say(`Not saved: ${result.findings.find((f) => f.level === "block")?.message ?? "a rule blocks it."}`);
      return;
    }
    say(`Saved: ${describe(p.entry)}.`);
    notify(`Saved: ${describe(p.entry)}`);
  };

  /**
   * Answers what was read: asks about what is unclear or missing, or proposes the record
   * with the rules' verdict. `entryNotes` are the farmer's messages about this record.
   */
  const respond = (result: ParseResult, entryNotes: string[], lead = "", speakIt = mode === "voice") => {
    const d = result.draft;
    const start = lead ? `${lead} ` : "";
    setNotes(entryNotes);

    if (result.questions.length) {
      setPending(d);
      return say(`${start}${result.questions.join(" ")}`, undefined, speakIt);
    }
    if (result.missing.length) {
      setPending(d);
      const asks = {
        field: "Which field was it?",
        product: "Which fertilizer: CAN, dairy slurry, bull slurry or cattle manure?",
        amount: `How much${d.productId ? ` in ${productOf(d.productId)?.unit}` : ""}?`,
      };
      return say(`${start}${result.missing.map((m) => asks[m]).join(" ")}`, undefined, speakIt);
    }

    const entry: Entry = {
      fieldId: d.fieldId!,
      productId: d.productId!,
      amount: d.amount!,
      appliedDate: d.appliedDate ?? today(),
      recordedDate: today(),
    };
    const plan = result.plan || entry.appliedDate > today();
    const check = preview(plan ? { ...entry, recordedDate: entry.appliedDate } : entry);
    setPending({});

    const assumed = result.assumptions.length ? ` ${result.assumptions.join(" ")}` : "";
    if (check.status === "block") {
      setNotes([]);
      const reason = check.findings.find((f) => f.level === "block")?.message ?? "";
      return say(`${start}Not allowed: ${reason} Nothing is ${plan ? "planned" : "saved"}.${assumed}`, { entry, plan, check, open: false }, speakIt);
    }
    const warning = check.findings.find((f) => f.level === "warn");
    const head = `${plan ? "Plan" : "Record"} ${describe(entry)}: ${fmt(check.nPerHa ?? 0)} kg N per hectare.`;
    const tail = warning ? ` Allowed, with a warning: ${warning.message}` : " Allowed.";
    say(`${start}${head}${tail}${assumed} ${plan ? "Plan it?" : "Save it?"}`, { entry, plan, check, open: true }, speakIt);
  };

  const handle = async (raw: string) => {
    const said = raw.trim();
    if (!said || busy) return;
    setMessages((m) => [...m, { id: nextId.current++, from: "farmer", text: said }]);
    setText("");

    // An answer to "Save it?"
    const waiting = openProposal();
    if (waiting) {
      const answer = readConfirmation(said);
      if (answer === "yes") return commit(waiting);
      if (answer === "no" && !/\d|field|slurry|manure|\bcan\b|nitrate/i.test(said.replace(/^\W*\w+/, ""))) {
        closeProposals();
        setPending({});
        setNotes([]);
        return say("Cancelled. Nothing was saved.");
      }
      closeProposals();
    } else if (readConfirmation(said) && said.split(/\s+/).length <= 3) {
      return say("There is nothing waiting to be saved. Tell me what you spread, where and how much.");
    }

    setBusyText("Reading the note");
    setBusy(true);
    try {
      const base: Draft = waiting
        ? { fieldId: waiting.entry.fieldId, productId: waiting.entry.productId, amount: waiting.entry.amount, appliedDate: waiting.entry.appliedDate }
        : pending;
      const result = await parser.parse(said, { fields: state.fields, products: PRODUCTS, today: today() }, base, notes);
      respond(result, [...notes, said]);
    } catch (error) {
      say(`The note could not be read: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  /** A photo of a bill, delivery note or handwritten record starts a new record. */
  const handlePhoto = async (file: File) => {
    if (busy) return;
    const image = URL.createObjectURL(file);
    switchMode("chat");
    setOpen(true);
    closeProposals();
    setMessages((m) => [...m, { id: nextId.current++, from: "farmer", text: "Photo of a record", image }]);
    setBusyText("Reading the photo");
    setBusy(true);
    try {
      const reading = await readPhoto(file, { fields: state.fields, products: PRODUCTS, today: today() });
      const lead = reading.summary ? `On the photo: ${reading.summary}` : "";
      respond(reading, reading.summary ? [`Photo of the record: ${reading.summary}`] : [], lead, false);
    } catch (error) {
      setPending({});
      setNotes([]);
      const why = error instanceof Error ? error.message : String(error);
      say(`${why} Type or say what is on the photo and I'll check it against the rules.`, undefined, false);
    } finally {
      setBusy(false);
    }
  };

  const toggleListening = () => {
    if (listening) {
      stopListening.current?.();
      return;
    }
    output.stop();
    setVoiceError("");
    setHeard("");
    setListening(true);
    stopListening.current = input.listen({
      onPartial: setHeard,
      onFinal: (t) => {
        setHeard("");
        void handle(t);
      },
      onError: setVoiceError,
      onEnd: () => {
        setListening(false);
        stopListening.current = null;
      },
    });
  };

  const switchMode = (m: Mode) => {
    if (m === "chat") stopListening.current?.();
    output.stop();
    setMode(m);
  };

  const voiceReady = input.available();
  const waiting = openProposal();

  return (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handlePhoto(file);
        }}
      />
      {!open && (
        <div className="assistant-dock" role="group" aria-label="Assistant">
          <button type="button" className="dock-btn" aria-label="Take a photo of a bill or record" title="Camera" onClick={() => cameraRef.current?.click()}>
            <CameraIcon />
          </button>
          <button type="button" className="dock-btn" aria-label="Speak to the assistant" title="Voice"
            onClick={() => { switchMode("voice"); setOpen(true); }}>
            <MicIcon />
          </button>
          <button type="button" className="dock-btn" aria-label="Chat with the assistant" title="Chat"
            onClick={() => { switchMode("chat"); setOpen(true); }}>
            <ChatIcon />
          </button>
        </div>
      )}

      <aside id="assistant" className={`assistant${open ? " open" : ""}`} aria-label="Assistant" hidden={!open}>
        <div className="as-head">
          <h2>Assistant</h2>
          <div className="as-modes" role="tablist" aria-label="Mode">
            <button type="button" role="tab" aria-selected={mode === "chat"} className={mode === "chat" ? "on" : ""} onClick={() => switchMode("chat")}>
              Chat
            </button>
            <button type="button" role="tab" aria-selected={mode === "voice"} className={mode === "voice" ? "on" : ""} onClick={() => switchMode("voice")}>
              Voice
            </button>
          </div>
          <button
            type="button"
            className="text"
            onClick={() => {
              stopListening.current?.();
              output.stop();
              setOpen(false);
            }}
          >
            Close
          </button>
        </div>

        <ol className="as-log" ref={logRef} aria-live="polite">
          {messages.map((m) => (
            <li key={m.id} className={`msg ${m.from}`}>
              {m.image && <img className="msg-photo" src={m.image} alt="Photo the farmer took" />}
              <p>{m.text}</p>
              {m.proposal && (
                <div className="as-proposal">
                  <Verdict result={m.proposal.check} />
                  {m.proposal.open && (
                    <div className="actions">
                      <button type="button" className="primary small" onClick={() => commit(m.proposal!)}>
                        {m.proposal.plan ? "Plan it" : "Save it"}
                      </button>
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() => {
                          closeProposals();
                          setPending({});
                          setNotes([]);
                          say("Cancelled. Nothing was saved.", undefined, false);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
          {busy && <li className="msg helper"><p className="as-typing">{busyText}</p></li>}
        </ol>

        {mode === "chat" ? (
          <form
            className="as-input"
            onSubmit={(e) => {
              e.preventDefault();
              void handle(text);
            }}
          >
            <div className="as-examples">
              {EXAMPLES.map((ex) => (
                <button type="button" key={ex} className="as-example" onClick={() => void handle(ex)}>
                  {ex}
                </button>
              ))}
            </div>
            <div className="as-row">
              <label className="sr-only" htmlFor="as-text">Message</label>
              <input
                id="as-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={waiting ? "Type yes to save, or correct it" : "What did you spread?"}
                autoComplete="off"
              />
              <button type="submit" className="primary" disabled={!text.trim() || busy}>Send</button>
            </div>
          </form>
        ) : (
          <div className="as-voice">
            <button
              type="button"
              className={`mic${listening ? " live" : ""}`}
              onClick={toggleListening}
              disabled={!voiceReady}
              aria-pressed={listening}
            >
              <MicIcon />
              <span className="sr-only">{listening ? "Stop listening" : "Start listening"}</span>
            </button>
            <p className="as-heard" aria-live="polite">
              {!voiceReady
                ? "Voice input needs Chrome or Edge. Switch to Chat to type instead."
                : listening
                  ? heard || "Listening…"
                  : voiceError || (waiting ? "Tap and say yes to save, or no to cancel." : "Tap the microphone and say what you spread.")}
            </p>
            <p className="hint">
              Speech: {input.name}. Replies read aloud: {output.available() ? output.name : "not available in this browser"}.
            </p>
          </div>
        )}
        <p className="as-engine">Notes are read by: {parser.name}</p>
      </aside>
    </>
  );
}
