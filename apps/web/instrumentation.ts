// Appelé une fois au démarrage du serveur Next : refuse de démarrer sans configuration complète.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { checkStartup } = await import('./server/startup');
  checkStartup();
}
