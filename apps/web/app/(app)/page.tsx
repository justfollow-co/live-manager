import Link from 'next/link';
import { fr } from '@/messages/fr';
import { requireReadyUser } from '@/server/session';
import { ConfirmEmail } from './confirm-email';

export const metadata = { title: `${fr.nav.home} · ${fr.appName}` };

/**
 * Accueil d'un compte neuf : « À faire » n'existe que s'il y a quelque chose à faire (ici, confirmer l'adresse) ;
 * les chiffres sont remplacés par l'étape de mise en route (docs/07 §2 et §6).
 */
export default async function HomePage() {
  const user = await requireReadyUser();
  return (
    <div className="flex flex-col gap-4">
      {user.emailVerified ? null : (
        <section className="card" aria-labelledby="todo-h">
          <h2
            id="todo-h"
            className="m-0 px-5 pt-[18px] text-[15px] font-semibold tracking-[-0.01em]"
          >
            {fr.home.todo}
          </h2>
          <ConfirmEmail email={user.email} />
        </section>
      )}
      <section className="card flex flex-col items-start gap-3 p-5" aria-labelledby="setup-h">
        <h2 id="setup-h" className="m-0 text-[15px] font-semibold tracking-[-0.01em]">
          {fr.home.setup}
        </h2>
        <div className="flex flex-col gap-1">
          <span className="font-medium">{fr.home.importSales}</span>
          <span className="text-[13px] text-muted">{fr.home.importSalesHint}</span>
        </div>
        <Link className="btn btn-pri" href="/importer">
          {fr.home.import}
        </Link>
      </section>
    </div>
  );
}
