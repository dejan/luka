import { describe, expect, test } from 'bun:test';
import { accessMessage, copiedMessage, grantFailedMessage, joinCommand } from './portAccess';

describe('USB port permission', () => {
  test('someone outside the group is told which group, why the password, and that there is another way', () => {
    const out = accessMessage({ ok: false, group: 'uucp', needsRestart: false });
    expect(out).toContain('"uucp" group');
    expect(out).toContain('password because changing groups needs an administrator');
    expect(out).toContain('terminal');
  });
  test('copying the command says what to do with it', () => {
    expect(copiedMessage('dialout')).toContain('sudo usermod -aG dialout $USER');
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
