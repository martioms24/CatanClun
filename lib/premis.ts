/** Edició que es vota ara mateix. Les preguntes són a supabase/premis.sql. */
export const PREMIS_YEAR = 2026;
export const PREMIS_BUCKET = "premis";
export const PREMIS_MAX_FILE_MB = 50;

export type PremisSection = "any" | "historica" | "millor" | "futur";
export type PremisKind = "person" | "text" | "photo" | "video" | "list";

export const PREMIS_SECTIONS: { id: PremisSection; title: string; subtitle: string }[] = [
  { id: "any", title: "Categories de l'any", subtitle: "Les mateixes cada any. El vot és secret i els comentaris surten sense el teu nom." },
  { id: "historica", title: "Categories històriques", subtitle: "Canvien cada any. El vot és secret i els comentaris surten sense el teu nom." },
  {
    id: "millor",
    title: "El millor i el pitjor",
    subtitle: "Sortiran amb el teu nom a la presentació.",
  },
  {
    id: "futur",
    title: "Cap al 2027",
    subtitle: "Afegeix-ne tantes com vulguis. Sortiran amb el teu nom a la presentació.",
  },
];

export type PremisQuestion = {
  id: string;
  position: number;
  section: PremisSection;
  kind: PremisKind;
  title: string;
  emoji: string;
};

export type PremisStatus = {
  closed: boolean;
  voters: { id: string; name: string; submitted: boolean }[];
};

export type PremisAnswer = {
  body: string;
  media_path: string | null;
  /** Pesa massa per pujar-lo: l'envia al Martí per WhatsApp. */
  by_whatsapp?: boolean;
  url?: string | null;
};

export type PremisBallot = {
  votes: Record<string, string>;
  comments: Record<string, string>;
  answers: Record<string, PremisAnswer[]>;
};

/** Nom del jugador a la base de dades → nom que surt als premis. */
const DISPLAY_NAMES: Record<string, string> = {
  Marcel: "Marcelo",
  Nacho: "Ignasi Vera",
  Eudald: "Eudaldo el Farras",
  Iván: "Ivan",
  Gaba: "Marc Gaba",
};

export function premisName(playerName: string): string {
  return DISPLAY_NAMES[playerName] ?? playerName;
}

/** Foto i vídeo volen el fitxer (o enviar-lo per WhatsApp) i el perquè; la resta, almenys un text. */
export function premisComplete(kind: PremisKind, answers: PremisAnswer[]): boolean {
  const needsFile = kind === "photo" || kind === "video";
  return answers.some((a) => a.body.trim() !== "" && (!needsFile || a.media_path !== null || !!a.by_whatsapp));
}

/** Tots els que empaten al capdavant. */
export function premisWinners(votes: { name: string; votes: number }[]): string[] {
  const max = Math.max(0, ...votes.map((v) => v.votes));
  return votes.filter((v) => v.votes === max && max > 0).map((v) => v.name);
}
