/**
 * Genera la presentació dels premis sense revelar cap resultat pel camí.
 *
 *   npm run premis             → resultats reals (la votació ha d'estar tancada)
 *   npm run premis -- --prova  → dades inventades, per veure com queda
 *
 * SECRET: qui l'executa també hi participa. Aquest script no pot escriure mai
 * per pantalla noms, vots ni respostes, tampoc en els errors. Qui l'executi
 * (Claude inclòs) no ha d'obrir ni llegir els fitxers que genera.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PERSON_COLORS } from "../lib/awards-data";
import {
  PREMIS_BUCKET,
  PREMIS_SECTIONS,
  PREMIS_YEAR,
  premisName,
  premisWinners,
  type PremisKind,
  type PremisSection,
} from "../lib/premis";

type Results = {
  voters: number;
  questions: { id: string; section: PremisSection; kind: PremisKind; title: string; emoji: string }[];
  votes: { question_id: string; name: string; votes: number }[];
  comments: { question_id: string; name: string; body: string }[];
  answers: { question_id: string; author: string; body: string; media_path: string | null; by_whatsapp?: boolean }[];
};

const demo = process.argv.includes("--prova");
const root = path.resolve(__dirname, "..");
const outDir = path.join(root, `premis-${PREMIS_YEAR}`, demo ? "presentacio-prova" : "presentacio");

/** Error amb un text nostre, que segur que no porta cap resultat. */
class SafeError extends Error {}

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function demoResults(): Promise<Results> {
  // Les preguntes surten del mateix SQL, així la prova és fidel.
  const sql = await readFile(path.join(root, "supabase", "premis.sql"), "utf8");
  const row = /\((\d{4}),\s*\d+,\s*'(\w+)',\s*'(\w+)',\s*'(\w+)',\s*'([^']+)',\s*'((?:[^']|'')+)'\)/g;
  const questions = [...sql.matchAll(row)]
    .filter((m) => Number(m[1]) === PREMIS_YEAR)
    .map((m) => ({
      id: m[2],
      section: m[3] as PremisSection,
      kind: m[4] as PremisKind,
      emoji: m[5],
      title: m[6].replace(/''/g, "'"),
    }));

  const names = ["Martí", "Marcel", "Alejandro", "Nacho", "Eudald", "Iván", "Gaba"];
  const votes: Results["votes"] = [];
  const comments: Results["comments"] = [];
  const answers: Results["answers"] = [];
  questions.forEach((q, n) => {
    if (q.kind === "person") {
      const split = [[4, 2, 1], [3, 3, 1], [7], [5, 1, 1]][n % 4];
      shuffle(names)
        .slice(0, split.length)
        .forEach((name, i) => {
          votes.push({ question_id: q.id, name, votes: split[i] });
          if (n % 2 === 0) comments.push({ question_id: q.id, name, body: "Comentari inventat per provar." });
        });
    } else {
      for (const author of names)
        answers.push({ question_id: q.id, author, body: "Resposta inventada per provar.", media_path: null });
    }
  });
  return { voters: names.length, questions, votes, comments, answers };
}

function connect() {
  const envFile = path.join(root, ".env.local");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new SafeError("Falten NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY a .env.local.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

async function realResults(supabase: ReturnType<typeof connect>): Promise<Results> {
  const { data, error } = await supabase.rpc("premis_results", { p_year: PREMIS_YEAR });
  if (error) {
    throw new SafeError(`No s'han pogut llegir els resultats (codi ${error.code || "desconegut"}). S'ha executat supabase/premis.sql?`);
  }
  if (!data) throw new SafeError("La votació encara és oberta. Torna-ho a provar quan estigui tancada.");
  return data as Results;
}

/** Incrusta les lletres perquè la presentació funcioni sense internet. */
async function fontCss(): Promise<string> {
  try {
    const res = await fetch(
      "https://fonts.googleapis.com/css2?family=Cinzel:wght@600;800&family=EB+Garamond:wght@400;700&display=block",
      { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" }, signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) return "";
    const blocks = (await res.text()).match(/\/\* latin(-ext)? \*\/\s*@font-face \{[^}]+\}/g) ?? [];
    const cache = new Map<string, Promise<string>>();
    const load = (url: string) => {
      if (!cache.has(url)) {
        cache.set(
          url,
          fetch(url, { signal: AbortSignal.timeout(15000) }).then(async (r) => {
            if (!r.ok) throw new Error("font");
            return `data:font/woff2;base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
          })
        );
      }
      return cache.get(url)!;
    };
    const inlined = await Promise.all(
      blocks.map(async (block) => {
        const url = /url\((https:[^)]+)\)/.exec(block)?.[1];
        return url ? block.replace(url, await load(url)) : "";
      })
    );
    return inlined.join("\n");
  } catch {
    return "";
  }
}

async function main() {
  const supabase = demo ? null : connect();
  const results = supabase ? await realResults(supabase) : await demoResults();
  await mkdir(path.join(outDir, "fitxers"), { recursive: true });

  // Els fitxers es baixen amb un número: el nom no diu de qui són.
  const media = new Map<string, string>();
  const paths = shuffle(results.answers.flatMap((a) => (a.media_path ? [a.media_path] : [])));
  let failed = 0;
  for (const [i, mediaPath] of paths.entries()) {
    const { data, error } = await supabase!.storage.from(PREMIS_BUCKET).download(mediaPath);
    if (error || !data) {
      failed++;
      continue;
    }
    const file = `fitxers/${i + 1}${path.extname(mediaPath)}`;
    await writeFile(path.join(outDir, file), Buffer.from(await data.arrayBuffer()));
    media.set(mediaPath, file);
  }

  const deck = {
    year: PREMIS_YEAR,
    demo,
    sections: PREMIS_SECTIONS.map((section) => ({
      title: section.title,
      questions: results.questions
        .filter((q) => q.section === section.id)
        .map((q) => {
          const votes = results.votes
            .filter((v) => v.question_id === q.id)
            .map((v) => ({ name: premisName(v.name), votes: v.votes }))
            .sort((a, b) => b.votes - a.votes);

          // Una pantalla per foto, vídeo o broma; les llistes, agrupades per autor.
          const groups = new Map<string, { author: string; texts: string[]; file: string | null; byWhatsapp: boolean }>();
          for (const a of results.answers.filter((x) => x.question_id === q.id)) {
            const group = groups.get(a.author) ?? { author: premisName(a.author), texts: [], file: null, byWhatsapp: false };
            if (a.body) group.texts.push(a.body);
            if (a.media_path) group.file = media.get(a.media_path) ?? null;
            if (a.by_whatsapp) group.byWhatsapp = true;
            groups.set(a.author, group);
          }

          return {
            title: q.title,
            emoji: q.emoji,
            kind: q.kind,
            winners: premisWinners(votes),
            votes: votes.map((v) => ({ ...v, color: PERSON_COLORS[v.name] ?? "#8B8878" })),
            comments: results.comments
              .filter((c) => c.question_id === q.id)
              .map((c) => ({ name: premisName(c.name), body: c.body })),
            answers: shuffle([...groups.values()]),
          };
        }),
    })),
  };

  const template = await readFile(path.join(__dirname, "premis-presentacio.html"), "utf8");
  const logo = await readFile(path.join(root, "assets", "title.png"));
  const fonts = await fontCss();
  // En base64 perquè no es llegeixi cap nom si algú obre el fitxer per error.
  const html = template
    .replace("/*FONTS*/", () => fonts)
    .replace("%LOGO%", () => `data:image/png;base64,${logo.toString("base64")}`)
    .replace("%DATA%", () => Buffer.from(JSON.stringify(deck)).toString("base64"));
  const outFile = path.join(outDir, "presentacio.html");
  await writeFile(outFile, html, "utf8");

  console.log(`Presentació ${demo ? "de prova " : ""}creada: ${path.relative(root, outFile)}`);
  console.log(`${results.voters} votants, ${results.questions.length} preguntes, ${media.size} fitxers.`);
  if (failed > 0) console.log(`Atenció: ${failed} fitxers no s'han pogut baixar. Torna-ho a executar.`);
  const pending = results.answers.filter((a) => a.by_whatsapp).length;
  if (pending > 0) console.log(`${pending} fitxers van per WhatsApp: tingueu-los a punt per ensenyar-los a part.`);
  if (!fonts) console.log("Atenció: sense internet, la presentació farà servir una lletra més senzilla.");
  if (!demo) console.log("No l'obris fins al dia de la presentació.");
}

main().catch((e) => {
  console.error(e instanceof SafeError ? e.message : "No s'ha pogut crear la presentació (detall amagat per no revelar resultats).");
  process.exitCode = 1;
});
