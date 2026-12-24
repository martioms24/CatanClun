"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  PREMIS_BUCKET,
  PREMIS_YEAR,
  type PremisAnswer,
  type PremisBallot,
  type PremisQuestion,
  type PremisStatus,
} from "@/lib/premis";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** null si la votació encara no existeix a la base de dades. */
export async function getPremisStatus(year: number = PREMIS_YEAR): Promise<PremisStatus | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("premis_status", { p_year: year });
  if (error) {
    console.error("[premis] status error:", error.message);
    return null;
  }
  return (data as PremisStatus | null) ?? null;
}

async function getQuestions(supabase: Supabase, year: number): Promise<PremisQuestion[]> {
  const { data, error } = await supabase
    .from("premis_questions")
    .select("id, position, section, kind, title, emoji")
    .eq("year", year)
    .order("position");
  if (error) throw new Error(`[premis] questions: ${error.message}`);
  return data as PremisQuestion[];
}

/** El bucket és privat: calen enllaços signats per veure els fitxers. */
async function signUrls<T extends PremisAnswer>(supabase: Supabase, answers: T[]): Promise<T[]> {
  const paths = answers.flatMap((a) => (a.media_path ? [a.media_path] : []));
  if (paths.length === 0) return answers;

  const { data, error } = await supabase.storage
    .from(PREMIS_BUCKET)
    .createSignedUrls(paths, 60 * 60 * 6);
  if (error) console.error("[premis] signed urls error:", error.message);

  const urls = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return answers.map((a) => (a.media_path ? { ...a, url: urls.get(a.media_path) ?? null } : a));
}

export async function getPremisBallot(
  year: number
): Promise<{ questions: PremisQuestion[]; ballot: PremisBallot }> {
  const supabase = await createClient();
  const [questions, { data, error }] = await Promise.all([
    getQuestions(supabase, year),
    supabase.rpc("premis_my_ballot", { p_year: year }),
  ]);
  if (error) throw new Error(`[premis] ballot: ${error.message}`);

  const raw = data as {
    votes: Record<string, string>;
    comments: Record<string, string>;
    answers: (PremisAnswer & { question_id: string })[];
  } | null;

  const answers: Record<string, PremisAnswer[]> = {};
  for (const { question_id, ...a } of await signUrls(supabase, raw?.answers ?? [])) {
    (answers[question_id] ??= []).push(a);
  }
  return { questions, ballot: { votes: raw?.votes ?? {}, comments: raw?.comments ?? {}, answers } };
}

export async function savePremisVote(questionId: string, candidateId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("premis_save_vote", {
    p_year: PREMIS_YEAR,
    p_question: questionId,
    p_candidate: candidateId,
  });
  return { error: error?.message ?? null };
}

export async function savePremisComment(questionId: string, comment: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("premis_save_comment", {
    p_year: PREMIS_YEAR,
    p_question: questionId,
    p_comment: comment,
  });
  return { error: error?.message ?? null };
}

export async function savePremisAnswers(questionId: string, items: PremisAnswer[]) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("premis_save_answers", {
    p_year: PREMIS_YEAR,
    p_question: questionId,
    p_items: items.map(({ body, media_path, by_whatsapp }) => ({
      body,
      media_path,
      by_whatsapp: !!by_whatsapp,
    })),
  });
  return { error: error?.message ?? null };
}

export async function submitPremis() {
  const supabase = await createClient();
  const { error } = await supabase.rpc("premis_submit", { p_year: PREMIS_YEAR });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { error: null };
}
