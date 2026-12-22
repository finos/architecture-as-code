// SPDX-License-Identifier: Apache-2.0

import { beforeAll, describe, expect, it } from 'vitest';
import { corePack, initAllPacks, nodeTypeStyle } from './index.js';

describe('nodeTypeStyle', () => {
  beforeAll(() => initAllPacks());

  it('gives each core type its own colour and icon from the core pack', () => {
    const styles = corePack.nodes.map((n) => nodeTypeStyle(n.typeId));
    expect(new Set(styles.map((s) => s.color)).size).toBe(corePack.nodes.length);
    expect(nodeTypeStyle('database')).toMatchObject({ color: '#10b981', label: 'Database', known: true });
    expect(nodeTypeStyle('database').icon).toBe(corePack.nodes.find((n) => n.typeId === 'database')!.icon);
  });

  it('reads a type in any case, and the database aliases CALM Hub drew before', () => {
    expect(nodeTypeStyle('Database').color).toBe('#10b981');
    expect(nodeTypeStyle('datastore').label).toBe('Database');
  });

  it('gives a pack type the colour and icon of its pack', () => {
    expect(nodeTypeStyle('aws:lambda')).toMatchObject({ color: '#ec7211', label: 'Lambda', known: true });
  });

  it('keeps the colours of interface and external-service, which are not in the core pack', () => {
    expect(nodeTypeStyle('interface').color).toBe('#d946ef');
    expect(nodeTypeStyle('external-service').color).toBe('#ec4899');
    expect(corePack.nodes.map((n) => n.typeId)).not.toContain('interface');
  });

  it('gives any other type, also of an unknown pack, the grey fallback with its own name', () => {
    expect(nodeTypeStyle('mainframe')).toMatchObject({ color: '#64748b', label: 'mainframe', known: false });
    expect(nodeTypeStyle('nopack:thing').known).toBe(false);
  });
});
