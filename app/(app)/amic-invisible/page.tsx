import { getMySecretSanta } from "@/app/actions/secret-santa-actions";
import { SecretSantaReveal } from "@/components/secret-santa/SecretSantaReveal";
import { SECRET_SANTA_BUDGET } from "@/lib/secret-santa";
import { Snowflake } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AmicInvisiblePage() {
  const info = await getMySecretSanta();

  return (
    <div className="page-container max-w-xl">
      <h1 className="page-title flex items-center gap-2 mb-1">
        <Snowflake size={28} />
        Amic invisible
      </h1>
      <p className="page-subtitle">
        El sorteig és automàtic i secret: només tu pots veure a qui t&apos;ha tocat.
        Pressupost d&apos;uns {SECRET_SANTA_BUDGET}.
      </p>

      {info ? (
        <SecretSantaReveal info={info} />
      ) : (
        <p className="font-garamond text-medieval-stone">
          Encara no s&apos;ha pogut fer el sorteig. Torna-ho a provar d&apos;aquí a una estona.
        </p>
      )}
    </div>
  );
}
