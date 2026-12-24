import { getRecentActivity } from "@/app/actions/forum-actions";
import { getPlayerPointsAll } from "@/app/actions/gambling-actions";
import { getForumPosts } from "@/app/actions/forum-post-actions";
import { getCurrentPlayer } from "@/app/actions/auth-actions";
import { getPremisStatus } from "@/app/actions/premis-actions";
import { PREMIS_YEAR } from "@/lib/premis";
import { ActivityFeed } from "@/components/forum/ActivityFeed";
import { PointsLeaderboard } from "@/components/forum/PointsLeaderboard";
import { ForumPosts } from "@/components/forum/ForumPosts";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Award, MessageSquare, Coins, ScrollText, Snowflake } from "lucide-react";
import Link from "next/link";
import { SECRET_SANTA_BUDGET, SECRET_SANTA_EDITION } from "@/lib/secret-santa";

export const dynamic = "force-dynamic";

export default async function ForumPage() {
  const [activity, points, posts, player, premis] = await Promise.all([
    getRecentActivity(30),
    getPlayerPointsAll(),
    getForumPosts(),
    getCurrentPlayer(),
    getPremisStatus(),
  ]);
  const hasVoted = premis?.voters.some((v) => v.id === player?.id && v.submitted);

  return (
    <div className="page-container max-w-4xl">
      <h1 className="page-title flex items-center gap-2 mb-1">
        <MessageSquare size={28} />
        Fòrum del Clun
      </h1>
      <p className="page-subtitle">
        Tot el que passa a la colla, en un sol lloc.
      </p>

      {premis && (
        <Link
          href={`/awards/${PREMIS_YEAR}`}
          className="mb-5 flex items-center gap-4 rounded-medieval border-2 border-medieval-gold bg-medieval-blue px-5 py-4 shadow-medieval transition-transform hover:-translate-y-0.5"
        >
          <span className="text-3xl" aria-hidden>🏆</span>
          <span className="flex-1">
            <span className="block font-cinzel font-bold text-parchment">
              Premis {PREMIS_YEAR}
            </span>
            <span className="block font-garamond text-sm text-parchment">
              {premis.closed
                ? "Votació tancada: els guanyadors, a la presentació"
                : hasVoted
                ? `Ja has votat · ${premis.voters.filter((v) => v.submitted).length} de ${premis.voters.length} fets`
                : "Encara no has enviat els vots"}
            </span>
          </span>
          <Award size={22} className="text-medieval-gold shrink-0" />
        </Link>
      )}

      <Link
        href="/amic-invisible"
        className="mb-5 flex items-center gap-4 rounded-medieval border-2 border-medieval-gold bg-gradient-to-r from-medieval-burgundy to-medieval-brown px-5 py-4 shadow-medieval transition-transform hover:-translate-y-0.5"
      >
        <span className="text-3xl" aria-hidden>🎁</span>
        <span className="flex-1">
          <span className="block font-cinzel font-bold text-parchment">
            Amic invisible {SECRET_SANTA_EDITION}
          </span>
          <span className="block font-garamond text-sm text-parchment/75">
            Descobreix a qui has de fer un regal · {SECRET_SANTA_BUDGET} aprox.
          </span>
        </span>
        <Snowflake size={22} className="text-medieval-gold shrink-0" />
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Main column */}
        <div className="md:col-span-2 flex flex-col gap-5">
          {/* Forum posts */}
          <Card>
            <CardHeader>
              <ScrollText size={16} className="text-medieval-gold" />
              <CardTitle>Missatges</CardTitle>
            </CardHeader>
            <ForumPosts
              posts={posts}
              currentPlayerId={player?.id ?? null}
            />
          </Card>

          {/* Activity feed */}
          <Card>
            <CardHeader>
              <MessageSquare size={16} className="text-medieval-gold" />
              <CardTitle>Activitat Recent</CardTitle>
            </CardHeader>
            <ActivityFeed items={activity} />
          </Card>
        </div>

        {/* Sidebar */}
        <div>
          <Card>
            <CardHeader>
              <Coins size={16} className="text-medieval-gold" />
              <CardTitle>Punts</CardTitle>
            </CardHeader>
            <PointsLeaderboard points={points} />
            <p className="font-garamond text-medieval-stone text-xs mt-3 text-center leading-relaxed">
              1r +8 &middot; 2n +5 &middot; 3r +3 &middot; 4t+ +1
              <br />
              Quedada +4 &middot; Cims &middot; Plans +10
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
