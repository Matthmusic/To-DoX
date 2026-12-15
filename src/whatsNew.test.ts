import { describe, it, expect } from 'vitest';
import { whatsNewFor, baseVersion, latestWhatsNew } from './whatsNew';

describe('whatsNew', () => {
  it('trouve la vidéo de la version, préversions comprises', () => {
    expect(baseVersion('2.8.7-dev.3')).toBe('2.8.7');
    expect(whatsNewFor('2.8.7')?.video).toBe('whats-new/2.8.7.webm');
    expect(whatsNewFor('2.8.7-beta.1')?.version).toBe('2.8.7');
  });
  it('rien pour une version sans vidéo', () => {
    expect(whatsNewFor('2.8.5')).toBeNull();
    expect(latestWhatsNew()).not.toBeNull();
  });
});
