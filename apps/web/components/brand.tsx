import { fr } from '@/messages/fr';

export function Brand() {
  return (
    <div className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.01em]">
      <span className="grid size-[26px] place-items-center rounded-lg bg-ink text-page">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3 1.8v8.4L10 6z" fill="currentColor" />
        </svg>
      </span>
      {fr.appName}
    </div>
  );
}
