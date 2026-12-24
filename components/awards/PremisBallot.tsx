"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Send, Trash2, Upload } from "lucide-react";
import {
  savePremisAnswers,
  savePremisComment,
  savePremisVote,
  submitPremis,
} from "@/app/actions/premis-actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import {
  PREMIS_BUCKET,
  PREMIS_MAX_FILE_MB,
  PREMIS_SECTIONS,
  PREMIS_YEAR,
  premisComplete,
  premisName,
  type PremisAnswer,
  type PremisBallot as Ballot,
  type PremisQuestion,
  type PremisStatus,
} from "@/lib/premis";

type Candidate = { id: string; name: string };

const FIELD =
  "w-full rounded-medieval border-2 border-medieval-brown/40 bg-parchment-light px-3 py-2 font-garamond text-base text-medieval-dark placeholder:text-medieval-brown/60 focus:border-medieval-gold focus:outline-none";

const EMPTY: PremisAnswer = { body: "", media_path: null };

export function PremisBallot({
  questions,
  candidates,
  myId,
  status,
  initial,
}: {
  questions: PremisQuestion[];
  candidates: Candidate[];
  myId: string;
  status: PremisStatus;
  initial: Ballot;
}) {
  const router = useRouter();
  const [votes, setVotes] = useState(initial.votes);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploads, setUploads] = useState(0);

  // Preguntes obertes contestades del tot i ja desades.
  const [complete, setComplete] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, premisComplete(q.kind, initial.answers[q.id] ?? [])]))
  );

  const missing = questions.filter((q) => (q.kind === "person" ? !votes[q.id] : !complete[q.id]));
  const done = questions.length - missing.length;
  const submitted = status.voters.some((v) => v.id === myId && v.submitted);
  const pending = status.voters.filter((v) => !v.submitted);

  async function vote(questionId: string, candidateId: string) {
    const previous = votes[questionId];
    setError(null);
    setVotes((v) => ({ ...v, [questionId]: candidateId }));
    const res = await savePremisVote(questionId, candidateId).catch(() => ({
      error: "No s'ha pogut desar el vot. Torna-ho a provar.",
    }));
    if (res.error) {
      setError(res.error);
      setVotes((v) => {
        const next = { ...v };
        if (previous) next[questionId] = previous;
        else delete next[questionId];
        return next;
      });
    }
  }

  async function submit() {
    if (missing.length > 0) {
      document
        .getElementById(`premis-${missing[0].id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    // Si encara s'està escrivint, es desa abans d'enviar.
    (document.activeElement as HTMLElement | null)?.blur();
    setSending(true);
    setError(null);
    const res = await submitPremis().catch(() => ({
      error: "No s'han pogut enviar els vots. Torna-ho a provar.",
    }));
    setSending(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    router.refresh();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card variant="gold">
        <p className="font-cinzel font-bold text-medieval-dark">
          {submitted
            ? "Vots enviats!"
            : `${status.voters.length - pending.length} de ${status.voters.length} ja han votat`}
        </p>
        <p className="font-garamond text-medieval-brown">
          {submitted && "Pots canviar el que vulguis fins que voti l'últim. "}
          {pending.length > 0 && <>Falten: {pending.map((v) => premisName(v.name)).join(", ")}. </>}
          Quan hagi votat tothom es tancarà la votació. Els guanyadors no surten a l&apos;app: els
          descobrirem a la presentació.
        </p>
      </Card>

      {PREMIS_SECTIONS.map((section) => (
        <section key={section.id} className="flex flex-col gap-3">
          <div>
            <h2 className="font-cinzel text-xl font-bold text-medieval-burgundy">{section.title}</h2>
            <p className="font-garamond text-medieval-brown">{section.subtitle}</p>
          </div>
          {questions
            .filter((q) => q.section === section.id)
            .map((q) => (
              <Card key={q.id} id={`premis-${q.id}`}>
                <h3
                  id={`premis-${q.id}-title`}
                  className="mb-3 flex gap-2 font-cinzel font-bold leading-snug text-medieval-dark"
                >
                  <span aria-hidden>{q.emoji}</span>
                  {q.title}
                </h3>
                {q.kind === "person" ? (
                  <>
                    <div role="group" aria-labelledby={`premis-${q.id}-title`} className="flex flex-wrap gap-2">
                      {candidates
                        .filter((c) => c.id !== myId)
                        .map((c) => {
                          const selected = votes[q.id] === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => !selected && vote(q.id, c.id)}
                              className={cn(
                                "inline-flex min-h-11 items-center gap-1.5 rounded-medieval border-2 px-3 font-garamond text-base transition-colors",
                                selected
                                  ? "border-medieval-burgundy bg-medieval-burgundy font-bold text-parchment"
                                  : "border-medieval-brown/40 bg-parchment-light text-medieval-dark hover:border-medieval-brown"
                              )}
                            >
                              {selected && <Check size={16} aria-hidden />}
                              {premisName(c.name)}
                            </button>
                          );
                        })}
                    </div>
                    {votes[q.id] && (
                      <VoteComment
                        questionId={q.id}
                        initial={initial.comments[q.id] ?? ""}
                        onError={setError}
                      />
                    )}
                  </>
                ) : (
                  <OpenAnswer
                    question={q}
                    initial={initial.answers[q.id] ?? []}
                    submitted={submitted}
                    onError={setError}
                    onSaved={(ok) => setComplete((c) => ({ ...c, [q.id]: ok }))}
                    onUploading={(on) => setUploads((n) => n + (on ? 1 : -1))}
                  />
                )}
              </Card>
            ))}
        </section>
      ))}

      <div className="sticky bottom-0 z-30 -mx-4 border-t-2 border-medieval-gold bg-medieval-brown px-4 py-3">
        {error && (
          <p role="alert" className="mb-2 font-garamond font-bold text-parchment">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="font-garamond text-parchment">
            <span className="font-cinzel font-bold">
              {done}/{questions.length}
            </span>{" "}
            contestades
          </p>
          {submitted ? (
            <p className="font-garamond text-parchment">Els canvis es desen sols</p>
          ) : (
            <Button size="sm" onClick={submit} loading={sending} disabled={uploads > 0}>
              {!sending && missing.length === 0 && <Send size={15} aria-hidden />}
              {uploads > 0
                ? "Pujant fitxer..."
                : missing.length > 0
                ? "Ves a la que falta"
                : "Envia els vots"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function VoteComment({
  questionId,
  initial,
  onError,
}: {
  questionId: string;
  initial: string;
  onError: (message: string | null) => void;
}) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const latest = useRef(initial);
  const lastSaved = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function save() {
    clearTimeout(timer.current);
    const sent = latest.current;
    if (sent === lastSaved.current) return;
    setState("saving");
    const res = await savePremisComment(questionId, sent).catch(() => ({
      error: "No s'ha pogut desar el comentari. Torna-ho a provar.",
    }));
    onError(res.error);
    if (!res.error) lastSaved.current = sent;
    setState(res.error ? "idle" : "saved");
  }

  return (
    <div className="mt-3">
      <textarea
        className={FIELD}
        rows={2}
        maxLength={500}
        aria-label="Per què? (opcional)"
        placeholder="Per què? (opcional)"
        value={text}
        onChange={(e) => {
          latest.current = e.target.value;
          setText(e.target.value);
          clearTimeout(timer.current);
          timer.current = setTimeout(save, 1000);
        }}
        onBlur={save}
      />
      <p aria-live="polite" className="min-h-5 text-right font-garamond text-sm text-medieval-brown">
        {state === "saving" ? "Desant..." : state === "saved" ? "Desat" : ""}
      </p>
    </div>
  );
}

function OpenAnswer({
  question,
  initial,
  submitted,
  onError,
  onSaved,
  onUploading,
}: {
  question: PremisQuestion;
  initial: PremisAnswer[];
  /** Un cop enviat es pot canviar, però no deixar en blanc. */
  submitted: boolean;
  onError: (message: string | null) => void;
  onSaved: (complete: boolean) => void;
  onUploading: (on: boolean) => void;
}) {
  const [items, setItems] = useState<PremisAnswer[]>(initial.length > 0 ? initial : [EMPTY]);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [uploading, setUploading] = useState(false);
  // Sempre l'última versió, també quan una pujada acaba més tard.
  const latest = useRef(items);
  const lastSaved = useRef(JSON.stringify(items));
  const titleId = `premis-${question.id}-title`;

  // Es desa sol poc després de deixar d'escriure, per poder continuar un altre dia.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function update(next: PremisAnswer[]) {
    latest.current = next;
    setItems(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 1000);
  }

  function edit(index: number, patch: Partial<PremisAnswer>) {
    update(latest.current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  async function save(): Promise<boolean> {
    clearTimeout(timer.current);
    const sent = latest.current;
    const snapshot = JSON.stringify(sent);
    if (snapshot === lastSaved.current) return true;
    setState("saving");
    const res = await savePremisAnswers(question.id, sent).catch(() => ({
      error: "No s'ha pogut desar la resposta. Torna-ho a provar.",
    }));
    if (res.error) {
      setState("idle");
      onError(res.error);
      return false;
    }
    lastSaved.current = snapshot;
    onError(null);
    onSaved(premisComplete(question.kind, sent));
    setState("saved");
    return true;
  }

  async function removeFile(path: string | null) {
    if (path) await createClient().storage.from(PREMIS_BUCKET).remove([path]);
  }

  async function upload(file: File) {
    if (file.size > PREMIS_MAX_FILE_MB * 1024 * 1024) {
      onError(
        `Pesa més de ${PREMIS_MAX_FILE_MB} MB. Marca la casella i envia-l'hi al Martí per WhatsApp.`
      );
      return;
    }
    onError(null);
    setUploading(true);
    onUploading(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("no user");

      const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
      const path = `${PREMIS_YEAR}/${user.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage
        .from(PREMIS_BUCKET)
        .upload(path, file, { contentType: file.type });
      if (error) throw error;

      const previous = latest.current[0].media_path;
      edit(0, { media_path: path, by_whatsapp: false, url: URL.createObjectURL(file) });
      if (await save()) await removeFile(previous);
    } catch (e) {
      console.error("[premis] upload error:", e);
      onError("No s'ha pogut pujar el fitxer. Torna-ho a provar.");
    } finally {
      setUploading(false);
      onUploading(false);
    }
  }

  async function clearFile() {
    const previous = latest.current[0].media_path;
    edit(0, { media_path: null, url: null });
    if (await save()) await removeFile(previous);
  }

  const isMedia = question.kind === "photo" || question.kind === "video";
  const isList = question.kind === "list";

  return (
    <div className="flex flex-col gap-3">
      {isMedia && (
        <>
          {items[0].url && <PremisMedia kind={question.kind} url={items[0].url} />}
          <div className="flex flex-wrap items-center gap-2">
            <label
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-medieval border-2 border-medieval-brown bg-parchment-light px-3 font-cinzel text-sm font-semibold text-medieval-brown focus-within:outline focus-within:outline-2 focus-within:outline-medieval-gold hover:bg-parchment-dark",
                uploading && "pointer-events-none opacity-60"
              )}
            >
              <Upload size={16} aria-hidden />
              {uploading
                ? "Pujant..."
                : items[0].media_path
                ? "Canvia el fitxer"
                : `${question.kind === "photo" ? "Puja la foto" : "Puja el vídeo"} (màx. ${PREMIS_MAX_FILE_MB} MB)`}
              <input
                type="file"
                className="sr-only"
                disabled={uploading}
                accept={
                  question.kind === "photo"
                    ? "image/jpeg,image/png,image/webp,image/gif"
                    : "video/mp4,video/quicktime,video/webm"
                }
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) upload(file);
                }}
              />
            </label>
            {items[0].media_path && !uploading && !submitted && (
              <Button variant="ghost" size="sm" onClick={clearFile} className="shadow-none">
                <Trash2 size={15} aria-hidden /> Treu
              </Button>
            )}
          </div>
          {!items[0].media_path && !uploading && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-garamond text-base leading-snug text-medieval-dark">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-medieval-burgundy"
                checked={!!items[0].by_whatsapp}
                // Un cop enviat no es pot desmarcar sense pujar un fitxer.
                disabled={submitted && !!items[0].by_whatsapp}
                onChange={(e) => {
                  edit(0, { by_whatsapp: e.target.checked });
                  save();
                }}
              />
              <span>{`Pesa més de ${PREMIS_MAX_FILE_MB} MB: l'envio al Martí per WhatsApp`}</span>
            </label>
          )}
        </>
      )}

      {items.map((item, i) =>
        isList ? (
          <div key={i} className="flex items-center gap-2">
            <input
              className={FIELD}
              aria-label={`${question.title} Resposta ${i + 1}`}
              value={item.body}
              maxLength={500}
              onChange={(e) => edit(i, { body: e.target.value })}
              onBlur={save}
            />
            {items.length > 1 && (
              <button
                type="button"
                aria-label={`Esborra la resposta ${i + 1}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-medieval text-medieval-brown hover:bg-parchment-dark"
                onClick={() => {
                  update(latest.current.filter((_, j) => j !== i));
                  save();
                }}
              >
                <Trash2 size={17} aria-hidden />
              </button>
            )}
          </div>
        ) : (
          <textarea
            key={i}
            className={FIELD}
            rows={2}
            aria-labelledby={titleId}
            placeholder={isMedia ? "Per què?" : undefined}
            value={item.body}
            maxLength={500}
            onChange={(e) => edit(i, { body: e.target.value })}
            onBlur={save}
          />
        )
      )}

      <div className="flex min-h-6 items-center justify-between gap-2">
        {isList && items.length < 50 ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => update([...latest.current, EMPTY])}
          >
            <Plus size={15} aria-hidden /> Afegeix-ne una altra
          </Button>
        ) : (
          <span />
        )}
        <span aria-live="polite" className="font-garamond text-sm text-medieval-brown">
          {isMedia && (items[0].media_path || items[0].by_whatsapp) && !items[0].body.trim()
            ? "Falta el perquè"
            : isMedia && !items[0].media_path && !items[0].by_whatsapp && items[0].body.trim()
            ? "Falta el fitxer"
            : state === "saving"
            ? "Desant..."
            : state === "saved"
            ? "Desat"
            : ""}
        </span>
      </div>
    </div>
  );
}

function PremisMedia({ kind, url }: { kind: string; url: string }) {
  const className = "max-h-[60vh] w-full rounded-medieval bg-medieval-dark object-contain";
  return kind === "video" ? (
    <video src={url} controls playsInline preload="metadata" className={className} />
  ) : (
    // Enllaç signat i temporal: next/image no hi aporta res.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="Foto proposada" className={className} />
  );
}
