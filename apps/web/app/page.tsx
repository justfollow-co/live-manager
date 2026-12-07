import { fr } from '@/messages/fr';

export default function HomePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 p-6">
      <h1 className="text-2xl font-semibold tracking-tight">{fr.home.title}</h1>
      <p className="text-sm opacity-70">{fr.home.status}</p>
    </main>
  );
}
