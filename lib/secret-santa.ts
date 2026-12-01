export const SECRET_SANTA_EDITION = "2026";
export const SECRET_SANTA_BUDGET = "10–15 €";

export type SecretSantaInfo = {
  receiverName: string;
  receiverColor: string;
  revealed: boolean;
  /** Noms dels altres participants, per a l'animació de la ruleta. */
  decoyNames: string[];
};
