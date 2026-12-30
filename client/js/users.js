/* users.js - Admin-only user management tab.
   Uses pure DOM APIs (zero innerHTML), accessible masked Reset Password modal,
   Enable/Disable toggle, and self-account protection. */
(function () {
  const currentUser = () => (window.HAM && window.HAM.user) || {};
  const isAdmin = () => currentUser().role === 'admin';
  if (!isAdmin()) return;

  const userModal = document.getElementById('userModal');
  const userForm = document.getElementById('userForm');
  const errEl = document.getElementById('um_err');

  const resetModal = document.getElementById('resetPwModal');
  const resetForm = document.getElementById('resetPwForm');
  const resetErr = document.getElementById('rp_err');

  let editingUser = null; // null = create mode
  let resetTarget = null;

  function isSelf(u) {
    return String(u.username || '').toLowerCase() === String(currentUser().username || '').toLowerCase();
  }

  function mkBtn(label, cls, fn, disabled = false, title = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm' + (cls ? ' ' + cls : '');
    b.style.marginRight = '6px';
    b.textContent = label;
    b.disabled = disabled;
    if (title) b.title = title;
    b.onclick = fn;
    return b;
  }

  async function load() {
    try {
      const data = await API.get('/api/users');
      const tbody = document.getElementById('userTable');
      tbody.textContent = '';

      data.users.forEach((u) => {
        const self = isSelf(u);
        const tr = document.createElement('tr');

        const tdUser = document.createElement('td');
        const b = document.createElement('b');
        b.textContent = u.username;
        tdUser.appendChild(b);
        if (self) {
          const you = document.createElement('span');
          you.className = 'tag neutral';
          you.style.marginLeft = '6px';
          you.textContent = 'YOU';
          tdUser.appendChild(you);
        }

        const tdDisp = document.createElement('td');
        tdDisp.textContent = u.displayName || '';

        const tdRole = document.createElement('td');
        const roleBadge = document.createElement('span');
        roleBadge.className = 'role-badge';
        roleBadge.textContent = u.role;
        tdRole.appendChild(roleBadge);

        const tdStatus = document.createElement('td');
        const statusTag = document.createElement('span');
        statusTag.className = 'tag ' + (u.disabled ? 'danger' : 'on');
        statusTag.textContent = u.disabled ? 'DISABLED' : 'ACTIVE';
        tdStatus.appendChild(statusTag);

        const tdLogin = document.createElement('td');
        tdLogin.className = 'muted';
        tdLogin.textContent = u.lastLogin ? new Date(u.lastLogin).toLocaleString() : '—';

        const tdActions = document.createElement('td');
        tdActions.appendChild(mkBtn('Edit', '', () => openEdit(u)));
        tdActions.appendChild(mkBtn('Reset PW', '', () => openResetPw(u)));
        tdActions.appendChild(mkBtn(
          u.disabled ? 'Enable' : 'Disable',
          '',
          () => toggleDisabled(u),
          self && !u.disabled,
          self ? 'Current account' : ''
        ));
        tdActions.appendChild(mkBtn(
          'Delete',
          'danger',
          () => del(u),
          self,
          self ? 'Current account cannot be deleted' : ''
        ));

        tr.appendChild(tdUser);
        tr.appendChild(tdDisp);
        tr.appendChild(tdRole);
        tr.appendChild(tdStatus);
        tr.appendChild(tdLogin);
        tr.appendChild(tdActions);
        tbody.appendChild(tr);
      });
    } catch (e) {
      UI.toast('Failed to load users: ' + e.message, 'error');
    }
  }

  function openCreate() {
    editingUser = null;
    document.getElementById('userModalTitle').textContent = 'Add User';
    document.getElementById('um_username').value = '';
    document.getElementById('um_username').disabled = false;
    document.getElementById('um_display').value = '';
    document.getElementById('um_role').value = 'normal';
    document.getElementById('um_password').value = '';
    document.getElementById('um_password').required = true;
    document.getElementById('um_pwWrap').classList.remove('hidden');
    document.getElementById('um_disabledWrap').classList.add('hidden');
    errEl.textContent = '';
    UI.openModal(userModal, document.getElementById('um_username'));
  }

  function openEdit(u) {
    const self = isSelf(u);
    editingUser = u.username;
    document.getElementById('userModalTitle').textContent = 'Edit ' + u.username;
    document.getElementById('um_username').value = u.username;
    document.getElementById('um_username').disabled = true;
    document.getElementById('um_display').value = u.displayName || '';
    document.getElementById('um_role').value = u.role;
    document.getElementById('um_password').value = '';
    document.getElementById('um_password').required = false;
    document.getElementById('um_pwWrap').classList.add('hidden');
    document.getElementById('um_disabledWrap').classList.toggle('hidden', self);
    document.getElementById('um_disabled').checked = !!u.disabled;
    errEl.textContent = '';
    UI.openModal(userModal, document.getElementById('um_display'));
  }

  userForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    errEl.textContent = '';
    const username = document.getElementById('um_username').value.trim();
    const displayName = document.getElementById('um_display').value.trim();
    const role = document.getElementById('um_role').value;
    const password = document.getElementById('um_password').value;
    try {
      if (editingUser) {
        const body = { role, displayName };
        if (!document.getElementById('um_disabledWrap').classList.contains('hidden')) {
          body.disabled = document.getElementById('um_disabled').checked;
        }
        await API.put('/api/users/' + encodeURIComponent(editingUser), body);
        UI.toast(`Updated user "${editingUser}".`, 'ok');
      } else {
        if (!username || password.length < 6) {
          errEl.textContent = 'Username and a password (min 6 characters) are required.';
          return;
        }
        await API.post('/api/users', { username, password, role, displayName });
        UI.toast(`Created user "${username}".`, 'ok');
      }
      UI.closeModal(userModal);
      load();
    } catch (e) {
      errEl.textContent = e.message;
    }
  });

  function openResetPw(u) {
    resetTarget = u.username;
    document.getElementById('resetPwUserNote').textContent = `Set a new password for "${u.username}". Active sessions for this account will be signed out immediately.`;
    document.getElementById('rp_pw1').value = '';
    document.getElementById('rp_pw2').value = '';
    resetErr.textContent = '';
    UI.openModal(resetModal, document.getElementById('rp_pw1'));
  }

  resetForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    resetErr.textContent = '';
    const p1 = document.getElementById('rp_pw1').value;
    const p2 = document.getElementById('rp_pw2').value;
    if (p1.length < 6) { resetErr.textContent = 'Password must be at least 6 characters.'; return; }
    if (p1 !== p2) { resetErr.textContent = 'Passwords do not match.'; return; }
    try {
      await API.post('/api/users/' + encodeURIComponent(resetTarget) + '/reset-password', { newPassword: p1 });
      UI.closeModal(resetModal);
      resetForm.reset();
      UI.toast(`Password reset for "${resetTarget}".`, 'ok');
    } catch (e) {
      resetErr.textContent = e.message;
    }
  });

  async function toggleDisabled(u) {
    const nextDisabled = !u.disabled;
    if (nextDisabled) {
      const ok = await UI.confirm({
        title: `Disable "${u.username}"?`,
        message: `Disable account "${u.username}"?`,
        detail: 'Any active dashboard sessions for this user will be disconnected immediately.',
        confirmText: 'Disable Account',
        danger: true
      });
      if (!ok) return;
    }
    try {
      await API.put('/api/users/' + encodeURIComponent(u.username), { disabled: nextDisabled });
      UI.toast(`${nextDisabled ? 'Disabled' : 'Enabled'} "${u.username}".`, 'ok');
      load();
    } catch (e) {
      UI.toast(e.message, 'error');
    }
  }

  async function del(u) {
    const ok = await UI.confirm({
      title: `Delete "${u.username}"?`,
      message: `Permanently delete user "${u.username}"?`,
      detail: 'This cannot be undone and immediately disconnects any open session.',
      confirmText: 'Delete User',
      danger: true
    });
    if (!ok) return;
    try {
      await API.del('/api/users/' + encodeURIComponent(u.username));
      UI.toast(`Deleted user "${u.username}".`, 'ok');
      load();
    } catch (e) {
      UI.toast(e.message, 'error');
    }
  }

  document.getElementById('addUserBtn').onclick = openCreate;
  document.getElementById('tabBtn-users').addEventListener('click', load);
  load();
})();
