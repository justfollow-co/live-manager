import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { readWorkspace, requireReadyUser } from '@/server/session';

/** Gabarit de l'application : on n'y entre qu'avec une boutique prête (choix tranché, démarrage fini). */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireReadyUser();
  const workspace = await readWorkspace(user);
  return <Shell shopName={workspace.name}>{children}</Shell>;
}
