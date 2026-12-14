import Link from 'next/link';
import { fr } from '@/messages/fr';

/** État vide d'un compte neuf : l'étape de mise en route et son bouton (docs/07 §6). */
export function EmptyState({ text }: { text: string }) {
  return (
    <section className="card flex flex-col items-start gap-4 p-5 desk:p-6">
      <p className="m-0 max-w-[46ch] text-ink-2">{text}</p>
      <Link className="btn btn-pri" href="/importer">
        {fr.empty.import}
      </Link>
    </section>
  );
}
