import { describe, expect, test } from 'bun:test';
import { accessMessage, grantFailedMessage, joinCommand } from './portAccess';

describe('USB port permission', () => {
  test('someone outside the group is asked to allow it', () => {
    expect(accessMessage({ ok: false, group: 'dialout', needsRestart: false })).toContain('Press Allow');
  });
  test('someone who joined but has not logged in again is told to restart, not to join again', () => {
    const out = accessMessage({ ok: false, group: 'dialout', needsRestart: true });
    expect(out).toContain('Restart');
    expect(out).not.toContain('Allow');
  });
  test('the command by hand names the group the port belongs to', () => {
    expect(joinCommand('uucp')).toBe('sudo usermod -aG uucp $USER');
    expect(grantFailedMessage('The password wasn\'t given, so nothing was changed.', 'uucp')).toContain('usermod -aG uucp');
  });
});
