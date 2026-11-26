import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAuthForm, validateEmail } from '../src/features/accounts/authValidation.ts';

test('email validation trims input and rejects malformed addresses', () => {
  assert.equal(validateEmail(' person@example.com '), null);
  assert.equal(validateEmail(''), '请输入邮箱');
  assert.ok(validateEmail('invalid@'));
});

test('login validates credentials; agreement status is checked after authentication', () => {
  assert.deepEqual(validateAuthForm('login', '', '', '', false), { email: '请输入邮箱', password: '请输入密码' });
  assert.deepEqual(validateAuthForm('login', 'person@example.com', 'short', '', false), {});
  assert.deepEqual(validateAuthForm('login', 'person@example.com', 'short', '', true), {});
});

test('registration enforces password length, confirmation and explicit agreement', () => {
  assert.deepEqual(validateAuthForm('register', 'person@example.com', 'short', '', false), {
    password: '新密码至少需要 12 个字符', confirmation: '请再次输入密码', agreement: '请先阅读并同意用户协议和隐私政策',
  });
  assert.deepEqual(validateAuthForm('register', 'person@example.com', 'a-secure-password', '', true, 'a-secure-password '), {
    confirmation: '两次输入的密码不一致',
  });
  const longPassword = 'x'.repeat(129);
  assert.deepEqual(validateAuthForm('register', 'person@example.com', longPassword, '', true, longPassword), {
    password: '密码不能超过 128 个字符',
  });
  assert.deepEqual(validateAuthForm('register', 'person@example.com', 'a-secure-password', '', true, 'a-secure-password'), {});
});

test('password change requires a distinct new password', () => {
  assert.deepEqual(validateAuthForm('change', '', 'same-password', 'same-password'), { password: '新密码不能与当前密码相同' });
  assert.deepEqual(validateAuthForm('change', '', 'new-secure-password', 'old-secure-password'), {});
});
