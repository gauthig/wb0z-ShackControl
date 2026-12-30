/* theme.js - Appearance tab: per-browser personal theme selector for all users,
   admin-only global theme editor & station default management.
   All DOM updates use textContent / DOM APIs (zero innerHTML). */
(function () {
  const COLOR_KEYS = [
    ['bg', 'Background'], ['surface', 'Surface'], ['surface2', 'Surface 2'],
    ['border', 'Border'], ['text', 'Text'], ['text-muted', 'Muted Text'],
    ['primary', 'Primary'], ['primary-text', 'Primary Text'], ['accent', 'Accent'],
    ['success', 'Success'], ['warning', 'Warning'], ['danger', 'Danger'],
    ['gauge-track', 'Gauge Track']
  ];

  let themesData = { active: '', themes: {} };
  let previewDirty = false;
  const msg = document.getElementById('themeMsg');
  const isAdmin = () => !!(window.HAM && window.HAM.user && window.HAM.user.role === 'admin');

  function getEffectiveThemeId() {
    const personal = UI.getPersonalThemeId();
    return (personal && themesData.themes[personal]) ? personal : themesData.active;
  }

  function applyEffectiveTheme() {
    const id = getEffectiveThemeId();
    const t = themesData.themes[id];
    if (t) applyThemeColors(t.colors);
    previewDirty = false;
  }

  function toHex(c) {
    if (/^#([0-9a-f]{6})$/i.test(String(c || ''))) return c;
    if (/^#([0-9a-f]{3})$/i.test(String(c || ''))) {
      return '#' + c.slice(1).split('').map((x) => x + x).join('');
    }
    return '#000000';
  }

  function configureEditorPermissions() {
    const admin = isAdmin();
    const note = document.getElementById('themeAdminOnlyNote');
    const wrap = document.getElementById('themeEditorWrap');
    if (note) note.classList.toggle('hidden', admin);
    if (wrap) {
      wrap.querySelectorAll('input, button').forEach((el) => { el.disabled = !admin; });
    }
  }

  async function load() {
    try {
      themesData = await API.get('/api/themes');
      configureEditorPermissions();
      renderList();
      const effId = getEffectiveThemeId();
      loadIntoEditor(themesData.themes[effId], effId);
      applyEffectiveTheme();
    } catch (e) {
      UI.toast('Failed to load themes: ' + e.message, 'error');
    }
  }

  function renderList() {
    const wrap = document.getElementById('themeList');
    wrap.textContent = '';
    const personal = UI.getPersonalThemeId();
    const effId = getEffectiveThemeId();
    const defaultBtn = document.getElementById('useDefaultThemeBtn');
    if (defaultBtn) defaultBtn.classList.toggle('hidden', !personal);

    Object.entries(themesData.themes).forEach(([id, t]) => {
      const card = document.createElement('div');
      card.className = 'theme-card' + (id === effId ? ' active' : '');

      const head = document.createElement('div');
      head.style.display = 'flex';
      head.style.justifyContent = 'space-between';
      head.style.alignItems = 'center';
      head.style.gap = '6px';

      const title = document.createElement('b');
      title.textContent = t.name || id;
      head.appendChild(title);

      const badges = document.createElement('span');
      badges.style.display = 'inline-flex';
      badges.style.gap = '4px';
      if (id === themesData.active) {
        const defTag = document.createElement('span');
        defTag.className = 'tag neutral';
        defTag.textContent = 'DEFAULT';
        badges.appendChild(defTag);
      }
      if (id === effId) {
        const actTag = document.createElement('span');
        actTag.className = 'tag on';
        actTag.textContent = personal === id ? 'THIS BROWSER' : 'ACTIVE';
        badges.appendChild(actTag);
      }
      head.appendChild(badges);
      card.appendChild(head);

      const preview = document.createElement('div');
      preview.className = 'theme-preview';
      ['primary', 'accent', 'success', 'warning', 'danger', 'surface'].forEach((k) => {
        const sw = document.createElement('span');
        sw.style.background = toHex(t.colors && t.colors[k]);
        preview.appendChild(sw);
      });
      card.appendChild(preview);

      const ctrls = document.createElement('div');
      ctrls.className = 'controls';
      ctrls.style.marginTop = '10px';

      const useLocal = document.createElement('button');
      useLocal.type = 'button';
      useLocal.className = 'btn sm';
      useLocal.textContent = 'Use on This Browser';
      useLocal.onclick = () => {
        UI.setPersonalThemeId(id);
        applyEffectiveTheme();
        renderList();
        UI.toast(`Applied "${t.name || id}" for this browser.`, 'ok');
      };
      ctrls.appendChild(useLocal);

      if (isAdmin()) {
        const setDef = document.createElement('button');
        setDef.type = 'button';
        setDef.className = 'btn sm';
        setDef.textContent = 'Set Station Default';
        setDef.disabled = id === themesData.active;
        setDef.onclick = () => setStationDefault(id);
        ctrls.appendChild(setDef);

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn sm';
        editBtn.textContent = 'Edit';
        editBtn.onclick = () => {
          loadIntoEditor(themesData.themes[id], id);
          if (themesData.themes[id]) applyThemeColors(themesData.themes[id].colors);
          previewDirty = true;
        };
        ctrls.appendChild(editBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn sm danger';
        delBtn.textContent = 'Delete';
        delBtn.disabled = Object.keys(themesData.themes).length <= 1;
        delBtn.onclick = () => delTheme(id, t.name || id);
        ctrls.appendChild(delBtn);
      }

      card.appendChild(ctrls);
      wrap.appendChild(card);
    });
  }

  function loadIntoEditor(theme, id) {
    if (!theme) return;
    document.getElementById('themeName').value = theme.name || id;
    document.getElementById('themeId').value = id;
    const ed = document.getElementById('colorEditor');
    ed.textContent = '';
    const admin = isAdmin();
    COLOR_KEYS.forEach(([key, label]) => {
      const row = document.createElement('div');
      row.className = 'swatch-row';
      const inpId = 'ck_' + key;

      const lbl = document.createElement('label');
      lbl.htmlFor = inpId;
      lbl.textContent = label;

      const inp = document.createElement('input');
      inp.type = 'color';
      inp.id = inpId;
      inp.value = toHex(theme.colors && theme.colors[key]);
      inp.dataset.ck = key;
      inp.disabled = !admin;
      inp.oninput = () => {
        document.documentElement.style.setProperty('--' + key, inp.value);
        previewDirty = true;
      };

      row.appendChild(lbl);
      row.appendChild(inp);
      ed.appendChild(row);
    });
  }

  function gatherColors() {
    const colors = {};
    document.querySelectorAll('#colorEditor input[type=color]').forEach((inp) => {
      colors[inp.dataset.ck] = inp.value;
    });
    return colors;
  }

  async function setStationDefault(id) {
    if (!isAdmin()) return;
    try {
      await API.put('/api/themes/active', { active: id });
      themesData.active = id;
      UI.setPersonalThemeId('');
      applyEffectiveTheme();
      renderList();
      UI.toast(`Station default theme set to "${(themesData.themes[id] && themesData.themes[id].name) || id}".`, 'ok');
    } catch (e) { UI.toast(e.message, 'error'); }
  }

  async function delTheme(id, name) {
    if (!isAdmin()) return;
    const ok = await UI.confirm({
      title: 'Delete Theme',
      message: `Delete saved theme "${name}"?`,
      detail: 'If this theme is the station default, another theme will become the default.',
      confirmText: 'Delete Theme',
      danger: true
    });
    if (!ok) return;
    try {
      await API.del('/api/themes/' + encodeURIComponent(id));
      if (UI.getPersonalThemeId() === id) UI.setPersonalThemeId('');
      await load();
      UI.toast(`Deleted theme "${name}".`, 'ok');
    } catch (e) { UI.toast(e.message, 'error'); }
  }

  async function saveTheme(asCopy) {
    if (!isAdmin()) return;
    let id = document.getElementById('themeId').value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    let name = document.getElementById('themeName').value.trim() || id;
    if (!id) { UI.toast('Theme ID is required (lowercase letters, numbers, hyphens).', 'warn'); return; }
    if (asCopy) {
      let candidate = id.endsWith('-copy') ? id : (id + '-copy');
      let n = 2;
      while (themesData.themes[candidate]) candidate = `${id}-copy-${n++}`;
      id = candidate;
      if (!name.toLowerCase().includes('copy')) name = name + ' (Copy)';
    }
    try {
      await API.post('/api/themes', { id, name, colors: gatherColors() });
      await API.put('/api/themes/active', { active: id });
      UI.setPersonalThemeId('');
      previewDirty = false;
      await load();
      msg.textContent = `Saved & set station default to "${name}".`;
      UI.toast(`Saved "${name}" as station default.`, 'ok');
      setTimeout(() => { msg.textContent = ''; }, 4000);
    } catch (e) { UI.toast(e.message, 'error'); }
  }

  document.getElementById('saveThemeBtn').onclick = () => saveTheme(false);
  document.getElementById('copyThemeBtn').onclick = () => saveTheme(true);
  document.getElementById('resetEditorBtn').onclick = () => {
    const effId = getEffectiveThemeId();
    loadIntoEditor(themesData.themes[effId], effId);
    applyEffectiveTheme();
    UI.toast('Reverted live color preview.', 'info');
  };
  document.getElementById('useDefaultThemeBtn').onclick = () => {
    UI.setPersonalThemeId('');
    applyEffectiveTheme();
    renderList();
    UI.toast('Now using station default theme.', 'info');
  };

  // Revert unsaved preview when navigating away from the Appearance tab
  window.addEventListener('shack:tabchange', (ev) => {
    if (ev.detail && ev.detail.tab !== 'theme' && previewDirty) {
      const effId = getEffectiveThemeId();
      loadIntoEditor(themesData.themes[effId], effId);
      applyEffectiveTheme();
    }
  });

  load();
})();
