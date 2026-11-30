import { describe, expect, it } from 'vitest';
import { CLI_NAME, helpText } from '../../src/core/version.js';

describe('helpText', () => {
  it('mentions the CLI name and version', () => {
    const text = helpText('1.2.3');
    expect(text).toContain(CLI_NAME);
    expect(text).toContain('1.2.3');
  });

  it('states that the tool is pre-development', () => {
    expect(helpText('0.0.0')).toContain('pre-development');
  });
});
