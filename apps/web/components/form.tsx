import type { ReactNode } from 'react';

/** Champ libellé (libellé au-dessus, aide en dessous). */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

/** Une seule note d'erreur, lue par les lecteurs d'écran. */
export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <div role="alert" className="note">
      {children}
    </div>
  );
}

/** Écran plein centré : connexion, démarrage, écran de choix. */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center overflow-auto bg-page p-5">
      <div className="flex w-full max-w-[520px] flex-col gap-[22px]">{children}</div>
    </main>
  );
}

export function ScreenTitle({ children }: { children: ReactNode }) {
  return (
    <h1
      tabIndex={-1}
      className="m-0 text-2xl leading-[1.15] font-semibold tracking-[-0.03em] outline-none desk:text-[28px]"
    >
      {children}
    </h1>
  );
}
