"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { SECRET_SANTA_EDITION, type SecretSantaInfo } from "@/lib/secret-santa";

export async function getMySecretSanta(): Promise<SecretSantaInfo | null> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("secret_santa_mine", {
    p_edition: SECRET_SANTA_EDITION,
  });

  if (error) {
    console.error("[amic-invisible] getMySecretSanta error:", error.message);
    return null;
  }

  const row = (data as { receiver_name: string; receiver_color: string; revealed_at: string | null }[] | null)?.[0];
  if (!row) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: players } = await supabase
    .from("players")
    .select("name, user_id")
    .not("user_id", "is", null);

  const decoyNames = (players ?? [])
    .filter((p) => p.user_id !== user?.id)
    .map((p) => p.name as string);

  return {
    receiverName: row.receiver_name,
    receiverColor: row.receiver_color,
    revealed: row.revealed_at !== null,
    decoyNames,
  };
}

export async function markSecretSantaRevealed() {
  const supabase = await createClient();
  const { error } = await supabase.rpc("secret_santa_mark_revealed", {
    p_edition: SECRET_SANTA_EDITION,
  });
  if (error) {
    console.error("[amic-invisible] markRevealed error:", error.message);
    return { error: error.message };
  }
  revalidatePath("/amic-invisible");
  return { error: null };
}
