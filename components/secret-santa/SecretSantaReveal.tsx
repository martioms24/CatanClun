"use client";

import { useEffect, useRef, useState } from "react";
import { markSecretSantaRevealed } from "@/app/actions/secret-santa-actions";
import { SECRET_SANTA_BUDGET, type SecretSantaInfo } from "@/lib/secret-santa";
import { cn } from "@/lib/utils";

type Stage = "idle" | "shaking" | "opening" | "rolling" | "done";

const CONFETTI_COLORS = ["#D4AF37", "#722F37", "#2D5A27", "#F5E6C8", "#2E4A6B", "#E53E3E"];

type ConfettiPiece = {
  x: number;
  y: number;
  r: number;
  color: string;
  delay: number;
  w: number;
  h: number;
};

function makeConfetti(n: number): ConfettiPiece[] {
  return Array.from({ length: n }, () => {
    const angle = Math.random() * Math.PI * 2;
    const dist = 90 + Math.random() * 170;
    return {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist - 60,
      r: Math.random() * 720 - 360,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      delay: Math.random() * 120,
      w: 5 + Math.random() * 6,
      h: 8 + Math.random() * 8,
    };
  });
}

// Flocs de neu amb posicions deterministes (sense Math.random) per evitar
// diferències entre servidor i client.
const SNOWFLAKES = Array.from({ length: 14 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: (i * 0.7) % 6,
  duration: 6 + ((i * 1.3) % 5),
  size: 10 + ((i * 5) % 10),
}));

export function SecretSantaReveal({
  info,
  onRevealed,
}: {
  info: SecretSantaInfo;
  onRevealed?: () => void;
}) {
  const [stage, setStage] = useState<Stage>(info.revealed ? "done" : "idle");
  const [rollingName, setRollingName] = useState<string>("");
  const [confetti, setConfetti] = useState<ConfettiPiece[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  function later(fn: () => void, ms: number) {
    timers.current.push(setTimeout(fn, ms));
  }

  function start() {
    if (stage !== "idle" && stage !== "done") return;
    setConfetti([]);
    setStage("shaking");

    later(() => setStage("opening"), 1100);

    later(() => {
      setStage("rolling");
      const pool = info.decoyNames.length > 0 ? info.decoyNames : [info.receiverName];
      const steps = 22;
      let elapsed = 0;
      let last = "";
      for (let i = 0; i < steps; i++) {
        // Cada canvi de nom és una mica més lent que l'anterior.
        elapsed += 55 + Math.pow(i / steps, 2.4) * 380;
        let name = pool[Math.floor(Math.random() * pool.length)];
        if (pool.length > 1 && name === last) {
          name = pool[(pool.indexOf(name) + 1) % pool.length];
        }
        last = name;
        later(() => setRollingName(name), elapsed);
      }
      later(() => {
        setRollingName(info.receiverName);
        setStage("done");
        setConfetti(makeConfetti(60));
        if (!info.revealed) {
          markSecretSantaRevealed();
          onRevealed?.();
        }
      }, elapsed + 450);
    }, 1800);
  }

  const boxOpen = stage === "opening" || stage === "rolling" || stage === "done";

  return (
    <div className="relative overflow-hidden rounded-medieval border-2 border-medieval-gold bg-gradient-to-b from-medieval-dark via-medieval-brown to-medieval-dark px-5 py-8 text-center shadow-medieval-lg">
      {/* Neu */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {SNOWFLAKES.map((s, i) => (
          <span
            key={i}
            className="ss-snow absolute -top-6 text-parchment/40"
            style={{
              left: `${s.left}%`,
              fontSize: s.size,
              animationDelay: `${s.delay}s`,
              animationDuration: `${s.duration}s`,
            }}
          >
            ❄
          </span>
        ))}
      </div>

      <div className="relative">
        <p className="font-cinzel text-medieval-gold text-xs tracking-[0.3em] uppercase mb-1">
          Catan Clun · Nadal {new Date().getFullYear()}
        </p>
        <h2 className="font-cinzel text-parchment text-2xl sm:text-3xl font-bold mb-6">
          Amic invisible
        </h2>

        {/* Zona del nom */}
        <div className="h-24 flex flex-col items-center justify-end mb-2">
          {stage === "rolling" && (
            <span
              key={rollingName}
              className="ss-roll font-cinzel text-3xl sm:text-4xl font-bold text-parchment/80"
            >
              {rollingName}
            </span>
          )}
          {stage === "done" && (
            <>
              <span className="font-garamond text-parchment/70 text-base mb-1">
                Has de fer un regal a…
              </span>
              <span
                className="ss-name-pop font-cinzel text-4xl sm:text-5xl font-bold text-medieval-gold"
                style={{ textShadow: `0 0 18px ${info.receiverColor}, 0 0 36px ${info.receiverColor}80` }}
              >
                {info.receiverName}
              </span>
            </>
          )}
        </div>

        {/* Regal */}
        <div className="relative mx-auto h-44 w-44 flex items-end justify-center">
          {boxOpen && <div aria-hidden className="ss-rays absolute left-1/2 top-12 h-64 w-64 -translate-x-1/2 -translate-y-1/2" />}

          {/* Confeti */}
          {confetti.length > 0 && (
            <div aria-hidden className="pointer-events-none absolute left-1/2 top-16">
              {confetti.map((c, i) => (
                <span
                  key={i}
                  className="ss-confetti absolute rounded-sm"
                  style={
                    {
                      width: c.w,
                      height: c.h,
                      background: c.color,
                      animationDelay: `${c.delay}ms`,
                      "--x": `${c.x}px`,
                      "--y": `${c.y}px`,
                      "--r": `${c.r}deg`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
          )}

          <div
            className={cn(
              "relative h-32 w-36",
              stage === "idle" && "ss-bob",
              stage === "shaking" && "ss-shake"
            )}
          >
            {/* Tapa */}
            <div
              className={cn(
                "absolute -top-5 left-1/2 z-10 h-9 w-40 -translate-x-1/2 rounded-sm bg-medieval-burgundy border-2 border-medieval-gold/70 shadow-medieval",
                boxOpen && "ss-lid-off"
              )}
            >
              <div className="absolute inset-y-0 left-1/2 w-5 -translate-x-1/2 bg-medieval-gold" />
              {/* Llaç */}
              <div className="absolute -top-6 left-1/2 -translate-x-1/2 flex">
                <span className="block h-7 w-9 rounded-full border-[5px] border-medieval-gold -rotate-[25deg]" />
                <span className="block h-7 w-9 rounded-full border-[5px] border-medieval-gold rotate-[25deg] -ml-2" />
              </div>
            </div>
            {/* Caixa */}
            <div className="absolute inset-0 top-3 rounded-sm bg-[#8B2E3A] border-2 border-medieval-gold/70 shadow-medieval-lg overflow-hidden">
              <div className="absolute inset-y-0 left-1/2 w-5 -translate-x-1/2 bg-medieval-gold" />
              <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent" />
            </div>
          </div>
        </div>

        {/* Peu */}
        <div className="mt-6 min-h-[88px] flex flex-col items-center gap-3">
          {stage === "idle" && (
            <button
              onClick={start}
              className="ss-glow inline-flex items-center gap-2 rounded-medieval border-2 border-medieval-gold bg-medieval-gold px-6 py-3 font-cinzel font-bold text-medieval-dark transition-transform active:scale-95"
            >
              🎁 Descobreix qui t&apos;ha tocat
            </button>
          )}
          {(stage === "shaking" || stage === "opening" || stage === "rolling") && (
            <p className="font-garamond italic text-parchment/70">
              {stage === "shaking" ? "Remenant el sac del pare Noel…" : "I el teu amic invisible és…"}
            </p>
          )}
          {stage === "done" && (
            <>
              <p className="ss-fade-in font-garamond text-parchment text-lg">
                Pressupost: <strong className="text-medieval-gold">{SECRET_SANTA_BUDGET}</strong> aprox.
              </p>
              <p className="ss-fade-in font-garamond text-parchment/60 text-sm">
                Que no se n&apos;assabenti ningú 🤫
              </p>
              <button
                onClick={start}
                className="font-cinzel text-xs text-parchment/50 hover:text-medieval-gold underline underline-offset-4 transition-colors"
              >
                Torna a obrir el regal
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
