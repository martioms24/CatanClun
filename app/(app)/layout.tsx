import { Navbar } from "@/components/layout/Navbar";
import { getCurrentPlayer } from "@/app/actions/auth-actions";
import { getMySecretSanta } from "@/app/actions/secret-santa-actions";
import { SecretSantaPopup } from "@/components/secret-santa/SecretSantaPopup";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [player, secretSanta] = await Promise.all([
    getCurrentPlayer(),
    getMySecretSanta(),
  ]);

  return (
    <div className="min-h-dvh flex flex-col">
      <Navbar playerName={player?.name} playerId={player?.id} />
      <main className="flex-1">{children}</main>
      {secretSanta && <SecretSantaPopup info={secretSanta} />}
      <footer className="border-t-2 border-medieval-brown/20 py-3 text-center">
        <p className="font-garamond text-medieval-stone text-xs">
          ⚔️ Catan Clun — Registre de Carcassonne ✦ {new Date().getFullYear()}
        </p>
      </footer>
    </div>
  );
}
