// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { estimateTextWidth, fitText, labelLines } from './card.js';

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

describe('estimateTextWidth', () => {
  it('gives capitals and wide letters more room than a flat average, so that a name of capitals still fits', () => {
    expect(estimateTextWidth('AWS IAM SSO WWW API', 14)).toBeGreaterThan(19 * 14 * 0.6);
    expect(estimateTextWidth('WWW', 14)).toBeGreaterThan(estimateTextWidth('iii', 14) * 2);
  });
});

describe('fitText', () => {
  it('cuts the text to the room with an ellipsis, and leaves a text that fits', () => {
    expect(fitText('Reconciliation', 60, measure)).toBe('Recon…');
    expect(fitText('Orders', 60, measure)).toBe('Orders');
  });
});
