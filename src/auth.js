export function mountAuth({ onSuccess, onClick, invite = '' } = {}) {
  const root = document.querySelector('#authDialog');
  if (!root) return { open() {}, resume: () => 'login' };
  const $ = selector => root.querySelector(selector);
  const steps = {
    login: ['#authLoginForm', '登录', '使用账号和密码登录。'],
    reset: ['#authResetForm', '重置密码', '通过手机号验证后，设置一个新密码。'],
    register: ['#authRegisterForm', '注册', '使用手机号注册。验证通过后需要设置密码。'],
    password: ['#authSetPasswordForm', '设置密码', '密码设置完成后，会为你生成头像。'],
    avatar: ['#authSignupAvatarForm', '选择头像', '这是生成的头像。可以换一张，或上传自己的图片。确认后才会登录。'],
  };
  let ticket = '';
  let resetTicket = '';
  let step = 'login';
  let previewURL = '';
  const click = () => { if (onClick) onClick(); };
  const error = (selector, message) => { const node = $(selector); if (node) node.textContent = message || ''; };
  async function postJSON(path, data) {
    const response = await fetch('/api/' + path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || '请求失败');
    return payload;
  }
  function showAvatar(svg) {
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = '';
    $('#signupAvatar').src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function show(next) {
    step = steps[next] ? next : 'login';
    Object.values(steps).forEach(([form]) => { $(form).hidden = true; });
    const [form, title, lead] = steps[step];
    $(form).hidden = false;
    $('#authTitle').textContent = title;
    $('#authLead').textContent = lead;
  }
  function open(next) {
    show(next);
    if (!root.open) root.showModal();
  }
  function resume() {
    return ticket && (step === 'password' || step === 'avatar') ? step : 'login';
  }
  async function finish(user) {
    ticket = '';
    resetTicket = '';
    ['#authLoginForm', '#authResetForm', '#authRegisterForm', '#authSetPasswordForm', '#authSignupAvatarForm'].forEach(selector => $(selector).reset());
    show('login');
    root.close();
    if (onSuccess) await onSuccess(user);
  }
  $('#closeAuth').addEventListener('click', () => root.close());
  root.addEventListener('click', event => { if (event.target === root) root.close(); });
  $('#forgotPassword').addEventListener('click', () => open('reset'));
  $('#openRegister').addEventListener('click', () => open('register'));
  root.querySelectorAll('[data-auth="login"]').forEach(button => button.addEventListener('click', () => open('login')));
  root.querySelectorAll('[data-send]').forEach(button => button.addEventListener('click', async () => {
    const purpose = button.dataset.send;
    const form = purpose === 'reset' ? $('#authResetForm') : $('#authRegisterForm');
    const errorId = purpose === 'reset' ? '#authResetError' : '#authRegisterError';
    const phone = form.phone.value.trim();
    error(errorId, '');
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      error(errorId, '请输入正确的手机号');
      return;
    }
    button.disabled = true;
    try {
      await postJSON('sms', { phone, purpose });
      let left = 60;
      button.textContent = '60 秒后重试';
      const timer = window.setInterval(() => {
        left -= 1;
        button.textContent = left > 0 ? `${left} 秒后重试` : '获取验证码';
        if (left <= 0) {
          clearInterval(timer);
          button.disabled = false;
        }
      }, 1000);
      click();
    } catch (reason) {
      error(errorId, reason.message);
      button.disabled = false;
    }
  }));
  $('#authLoginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    error('#authLoginError', '');
    button.disabled = true;
    try {
      const user = await postJSON('login', { username: form.account.value.trim(), password: form.password.value });
      click();
      await finish(user);
    } catch (reason) {
      error('#authLoginError', reason.message);
    } finally {
      button.disabled = false;
    }
  });
  $('#authResetForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    error('#authResetError', '');
    if (form.password.value !== form.confirm.value) {
      error('#authResetError', '两次输入的密码不一致');
      return;
    }
    button.disabled = true;
    try {
      if (!resetTicket) {
        const payload = await postJSON('phone/verify', { phone: form.phone.value.trim(), code: form.code.value.trim(), purpose: 'reset' });
        resetTicket = payload.ticket;
      }
      await postJSON('phone/password', { ticket: resetTicket, password: form.password.value });
      resetTicket = '';
      form.reset();
      open('login');
      $('#authLead').textContent = '密码已重置，请使用新密码登录。';
      click();
    } catch (reason) {
      error('#authResetError', reason.message);
    } finally {
      button.disabled = false;
    }
  });
  $('#authRegisterForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    error('#authRegisterError', '');
    button.disabled = true;
    try {
      const payload = await postJSON('phone/verify', { phone: form.phone.value.trim(), code: form.code.value.trim(), purpose: 'register' });
      ticket = payload.ticket;
      open('password');
      click();
    } catch (reason) {
      error('#authRegisterError', reason.message);
    } finally {
      button.disabled = false;
    }
  });
  $('#authSetPasswordForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    error('#authSetPasswordError', '');
    if (form.password.value !== form.confirm.value) {
      error('#authSetPasswordError', '两次输入的密码不一致');
      return;
    }
    button.disabled = true;
    try {
      const payload = await postJSON('phone/password', { ticket, password: form.password.value });
      showAvatar(payload.avatar);
      open('avatar');
      click();
    } catch (reason) {
      error('#authSetPasswordError', reason.message);
    } finally {
      button.disabled = false;
    }
  });
  $('#regenAvatar').addEventListener('click', async () => {
    const button = $('#regenAvatar');
    error('#authSignupAvatarError', '');
    button.disabled = true;
    try {
      const payload = await postJSON('phone/avatar', { ticket });
      showAvatar(payload.avatar);
      click();
    } catch (reason) {
      error('#authSignupAvatarError', reason.message);
    } finally {
      button.disabled = false;
    }
  });
  $('#signupAvatarFile').addEventListener('change', async () => {
    const file = $('#signupAvatarFile').files[0];
    error('#authSignupAvatarError', '');
    if (!file) return;
    const body = new FormData();
    body.append('ticket', ticket);
    body.append('file', file);
    try {
      const response = await fetch('/api/phone/avatar', { method: 'POST', credentials: 'same-origin', body });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || '头像上传失败');
      if (previewURL) URL.revokeObjectURL(previewURL);
      previewURL = URL.createObjectURL(file);
      $('#signupAvatar').src = previewURL;
      click();
    } catch (reason) {
      error('#authSignupAvatarError', reason.message);
    }
  });
  $('#authSignupAvatarForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    error('#authSignupAvatarError', '');
    button.disabled = true;
    try {
      const body = { ticket };
      if (invite) body.invite = invite;
      const payload = await postJSON('phone/finish', body);
      click();
      await finish(payload.user);
    } catch (reason) {
      error('#authSignupAvatarError', reason.message);
    } finally {
      button.disabled = false;
    }
  });
  return { open, resume };
}
