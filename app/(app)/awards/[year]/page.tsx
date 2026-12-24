import { notFound } from "next/navigation";
import { getAwardsForYear, AVAILABLE_YEARS } from "@/lib/awards-data";
import { Card } from "@/components/ui/Card";
import { AwardsView } from "@/components/awards/AwardsView";
import { PremisBallot } from "@/components/awards/PremisBallot";
import { getCurrentPlayer } from "@/app/actions/auth-actions";
import { getPremisBallot, getPremisStatus } from "@/app/actions/premis-actions";
import { createClient } from "@/lib/supabase/server";
import type { PremisStatus } from "@/lib/premis";
import { Award } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AwardsYearPage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const { year: yearStr } = await params;
  const year = parseInt(yearStr, 10);

  if (!AVAILABLE_YEARS.includes(year as (typeof AVAILABLE_YEARS)[number])) {
    notFound();
  }

  const data = getAwardsForYear(year);
  if (!data) notFound();

  // Els anys sense dades fixes es voten a l'app.
  const status = data.comingSoon ? await getPremisStatus(year) : null;

  return (
    <div className="page-container max-w-2xl">
      <h1 className="page-title flex items-center gap-2 mb-1">
        <Award size={28} />
        Premis {year}
      </h1>
      <p className="page-subtitle">
        {!status
          ? "Votacions anuals del Catan Clun — resultats oficials."
          : status.closed
          ? "Gràcies per votar."
          : "Contesta-ho tot. Es desa sol: pots parar i continuar més tard."}
      </p>
      {status ? <PremisVoting year={year} status={status} /> : <AwardsView data={data} />}
    </div>
  );
}

async function PremisVoting({ year, status }: { year: number; status: PremisStatus }) {
  if (status.closed) {
    return (
      <Card variant="gold" className="py-10 text-center">
        <p className="mb-2 text-4xl" aria-hidden>
          🤫
        </p>
        <h2 className="font-cinzel text-xl font-bold text-medieval-dark">Votació tancada</h2>
        <p className="font-garamond text-lg text-medieval-brown">
          Els guanyadors són secrets fins al dia de la presentació.
        </p>
      </Card>
    );
  }

  const supabase = await createClient();
  const [player, { questions, ballot }, { data: candidates }] = await Promise.all([
    getCurrentPlayer(),
    getPremisBallot(year),
    supabase.from("players").select("id, name").order("name"),
  ]);
  if (!player) {
    return (
      <p className="font-garamond text-medieval-brown">
        El teu compte no està vinculat a cap jugador i no pots votar.
      </p>
    );
  }

  return (
    <PremisBallot
      questions={questions}
      candidates={candidates ?? []}
      myId={player.id}
      status={status}
      initial={ballot}
    />
  );
}
