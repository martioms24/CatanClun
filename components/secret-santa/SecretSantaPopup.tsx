"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { SecretSantaReveal } from "./SecretSantaReveal";
import { SECRET_SANTA_EDITION, type SecretSantaInfo } from "@/lib/secret-santa";

const DISMISS_KEY = `amic-invisible-${SECRET_SANTA_EDITION}-tancat`;

/**
 * Surt en entrar a l'app mentre no hagis descobert el teu amic invisible.
 * Si el tanques sense obrir-lo, no torna a sortir fins a la propera sessió
 * del navegador. Sempre el pots tornar a veure a /amic-invisible.
 */
export function SecretSantaPopup({ info }: { info: SecretSantaInfo }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    if (info.revealed) return;
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch {}
    if (!dismissed) setOpen(true);
  }, [info.revealed]);

  function close() {
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setOpen(false);
  }

  if (!open || pathname === "/amic-invisible") return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-medieval-dark/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Amic invisible"
      onClick={close}
    >
      <div className="ss-modal-in relative w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={close}
          aria-label="Tanca"
          className="absolute right-3 top-3 z-10 rounded-full p-1.5 text-parchment/70 hover:bg-parchment/10 hover:text-parchment transition-colors"
        >
          <X size={20} />
        </button>
        <SecretSantaReveal info={info} />
        <p className="mt-3 text-center font-garamond text-sm text-parchment/80">
          Ho pots tornar a veure quan vulguis a{" "}
          <Link href="/amic-invisible" onClick={close} className="text-medieval-gold underline underline-offset-2">
            Amic invisible
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
