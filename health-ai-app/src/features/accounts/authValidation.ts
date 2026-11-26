export type AuthFormMode = 'login' | 'register' | 'change' | 'delete';
export type AuthFormErrors = Partial<Record<'email' | 'password' | 'current' | 'confirmation' | 'agreement', string>>;

export function validateEmail(value: string): string | null {
  const email = value.trim();
  if (!email) return '请输入邮箱';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '请输入有效的邮箱地址';
  return null;
}

export function validateAuthForm(mode: AuthFormMode, email: string, password: string, current = '', agreed = true, confirmation = ''): AuthFormErrors {
  const errors: AuthFormErrors = {};
  if (mode === 'login' || mode === 'register') {
    const emailError = validateEmail(email);
    if (emailError) errors.email = emailError;
  }
  if (mode === 'change' && !current) errors.current = '请输入当前密码';
  if (!password) errors.password = '请输入密码';
  else if (password.length > 128) errors.password = '密码不能超过 128 个字符';
  else if ((mode === 'register' || mode === 'change') && password.length < 12) errors.password = '新密码至少需要 12 个字符';
  if (mode === 'change' && current && password && current === password) errors.password = '新密码不能与当前密码相同';
  if (mode === 'register') {
    if (!confirmation) errors.confirmation = '请再次输入密码';
    else if (password !== confirmation) errors.confirmation = '两次输入的密码不一致';
    if (!agreed) errors.agreement = '请先阅读并同意用户协议和隐私政策';
  }
  return errors;
}
