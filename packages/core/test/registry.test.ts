import { describe, expect, it } from 'vitest';
import { channelAdapters } from '../src/channels/registry';

describe('registre des canaux : ce que les écrans lisent', () => {
  it('une teinte par canal, jamais la même deux fois', () => {
    const hues = channelAdapters.map((a) => a.hue);
    expect(new Set(hues).size).toBe(hues.length);
  });

  it('un tutoriel de connexion si et seulement si le canal se connecte par clé', () => {
    for (const adapter of channelAdapters) {
      expect(adapter.connectTutorial !== undefined).toBe(adapter.api !== undefined);
    }
  });

  it('le tutoriel fait cocher exactement les autorisations demandées, 3 à 5 étapes', () => {
    for (const adapter of channelAdapters) {
      const tutorial = adapter.connectTutorial;
      if (!tutorial || !adapter.api) continue;
      const checked = tutorial.steps.flatMap((s) => s.checklist ?? []).map((c) => c.code);
      expect(checked).toEqual([...adapter.api.requiredScopes]);
      expect(tutorial.steps.length).toBeGreaterThanOrEqual(3);
      expect(tutorial.steps.length).toBeLessThanOrEqual(5);
      for (const step of tutorial.steps) {
        if (step.link) expect(step.link.url).toMatch(/^https:\/\//);
      }
    }
  });
});
