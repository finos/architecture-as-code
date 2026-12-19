// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { labelLines } from './card.js';

// Each character 10px wide.
const measure = (text: string) => text.length * 10;

describe('labelLines', () => {
  it('wraps at the spaces, keeping as many words on a line as fit', () => {
    expect(labelLines('Order Service API', 130, measure)).toEqual(['Order Service', 'API']);
  });

  it('breaks a word too long for a line where it reaches the end', () => {
    expect(labelLines('Go Reconciliation', 50, measure)).toEqual(['Go', 'Recon', 'cilia', 'tion']);
  });

  it('gives one empty line for an empty label', () => {
    expect(labelLines('', 100, measure)).toEqual(['']);
  });
});
