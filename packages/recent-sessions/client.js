window.__ModuleLoader__.load({
  id: '@local/recent-sessions',
  factory: function factory(require) {
    const React = require('react');
    const h = React.createElement;

    // Host primitives are an implicit baseline external for Module Loader
    // packages. Fall back to local renderers if the table is unavailable.
    let ui = {};
    try { ui = require('@deepseek-ai/dsh-client-ui-primitives') || {}; } catch (_e) { ui = {}; }

    /** Locale namespace owned by this plugin. */
    const NS = 'recentSessions';

    const en = {
      title: 'Recent sessions',
      empty: 'No recent conversations',
      'aria.expand': 'Expand recent sessions',
      'aria.collapse': 'Collapse recent sessions',
      'aria.search': 'Search sessions (Ctrl+F)',
      'aria.open': 'Open {title}',
      'menu.openFolder': 'Open containing folder',
      'menu.openFolderError': 'Could not open the folder',
      'menu.newSession': 'New session',
      'menu.newSessionError': 'Could not create a new session',
      'menu.archive': 'Archive session',
      'menu.archiveError': 'Could not archive the session',
      'menu.copySessionId': 'Copy session ID',
      'menu.copySessionIdError': 'Could not copy the session ID',
      'menu.sessionIdCopied': 'Session ID copied',
      'menu.rename': 'Rename session',
      'rename.title': 'Rename session',
      'rename.confirm': 'OK',
      'rename.cancel': 'Cancel',
      'rename.empty': 'Name cannot be empty',
      'rename.failed': 'Could not rename the session',
    };
    const zh = {
      title: '最新会话',
      empty: '暂无最近会话',
      'aria.expand': '展开最近会话',
      'aria.collapse': '收起最近会话',
      'aria.search': '搜索会话 (Ctrl+F)',
      'aria.open': '打开 {title}',
      'menu.openFolder': '打开所在文件夹',
      'menu.openFolderError': '打开文件夹失败',
      'menu.newSession': '新建会话',
      'menu.newSessionError': '新建会话失败',
      'menu.archive': '归档会话',
      'menu.archiveError': '归档会话失败',
      'menu.copySessionId': '复制 Session ID',
      'menu.copySessionIdError': '复制 Session ID 失败',
      'menu.sessionIdCopied': 'Session ID 已复制',
      'menu.rename': '重命名会话',
      'rename.title': '重命名会话',
      'rename.confirm': '确定',
      'rename.cancel': '取消',
      'rename.empty': '名称不能为空',
      'rename.failed': '重命名失败',
    };

    /** Expanded panel height: 32px header + 150px list + 4px bottom padding. */
    const EXPANDED_HEIGHT = 186;
    /** Collapsed panel height: 32px header + 4px bottom padding. */
    const COLLAPSED_HEIGHT = 36;
    /** Recent-sessions panel : workspace panel vertical split (panel = 35%, workspace = 65%). */
    const SPLIT_RATIO = 0.35;
    const MIN_EXPANDED_HEIGHT = 100;
    const MIN_WORKSPACE_HEIGHT = 120;

    /** Panel height for the intended 35/65 split of the available sidebar area. */
    function computeExpandedHeight(total) {
      if (!total || !isFinite(total) || total <= 0) return EXPANDED_HEIGHT;
      const target = Math.round(total * SPLIT_RATIO);
      const maxH = Math.max(MIN_EXPANDED_HEIGHT, total - MIN_WORKSPACE_HEIGHT);
      return Math.min(Math.max(MIN_EXPANDED_HEIGHT, target), maxH);
    }

    const CSS = [
      '.rsx-root{position:fixed;top:0;left:0;width:264px;z-index:40;pointer-events:auto;box-sizing:border-box;',
      'background:var(--dsw-specific-sidebar-fill);color:var(--dsw-alias-label-primary);font-size:14px;',
      'font-family:inherit;padding:0 0 4px;margin:0}',
      '.rsx-head{display:flex;align-items:center;gap:2px;height:32px;padding:0 2px;box-sizing:border-box;',
      'color:var(--dsw-alias-label-secondary)}',
      '.rsx-collapse{flex:1;min-width:0;display:flex;align-items:center;gap:7px;height:32px;padding:0 2px;',
      'border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;user-select:none}',
      '.rsx-search{flex:none;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;',
      'padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
      '.rsx-search:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));',
      'color:var(--dsw-alias-label-primary)}',
      '.rsx-collapse:focus-visible,.rsx-search:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));',
      'outline-offset:-2px;border-radius:6px}',
      '.rsx-chev{width:12px;height:12px;flex:none;display:inline-flex;align-items:center;justify-content:center;',
      'transition:transform .15s ease}',
      '.rsx-chev.rsx-open{transform:rotate(90deg)}',
      '.rsx-title{flex:1;min-width:0;font-weight:600;font-size:13px;letter-spacing:.2px;',
      'color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.rsx-count{flex:none;color:var(--dsw-alias-label-secondary);font-size:11px;font-variant-numeric:tabular-nums}',
      '.rsx-list{height:150px;overflow-y:auto;overflow-x:hidden;padding:1px 0;box-sizing:border-box}',
      '.rsx-row{display:flex;align-items:center;gap:6px;height:32px;padding:0 4px;box-sizing:border-box;',
      'border-radius:6px;cursor:pointer;white-space:nowrap;border-inline:3px solid transparent}',
      '.rsx-row:hover{background:var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2))}',
      '.rsx-row.rsx-current{background:var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2))}',
      '.rsx-drag-preview{position:fixed;top:0;z-index:1000;pointer-events:none;background:var(--dsw-specific-sidebar-fill)}',
      '.rsx-drag-preview>*{box-sizing:border-box;margin:0;width:100%;height:100%}',
      '.rsx-status{width:16px;flex:none;display:inline-flex;align-items:center;justify-content:center}',
      '.rsx-sdot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--dsw-alias-state-idle-primary)}',
      '.rsx-sdot.rsx-warning{background:var(--dsw-alias-state-warn-primary)}',
      '.rsx-sdot.rsx-ongoing{background:var(--dsw-alias-brand-primary)}',
      '.rsx-sdot.rsx-done{background:var(--dsw-alias-state-success-primary)}',
      '.rsx-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:13px}',
      '.rsx-time{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
      '.rsx-pin{width:13px;height:13px;flex:none;color:var(--dsw-alias-label-secondary);opacity:.8}',
      '.rsx-empty{height:150px;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);font-size:12px;text-align:center}',
      '.rsx-list::-webkit-scrollbar{width:6px}',
      '.rsx-list::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2);border-radius:3px}',
      '.rsx-list::-webkit-scrollbar-track{background:transparent}',
      '.rsx-tip{position:fixed;z-index:60;transform:translateY(-100%) translateY(-6px);max-width:340px;',
      'background:var(--dsw-alias-bg-overlay);border:0.5px solid var(--dsw-alias-border-l1);border-radius:8px;',
      'box-shadow:0 6px 18px rgba(0,0,0,.18);padding:8px 10px;font-size:12px;line-height:1.55;',
      'pointer-events:none;color:var(--dsw-alias-label-primary)}',
      '.rsx-tip-title{font-weight:600;font-size:13px;color:var(--dsw-alias-label-primary);word-break:break-word}',
      '.rsx-tip-path{font-size:12px;color:var(--dsw-alias-label-secondary);word-break:break-all;margin-top:1px}',
      '.rsx-tip-time{font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:2px}',
      '.rsx-tip-status{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:3px}',
      '.rsx-hc{display:flex;flex-direction:column;gap:2px;max-width:320px}',
      '.rsx-hc-title{font-weight:600;font-size:13px;line-height:1.45;color:rgba(255,255,255,.96);word-break:break-word}',
      '.rsx-hc-path{font-size:12px;line-height:1.5;color:rgba(255,255,255,.75);word-break:break-all}',
      '.rsx-hc-time{font-size:12px;line-height:1.5;color:rgba(255,255,255,.75)}',
      '.rsx-hc-status{display:flex;align-items:center;gap:5px;font-size:12px;line-height:1.5;color:rgba(255,255,255,.82);margin-top:2px}',
      '.rsx-mask{position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center}',
      '.rsx-dialog{width:360px;box-sizing:border-box;background:var(--dsw-alias-bg-overlay);border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.22);padding:14px;color:var(--dsw-alias-label-primary);font-family:inherit}',
      '.rsx-dialog-title{font-size:14px;font-weight:600;margin-bottom:10px}',
      '.rsx-input{width:100%;box-sizing:border-box;height:34px;padding:0 10px;border-radius:8px;border:0.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;outline:none}',
      '.rsx-input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.rsx-dialog-error{color:var(--dsw-alias-state-error-primary);font-size:12px;margin-top:8px}',
      '.rsx-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}',
      '.rsx-btn{height:30px;padding:0 12px;border-radius:7px;border:0.5px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font-size:13px}',
      '.rsx-btn.primary{background:var(--dsw-alias-brand-primary);border-color:transparent;color:#fff}',
      '.rsx-btn:disabled{opacity:.5;cursor:default}',
      '[data-sidebar-scrollport]{grid-template-rows:8px max-content 2px minmax(0,1fr)!important;overflow:hidden!important}',
      '[data-sidebar-scrollport] div:has(> [data-sidebar-workspace-header]){height:100%!important;max-height:100%!important;flex:1 1 auto!important;min-height:0!important}',
      '[data-sidebar-workspace-header]{flex:none}',
    ].join('');

    function Chevron({ open }) {
      return h('span', { className: 'rsx-chev' + (open ? ' rsx-open' : ''), 'aria-hidden': true },
        h('svg', { viewBox: '0 0 16 16', width: 12, height: 12, fill: 'none' },
          h('path', { d: 'M6 3.5 10.5 8 6 12.5', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' })));
    }

    function SearchGlyph() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 7, cy: 7, r: 4.3, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('path', { d: 'm10.2 10.2 3.3 3.3', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }));
    }

    function PinGlyph() {
      return h('svg', { className: 'rsx-pin', viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'currentColor' },
        h('path', { d: 'M9.6 1.4a1 1 0 0 0-1.4 0L5.9 3.7l-2.6.7a1 1 0 0 0-.5 1.7l2 2-3.2 5.6a.7.7 0 0 0 .9 1l5.6-3.3 2 2a1 1 0 0 0 1.7-.5l.7-2.6 2.3-2.3a1 1 0 0 0 0-1.4z' }));
    }

    function StateDot({ state }) {
      if (ui.StateDot != null) return h(ui.StateDot, { state });
      return h('span', { className: 'rsx-sdot rsx-' + state, 'aria-hidden': true });
    }

    /** Host routes served by the standard open-in-app feature. */
    const OPEN_APPS = '/open-in-app/apps';
    const OPEN_ONE = '/open-in-app/open';
    const FILE_MANAGERS = ['explorer', 'finder', 'filemanager'];

    let appsPromise = null;
    function loadApps() {
      if (appsPromise == null) {
        appsPromise = fetch(OPEN_APPS, { headers: { accept: 'application/json' } })
          .then((res) => (res.ok ? res.json() : { apps: [] }))
          .then((payload) => (payload && Array.isArray(payload.apps) ? payload.apps.filter((id) => typeof id === 'string') : []))
          .catch(() => []);
      }
      return appsPromise;
    }

    async function launchApp(app, path) {
      const res = await fetch(OPEN_ONE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ app, path }),
      });
      if (!res.ok) throw new Error(`open failed: HTTP ${String(res.status)}`);
    }

    async function copyText(text) {
      try {
        if (typeof ui.writeClipboard === 'function') return await ui.writeClipboard(text);
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_e) {
        return false;
      }
    }

    function FolderIcon() {
      if (typeof ui.IconFolderOpenOutlineRegular === 'function') return h(ui.IconFolderOpenOutlineRegular, {});
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'currentColor', 'aria-hidden': true },
        h('path', { d: 'M1.5 4A1.5 1.5 0 0 1 3 2.5h3L7.5 4H13a1.5 1.5 0 0 1 1.5 1.5V12A1.5 1.5 0 0 1 13 13.5H3A1.5 1.5 0 0 1 1.5 12z' }));
    }

    function NewSessionIcon() {
      if (typeof ui.IconNewChatOutlineRegular === 'function') return h(ui.IconNewChatOutlineRegular, {});
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M8 3v10M3 8h10', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }));
    }

    function ArchiveIcon() {
      if (typeof ui.IconArchiveOutlineRegular === 'function') return h(ui.IconArchiveOutlineRegular, {});
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M2.5 4.5h11v2h-11zM3.5 6.5v6h9v-6M6.5 9h3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round' }));
    }

    function CopyIcon() {
      if (typeof ui.IconCopyOutlineRegular === 'function') return h(ui.IconCopyOutlineRegular, {});
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true },
        h('rect', { x: 5.5, y: 5.5, width: 7, height: 8, rx: 1.3, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M10.5 5.5v-1A1.5 1.5 0 0 0 9 3H4a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 4 12h1', stroke: 'currentColor', strokeWidth: 1.3 }));
    }

    function RenameIcon() {
      if (typeof ui.IconEditOutlineRegular === 'function') return h(ui.IconEditOutlineRegular, {});
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 13l.7-3.2L11 2.5a1.6 1.6 0 0 1 2.3 0l.2.2a1.6 1.6 0 0 1 0 2.3L6.2 12.3 3 13z', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round' }));
    }

    /** Minimal observable request used to open the rename dialog from the menu. */
    function createRenameStore() {
      let value = null;
      const listeners = new Set();
      return {
        get: () => value,
        set: (next) => { value = next; for (const listener of listeners) listener(); },
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
      };
    }

    /** Observable request used to reveal one session in the recent list. */
    function createRevealStore() {
      let value = null;
      let nonce = 0;
      const listeners = new Set();
      return {
        get: () => value,
        request: (sessionId, workspaceId) => {
          value = { sessionId, workspaceId, nonce: ++nonce };
          for (const listener of listeners) listener();
        },
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
      };
    }

    /** Native drag data type a Session row sets to its Session id (DSH 0.3+). */
    const SESSION_DRAG_TYPE = 'application/x-dsh-session';

    /**
     * Own an offscreen copy of a row for the browser's native drag image.
     * Keeps the dragged row's dimensions, font and sidebar fill while it flies
     * over the conversation area, matching the host workspace rows.
     */
    function createRowDragPreview() {
      let image = null;
      const clear = () => {
        if (image != null && image.parentNode) image.parentNode.removeChild(image);
        image = null;
      };
      return {
        clear,
        start(event, row) {
          clear();
          const dt = event.dataTransfer;
          if (!row || dt == null || typeof dt.setDragImage !== 'function') return;
          const rect = row.getBoundingClientRect();
          const style = window.getComputedStyle(row);
          const copy = row.cloneNode(true);
          copy.removeAttribute('data-rs-id');
          copy.removeAttribute('draggable');
          copy.removeAttribute('role');
          copy.removeAttribute('tabindex');
          copy.removeAttribute('aria-label');
          copy.removeAttribute('aria-selected');
          copy.style.color = style.color;
          for (const control of copy.querySelectorAll('button, a[href], input, select, textarea, [tabindex], [contenteditable]')) {
            control.tabIndex = -1;
          }
          const preview = row.ownerDocument.createElement('div');
          preview.className = 'rsx-drag-preview';
          preview.inert = true;
          preview.setAttribute('aria-hidden', 'true');
          preview.style.left = (-rect.width) + 'px';
          preview.style.width = rect.width + 'px';
          preview.style.height = rect.height + 'px';
          preview.style.font = style.font;
          preview.appendChild(copy);
          row.ownerDocument.body.appendChild(preview);
          image = preview;
          try {
            dt.setDragImage(preview, event.clientX - rect.left, event.clientY - rect.top);
          } catch (_e) {
            clear();
          }
        },
      };
    }

    /** Find a rendered workspace-browser row by its data-row-key. */
    function findWorkspaceRow(key) {
      const nodes = document.querySelectorAll('[data-row-key]');
      for (const node of nodes) if (node.getAttribute('data-row-key') === key) return node;
      return null;
    }

    /** Comparison form of one directory path, matching the host's nested tree. */
    function folderPathKey(path) {
      if (typeof path !== 'string' || path === '') return '';
      const windows = /^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\');
      return (windows ? path.replaceAll('\\', '/') : path).replace(/\/+$/, '');
    }

    /** Nearest registered ancestor directory, excluding the directory itself. */
    function owningParentFolder(path, parentPaths) {
      const child = folderPathKey(path);
      if (child === '') return undefined;
      let owner;
      let length = -1;
      for (const parent of parentPaths) {
        const root = folderPathKey(parent);
        if (root !== '' && root.length > length && child !== root && child.startsWith(root + '/')) {
          owner = parent;
          length = root.length;
        }
      }
      return owner;
    }

    /** Ancestor workspace ids (root first) of one workspace in the nested tree. */
    function workspaceAncestorIds(workspaces, workspaceId) {
      if (typeof workspaceId !== 'string' || workspaceId === '') return [];
      const items = Array.isArray(workspaces)
        ? workspaces
        : (workspaces != null && Array.isArray(workspaces.items) ? workspaces.items : []);
      const idByPath = new Map();
      const byId = new Map();
      for (const item of items) {
        if (item == null || typeof item.workspaceId !== 'string') continue;
        byId.set(item.workspaceId, item);
        if (typeof item.path === 'string' && item.path !== '' && !idByPath.has(item.path)) {
          idByPath.set(item.path, item.workspaceId);
        }
      }
      const paths = [...idByPath.keys()];
      const ancestors = [];
      const seen = new Set([workspaceId]);
      let current = byId.get(workspaceId);
      while (current != null) {
        const parentPath = owningParentFolder(current.path, paths);
        if (parentPath === undefined) break;
        const parentId = idByPath.get(parentPath);
        if (parentId === undefined || seen.has(parentId)) break;
        seen.add(parentId);
        ancestors.unshift(parentId);
        current = byId.get(parentId);
      }
      return ancestors;
    }

    /** Workspace that owns a session in the browser tree (membership, like the host). */
    function owningWorkspaceOf(workspaces, sessionId) {
      const items = Array.isArray(workspaces)
        ? workspaces
        : (workspaces != null && Array.isArray(workspaces.items) ? workspaces.items : []);
      for (const item of items) {
        if (item != null && Array.isArray(item.sessionIds) && item.sessionIds.includes(sessionId)) {
          return item.workspaceId;
        }
      }
      return undefined;
    }

    /** The workspace-tree row that represents the main view's session. */
    function selectCurrentRowSession(state) {
      const byId = state?.byId;
      if (byId == null) return undefined;
      const ids = Array.isArray(state.ids) ? state.ids : Object.keys(byId);
      let session;
      for (const id of ids) {
        const row = byId[id];
        if (row !== undefined && (row.retainedBy?.mainView ?? 0) > 0) { session = row; break; }
      }
      if (session === undefined) {
        for (const row of Object.values(byId)) {
          if (row !== undefined && (row.retainedBy?.mainView ?? 0) > 0) { session = row; break; }
        }
      }
      if (session === undefined) return undefined;
      const seen = new Set();
      while ((session.origin === 'subagent' || session.origin === 'side')
        && session.parentId !== undefined && !seen.has(session.id)) {
        seen.add(session.id);
        const parent = byId[session.parentId];
        if (parent === undefined) break;
        session = parent;
      }
      return session.id;
    }

    /**
     * Decide when the workspace tree should locate the current session: a new
     * blank session or a switch to a different workspace. Opening an ordinary
     * session inside the same workspace leaves the scroll position alone.
     */
    function listSettled(state) {
      return state != null && (state.phase === undefined || state.phase === 'ready');
    }

    function createLocationTracker() {
      let started = false;
      let lastId;
      let lastWorkspaceId;
      let pendingId;
      let baselinePending = false;
      return {
        update(state, workspaces) {
          // Wait for the first arrival of both host lists before fixing the
          // baseline, so a boot-time restore is not mistaken for a new session.
          if (!started) {
            if (!listSettled(state) || !listSettled(workspaces)) return null;
            started = true;
            const currentId = selectCurrentRowSession(state);
            lastId = currentId;
            lastWorkspaceId = currentId === undefined ? undefined : owningWorkspaceOf(workspaces, currentId);
            baselinePending = currentId !== undefined && lastWorkspaceId === undefined;
            pendingId = undefined;
            return null;
          }
          const currentId = selectCurrentRowSession(state);
          if (currentId === undefined) return null;
          const row = state.byId?.[currentId];
          const workspaceId = owningWorkspaceOf(workspaces, currentId);
          const blank = row != null && row.blank === true;
          if (baselinePending && currentId === lastId) {
            if (workspaceId === undefined) return null;
            baselinePending = false;
            lastWorkspaceId = workspaceId;
            return null;
          }
          if (currentId !== lastId) {
            const workspaceChanged = workspaceId !== lastWorkspaceId;
            lastId = currentId;
            lastWorkspaceId = workspaceId;
            pendingId = undefined;
            baselinePending = false;
            if (!blank && !workspaceChanged) return null;
            if (workspaceId === undefined) pendingId = currentId;
            return { sessionId: currentId, workspaceId };
          }
          if (workspaceId === lastWorkspaceId) return null;
          lastWorkspaceId = workspaceId;
          if (workspaceId === undefined || pendingId !== currentId) return null;
          pendingId = undefined;
          return { sessionId: currentId, workspaceId };
        },
      };
    }

    let revealSerial = 0;
    let revealTimers = [];
    let lastReveal = { key: '', at: 0 };

    /** Cancel pending reveal ticks (a newer reveal or plugin disposal). */
    function cancelWorkspaceReveal() {
      revealSerial += 1;
      for (const timer of revealTimers) window.clearTimeout(timer);
      revealTimers = [];
    }

    function scheduleRevealTick(fn, delay) {
      const timer = window.setTimeout(() => {
        revealTimers = revealTimers.filter((other) => other !== timer);
        fn();
      }, delay);
      revealTimers.push(timer);
    }

    /**
     * Scroll the workspace browser to one session row, expanding its group
     * (and nested ancestor groups) first, then briefly mark the workspace
     * header and session row. Duplicate requests within one animation coalesce.
     */
    function revealInWorkspace(sessionId, workspaceId, workspaces) {
      if (sessionId === undefined || sessionId === null) return;
      const key = String(sessionId) + '|' + (workspaceId == null ? '' : String(workspaceId));
      const now = Date.now();
      if (key === lastReveal.key && now - lastReveal.at < 1200) return;
      lastReveal = { key, at: now };
      cancelWorkspaceReveal();
      const serial = revealSerial;
      const ancestors = workspaceAncestorIds(workspaces, workspaceId);
      const clicked = new Set();
      const delays = [0, 60, 140, 260, 420, 640, 900, 1250];
      const maxAttempts = 16;
      let overflowClicks = 0;
      let done = false;
      const finish = () => {
        done = true;
        for (const timer of revealTimers) window.clearTimeout(timer);
        revealTimers = [];
      };
      const tick = (index) => {
        if (done || serial !== revealSerial) return;
        const finalTick = index >= maxAttempts - 1;
        const again = () => {
          if (finalTick) return;
          const next = index + 1;
          const delay = next < delays.length ? delays[next] : 160;
          scheduleRevealTick(() => tick(next), delay);
        };
        const header = workspaceId == null ? null : findWorkspaceRow('workspace:' + workspaceId);
        if (header == null && workspaceId != null && document.querySelector('[data-row-key^="workspace:"]') !== null) {
          // Nested tree: a collapsed ancestor may still hide this workspace row.
          for (const ancestorId of ancestors) {
            const ancestor = findWorkspaceRow('workspace:' + ancestorId);
            if (ancestor == null) continue;
            if (ancestor.getAttribute('aria-expanded') === 'false') {
              const id = 'workspace:' + ancestorId;
              if (!clicked.has(id)) { clicked.add(id); ancestor.click(); again(); return; }
              if (!finalTick) { again(); return; }
            }
          }
          if (!finalTick) { again(); return; }
        }
        if (header != null && header.getAttribute('aria-expanded') === 'false') {
          const id = 'workspace:' + workspaceId;
          if (!clicked.has(id)) { clicked.add(id); header.click(); again(); return; }
          if (!finalTick) { again(); return; }
        }
        const row = findWorkspaceRow('session:' + sessionId);
        if (row == null) {
          // A session deeper than the group's "show more" watermark: raise it.
          const overflow = workspaceId == null ? null : findWorkspaceRow('overflow:' + workspaceId);
          if (overflow != null && overflow.getAttribute('aria-expanded') === 'false'
            && index >= 3 && overflowClicks < 8) {
            overflowClicks += 1;
            overflow.click();
            again();
            return;
          }
          if (finalTick) {
            if (header != null) {
              header.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              flashRow(header);
            }
            finish();
            return;
          }
          again();
          return;
        }
        // Keep the workspace heading in view first, then the session row itself.
        if (header != null) header.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (header != null) flashRow(header);
        flashRow(row);
        finish();
      };
      scheduleRevealTick(() => tick(0), delays[0]);
    }

    function flashRow(row) {
      try {
        if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const accent = getComputedStyle(document.documentElement).getPropertyValue('--dsw-alias-brand-primary').trim() || 'Highlight';
        row.animate([
          { outline: '1px solid ' + accent, outlineOffset: '-1px' },
          { outline: '1px solid transparent', outlineOffset: '-1px' },
        ], { duration: 1500, easing: 'ease-out' });
      } catch (_e) { /* reveal still scrolls the row */ }
    }

    /** Read the current visible title for one session summary. */
    function titleOf(summary) {
      if (summary == null || summary.blank) return '';
      return typeof summary.title === 'string' ? summary.title.trim() : '';
    }

    /** Relative unit bucket for a timestamp, matching the host's relativeTime. */
    function relativeUnit(ms, now) {
      if (typeof ui.relativeTime === 'function') {
        try { return ui.relativeTime(ms, now); } catch (_e) { /* fall through */ }
      }
      const diff = Math.max(0, now - ms);
      const MIN = 60000, HOUR = 3600000, DAY = 86400000;
      if (diff < MIN) return { unit: 'now', n: 0 };
      const minutes = Math.floor(diff / MIN);
      if (minutes < 60) return { unit: 'minutes', n: minutes };
      const hours = Math.floor(diff / HOUR);
      if (hours < 24) return { unit: 'hours', n: hours };
      const days = Math.floor(diff / DAY);
      if (days < 30) return { unit: 'days', n: days };
      const months = Math.floor(days / 30);
      if (months < 12) return { unit: 'months', n: months };
      return { unit: 'years', n: Math.floor(months / 12) };
    }

    /** Compact relative label used inside a row ("5分钟"). */
    function compactTime(ms, now, tw) {
      if (typeof ms !== 'number' || ms <= 0) return '';
      const { unit, n } = relativeUnit(ms, now);
      return unit === 'now' ? tw('time.now') : tw('time.' + unit, { n });
    }

    /** Relative hover label ("5分钟前"). */
    function hoverTime(ms, now, tw) {
      if (typeof ms !== 'number' || ms <= 0) return '';
      const { unit, n } = relativeUnit(ms, now);
      return unit === 'now' ? tw('time.now') : tw('time.ago', { t: tw('time.' + unit, { n }) });
    }

    /** Build the ordered status list exactly like the workspace row/hover card. */
    function statusList(statusEntry, summary, subRunning, tw) {
      const pending = statusEntry && statusEntry.pendingInteraction && statusEntry.pendingInteraction.kind;
      const running = (statusEntry && statusEntry.running) || (summary && summary.running) === true;
      const completion = !!(statusEntry && statusEntry.completionUnread);
      const list = [];
      if (pending === 'approval') list.push({ state: 'warning', label: tw('status.waitingApproval') });
      else if (pending === 'plan-review') list.push({ state: 'warning', label: tw('status.planReview') });
      else if (pending === 'question') list.push({ state: 'warning', label: tw('status.waitingAnswer') });
      if (list.length === 0 && running) list.push({ state: 'ongoing', label: tw('status.running') });
      if (subRunning > 0) list.push({ state: 'ongoing', label: tw(subRunning === 1 ? 'status.subagentsRunning.one' : 'status.subagentsRunning.other', { n: subRunning }) });
      if (list.length === 0 && completion) list.push({ state: 'done', label: tw('status.completed') });
      if (list.length === 0) list.push({ state: 'idle', label: tw('status.idle') });
      return list;
    }

    /** Content shown inside the host HoverCard, mirroring the workspace session hover card. */
    function HoverContent({ row, tw }) {
      const now = Date.now();
      return h('div', { className: 'rsx-hc' },
        h('div', { className: 'rsx-hc-title' }, row.title),
        row.path ? h('div', { className: 'rsx-hc-path' }, row.path) : null,
        h('div', { className: 'rsx-hc-time' }, hoverTime(row.updatedAt, now, tw)),
        row.statuses.map((st, i) => h('div', { className: 'rsx-hc-status', key: i },
          h(StateDot, { state: st.state }),
          h('span', null, st.label))));
    }

    /**
     * Locate the workspace region (the element after the sidebar panel nav).
     * Current shell marks the workspace header with data-sidebar-workspace-header;
     * older builds nested the region after a panel-list nav.
     */
    function findWorkspaceRegion() {
      const header = document.querySelector('[data-sidebar-workspace-header]');
      if (header) {
        let region = header.parentElement;
        while (region && region.parentElement && !region.parentElement.hasAttribute('data-sidebar-scrollport')) {
          region = region.parentElement;
        }
        if (region) return region;
      }
      const toggle = document.querySelector('[data-sidebar-toggle]');
      if (toggle) {
        let root = null;
        for (let el = toggle; el; el = el.parentElement) {
          if (el.querySelector(':scope > nav')) { root = el; break; }
        }
        if (root) {
          const nav = root.querySelector(':scope > nav');
          if (nav && nav.nextElementSibling) return nav.nextElementSibling;
        }
      }
      return null;
    }

    /**
     * Reserve vertical space at the top of the workspace region (below the
     * sidebar panel nav) so this section sits above the workspace browser.
     */
    function reserveSpace(height) {
      const region = findWorkspaceRegion();
      if (!region) return null;
      const pad = height + 'px';
      if (region.style.paddingTop !== pad) region.style.paddingTop = pad;
      if (region.style.boxSizing !== 'border-box') region.style.boxSizing = 'border-box';
      const rect = region.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 40) return { region, rect: null };
      const scrollport = region.parentElement && region.parentElement.hasAttribute('data-sidebar-scrollport') ? region.parentElement : null;
      const scrollRect = scrollport ? scrollport.getBoundingClientRect() : null;
      const top = scrollRect ? Math.max(rect.top, scrollRect.top) : rect.top;
      return { region, rect: { top, left: rect.left, width: rect.width, clipTop: 0, clipBottom: 0 } };
    }

    /**
     * A collapsible recent-session section docked above the workspace browser.
     * Reads the shared session/workspace/status snapshots; rows and their hover
     * card mirror the workspace session row and hover card.
     */
    function RecentSessionsPanel(props) {
      const useSessions = props.useSessions;
      const useWorkspaces = props.useWorkspaces;
      const useSessionStatus = props.useSessionStatus;
      const openSession = props.openSession;
      const openMenu = props.openMenu;
      const openSearch = props.openSearch;
      const revealStore = props.revealStore;
      const renameStore = props.renameStore;
      const renameSession = props.renameSession;
      const tw = typeof props.tw === 'function' ? props.tw : (key) => key;
      const t = typeof props.t === 'function' ? props.t : (key) => key;
      const [collapsed, setCollapsed] = React.useState(false);
      const [panelHeight, setPanelHeight] = React.useState(EXPANDED_HEIGHT);
      const [rect, setRect] = React.useState(null);
      const [tip, setTip] = React.useState(null);
      const [renameState, setRenameState] = React.useState(renameStore ? renameStore.get() : null);
      const [renameDraft, setRenameDraft] = React.useState('');
      const [renameBusy, setRenameBusy] = React.useState(false);
      const [renameError, setRenameError] = React.useState('');
      const [draggingId, setDraggingId] = React.useState(null);
      const [revealRequest, setRevealRequest] = React.useState(revealStore ? revealStore.get() : null);
      const listRef = React.useRef(null);
      const seenRevealRef = React.useRef(0);
      const scrolledRevealRef = React.useRef(0);
      const dragPreview = React.useMemo(() => createRowDragPreview(), []);

      React.useEffect(() => () => dragPreview.clear(), [dragPreview]);

      React.useEffect(() => {
        if (!renameStore) return undefined;
        setRenameState(renameStore.get());
        return renameStore.subscribe(() => setRenameState(renameStore.get()));
      }, [renameStore]);

      React.useEffect(() => {
        if (!revealStore) return undefined;
        setRevealRequest(revealStore.get());
        return revealStore.subscribe(() => setRevealRequest(revealStore.get()));
      }, [revealStore]);

      React.useEffect(() => {
        if (!revealRequest || revealRequest.nonce === seenRevealRef.current) return;
        seenRevealRef.current = revealRequest.nonce;
        setCollapsed(false);
      }, [revealRequest]);

      React.useEffect(() => {
        if (renameState) {
          setRenameDraft(renameState.currentTitle || '');
          setRenameError('');
          setRenameBusy(false);
        }
      }, [renameState]);

      const closeRename = () => {
        if (!renameBusy && renameStore) renameStore.set(null);
      };
      const confirmRename = async () => {
        if (renameState == null) return;
        const title = renameDraft.trim();
        if (title === '') { setRenameError(t('rename.empty')); return; }
        if (typeof renameSession !== 'function') { setRenameError(t('rename.failed')); return; }
        setRenameBusy(true);
        setRenameError('');
        try {
          await renameSession(renameState.sessionId, title);
          if (renameStore) renameStore.set(null);
        } catch (_e) {
          setRenameError(t('rename.failed'));
          setRenameBusy(false);
        }
      };

      const sessions = typeof useSessions === 'function' ? useSessions((s) => s) : undefined;
      const workspaces = typeof useWorkspaces === 'function' ? useWorkspaces((s) => s) : undefined;
      const statuses = typeof useSessionStatus === 'function' ? useSessionStatus((s) => s) : undefined;

      const currentId = React.useMemo(() => {
        if (sessions == null || sessions.byId == null) return null;
        for (const id of Object.keys(sessions.byId)) {
          const s = sessions.byId[id];
          if (s && s.retainedBy && (s.retainedBy.mainView || 0) > 0) return id;
        }
        return null;
      }, [sessions]);

      const rows = React.useMemo(() => {
        if (sessions == null || sessions.byId == null) return [];
        const now = Date.now();
        const byId = sessions.byId;
        const ids = Array.isArray(sessions.ids) ? sessions.ids : Object.keys(byId);
        const projections = sessions.projectionsBySession || {};
        const archived = new Set(workspaces && Array.isArray(workspaces.archivedSessionIds) ? workspaces.archivedSessionIds : []);
        const pinned = new Set(workspaces && Array.isArray(workspaces.pinnedSessionIds) ? workspaces.pinnedSessionIds : []);
        const pathBySession = new Map();
        const workspaceIdBySession = new Map();
        if (workspaces && Array.isArray(workspaces.items)) {
          for (const w of workspaces.items) {
            if (!w || !Array.isArray(w.sessionIds)) continue;
            for (const sid of w.sessionIds) {
              if (!pathBySession.has(sid)) pathBySession.set(sid, w.path || '');
              if (!workspaceIdBySession.has(sid)) workspaceIdBySession.set(sid, w.workspaceId);
            }
          }
        }
        const out = [];
        for (const id of ids) {
          const s = byId[id];
          if (s == null) continue;
          if (s.origin === 'subagent') continue;
          if (s.blank) continue;
          if (archived.has(id)) continue;
          let subRunning = 0;
          const catalog = projections[id] && projections[id].values && projections[id].values.subagentCatalog;
          if (Array.isArray(catalog)) {
            for (const child of catalog) {
              if (child == null) continue;
              const cs = statuses && typeof statuses.get === 'function' ? statuses.get(child.id) : undefined;
              const childRunning = (cs && cs.running) || (byId[child.id] && byId[child.id].running);
              if (childRunning === true) subRunning += 1;
            }
          }
          const statusEntry = statuses && typeof statuses.get === 'function' ? statuses.get(id) : undefined;
          const list = statusList(statusEntry, s, subRunning, tw);
          const path = pathBySession.get(id) || (typeof s.cwd === 'string' ? s.cwd : '');
          out.push({
            id,
            title: titleOf(s) || tw('session.untitled'),
            updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : 0,
            timeCompact: compactTime(s.updatedAt, now, tw),
            path,
            workspaceId: workspaceIdBySession.get(id),
            pinned: pinned.has(id),
            current: id === currentId,
            statuses: list,
          });
        }
        out.sort((a, b) => (b.updatedAt - a.updatedAt) || (a.id < b.id ? 1 : -1));
        return out;
      }, [sessions, workspaces, statuses, currentId, tw]);

      // Reserve real layout space above the workspace browser and keep the
      // fixed section aligned with that reserved band.
      React.useEffect(() => {
        let region = null;
        let observer = null;
        let scrollport = null;
        let onScroll = null;
        const measure = () => {
          const rgn = findWorkspaceRegion();
          if (!rgn) { setRect(null); return; }
          const sp = rgn.parentElement && rgn.parentElement.hasAttribute('data-sidebar-scrollport') ? rgn.parentElement : null;
          let height = COLLAPSED_HEIGHT;
          if (!collapsed) {
            const total = sp ? sp.getBoundingClientRect().height : rgn.getBoundingClientRect().height;
            height = computeExpandedHeight(total);
          }
          setPanelHeight(height);
          const result = reserveSpace(height);
          if (!result) { setRect(null); return; }
          region = result.region;
          if (scrollport == null && region.parentElement && region.parentElement.hasAttribute('data-sidebar-scrollport')) {
            scrollport = region.parentElement;
            onScroll = () => measure();
            scrollport.addEventListener('scroll', onScroll, { passive: true });
          }
          const next = result.rect;
          setRect((prev) => (prev && next && prev.top === next.top && prev.left === next.left && prev.width === next.width && prev.clipTop === next.clipTop && prev.clipBottom === next.clipBottom ? prev : next));
          if (observer == null && typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(measure);
            if (region.parentElement) observer.observe(region.parentElement);
            observer.observe(region);
          }
        };
        measure();
        window.addEventListener('resize', measure);
        return () => {
          window.removeEventListener('resize', measure);
          if (scrollport && onScroll) scrollport.removeEventListener('scroll', onScroll);
          if (observer) observer.disconnect();
          if (region && region.isConnected) {
            region.style.paddingTop = '';
            region.style.boxSizing = '';
          }
        };
      }, [collapsed]);

      // Keep the selected session visible (centred) when the selection changes.
      React.useEffect(() => {
        if (collapsed) return;
        const list = listRef.current;
        if (!list || currentId == null) return;
        const items = list.querySelectorAll('[data-rs-id]');
        let target = null;
        for (const item of items) if (item.dataset.rsId === currentId) { target = item; break; }
        if (!target) return;
        const lr = list.getBoundingClientRect();
        const tr = target.getBoundingClientRect();
        if (tr.top >= lr.top && tr.bottom <= lr.bottom) return;
        const next = list.scrollTop + (tr.top - lr.top) - (lr.height - tr.height) / 2;
        list.scrollTop = Math.max(0, next);
      }, [currentId, collapsed, rows.length, rect]);

      // A global search jump can target the already-current session; scroll
      // and briefly mark its recent-list row even when selection did not change.
      React.useEffect(() => {
        if (!revealRequest || revealRequest.nonce !== seenRevealRef.current
          || revealRequest.nonce === scrolledRevealRef.current || collapsed) return undefined;
        const timer = window.setTimeout(() => {
          const list = listRef.current;
          if (!list) return;
          const row = Array.from(list.querySelectorAll('[data-rs-id]'))
            .find((element) => element.getAttribute('data-rs-id') === revealRequest.sessionId);
          if (!row) return;
          scrolledRevealRef.current = revealRequest.nonce;
          row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          flashRow(row);
        }, 60);
        return () => window.clearTimeout(timer);
      }, [revealRequest, collapsed, rows.length]);

      const header = h('div', { className: 'rsx-head' },
        h('button', {
          type: 'button',
          className: 'rsx-collapse',
          'aria-expanded': collapsed ? 'false' : 'true',
          'aria-label': collapsed ? t('aria.expand') : t('aria.collapse'),
          onClick: () => setCollapsed((v) => !v),
        },
          h(Chevron, { open: !collapsed }),
          h('span', { className: 'rsx-title' }, t('title')),
          h('span', { className: 'rsx-count' }, String(rows.length))),
        h('button', {
          type: 'button',
          className: 'rsx-search',
          'aria-label': t('aria.search'),
          title: t('aria.search'),
          tabIndex: 0,
          onClick: (e) => {
            e.stopPropagation();
            if (typeof openSearch === 'function') openSearch();
          },
        }, h(SearchGlyph)));

      const revealIndex = revealRequest ? rows.findIndex((row) => row.id === revealRequest.sessionId) : -1;
      const recentVisibleCount = Math.max(100, revealIndex + 1);
      const listHeight = Math.max(48, panelHeight - 36);
      let body = null;
      if (!collapsed) {
        body = rows.length === 0
          ? h('div', { className: 'rsx-empty', style: { height: listHeight + 'px' } }, t('empty'))
          : h('div', { className: 'rsx-list', role: 'tree', ref: listRef, style: { height: listHeight + 'px' }, onScroll: () => setTip(null) },
              rows.slice(0, recentVisibleCount).map((row) => {
                const primary = row.statuses[0];
                const baseProps = {
                  'data-rs-id': row.id,
                  className: 'rsx-row' + (row.current ? ' rsx-current' : ''),
                  role: 'treeitem',
                  'aria-selected': row.current ? true : false,
                  tabIndex: 0,
                  draggable: true,
                  'aria-label': t('aria.open', { title: row.title }),
                  onDragStart: (e) => {
                    const dt = e.dataTransfer;
                    if (dt == null) return;
                    // Same native payload as the host workspace Session rows:
                    // DSH's reference plugin turns a drop on a composer into a
                    // native session-reference chip in that composer's draft.
                    dt.effectAllowed = 'copy';
                    dt.setData(SESSION_DRAG_TYPE, row.id);
                    setTip(null);
                    setDraggingId(row.id);
                    dragPreview.start(e, e.currentTarget);
                  },
                  onDragEnd: () => {
                    dragPreview.clear();
                    setDraggingId(null);
                  },
                  onClick: () => {
                    if (typeof openSession === 'function') openSession(row.id);
                    revealInWorkspace(row.id, row.workspaceId, workspaces);
                  },
                  onContextMenu: (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setTip(null);
                    if (typeof openMenu === 'function') openMenu(row.id, row.title, { x: e.clientX, y: e.clientY });
                  },
                  onKeyDown: (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (typeof openSession === 'function') openSession(row.id);
                      revealInWorkspace(row.id, row.workspaceId, workspaces);
                    }
                  },
                };
                const kids = [
                  h('span', { className: 'rsx-status', 'aria-hidden': true }, primary.state === 'idle' ? null : h(StateDot, { state: primary.state })),
                  h('span', { className: 'rsx-name' }, row.title),
                  row.timeCompact ? h('span', { className: 'rsx-time' }, row.timeCompact) : null,
                  row.pinned ? h(PinGlyph) : null,
                ];
                if (ui.HoverCard != null) {
                  return h(ui.HoverCard, {
                    key: row.id,
                    anchor: h('div', baseProps, ...kids),
                    content: h(HoverContent, { row, tw }),
                    openDelayMs: 800,
                    grouped: true,
                    disabled: draggingId === row.id,
                    copyText: row.title,
                    copyLabel: tw('copy'),
                    copiedLabel: tw('hover.copied'),
                  });
                }
                return h('div', {
                  ...baseProps,
                  key: row.id,
                  onMouseEnter: (e) => {
                    if (draggingId != null) return;
                    const r = e.currentTarget.getBoundingClientRect();
                    setTip({ row, top: r.top, left: r.left });
                  },
                  onMouseLeave: () => setTip(null),
                }, ...kids);
              }));
      }

      let tooltip = null;
      if (!collapsed && tip != null) {
        const now = Date.now();
        tooltip = h('div', {
            className: 'rsx-tip',
            style: { top: tip.top + 'px', left: tip.left + 'px' },
            role: 'tooltip',
          },
            h('div', { className: 'rsx-tip-title' }, tip.row.title),
            tip.row.path ? h('div', { className: 'rsx-tip-path' }, tip.row.path) : null,
            h('div', { className: 'rsx-tip-time' }, hoverTime(tip.row.updatedAt, now, tw)),
            tip.row.statuses.map((st, i) => h('div', { className: 'rsx-tip-status', key: i },
              h(StateDot, { state: st.state }),
              h('span', null, st.label))));
      }

      let dialog = null;
      if (renameState != null) {
        dialog = h('div', {
            className: 'rsx-mask',
            onMouseDown: (e) => { if (e.target === e.currentTarget) closeRename(); },
          },
          h('div', {
              className: 'rsx-dialog',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': t('rename.title'),
              onMouseDown: (e) => e.stopPropagation(),
            },
            h('div', { className: 'rsx-dialog-title' }, t('rename.title')),
            h('input', {
              className: 'rsx-input',
              value: renameDraft,
              autoFocus: true,
              onChange: (e) => setRenameDraft(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter') { e.preventDefault(); confirmRename(); }
                else if (e.key === 'Escape') { e.preventDefault(); closeRename(); }
              },
            }),
            renameError ? h('div', { className: 'rsx-dialog-error' }, renameError) : null,
            h('div', { className: 'rsx-dialog-actions' },
              h('button', { type: 'button', className: 'rsx-btn', disabled: renameBusy, onClick: closeRename }, t('rename.cancel')),
              h('button', { type: 'button', className: 'rsx-btn primary', disabled: renameBusy, onClick: confirmRename }, t('rename.confirm')))));
      }

      const style = rect == null
        ? { display: 'none' }
        : {
            top: rect.top + 'px',
            left: rect.left + 'px',
            width: rect.width + 'px',
            ...(rect.clipTop || rect.clipBottom ? { clipPath: `inset(${rect.clipTop}px 0 ${rect.clipBottom}px 0)` } : {}),
          };

      return h('div', { className: 'rsx-root', style },
        h('style', { key: 'rsx-style' }, CSS),
        header,
        body,
        tooltip,
        dialog);
    }

    // ---- merged session-search plugin (same package and bundle) ----
    function createSessionSearchPlugin(require) {
    const React = require('react')
    const h = React.createElement
    const { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = React
    const NS = 'sessionSearch'
    const HIGHLIGHT_NAME = 'ssx-hit'

    const zh = {
      title: '搜索会话',
      'input.aria': '搜索内容',
      'input.placeholder.current': '在当前会话中搜索消息与思考…',
      'input.placeholder.all': '搜索全部会话标题、消息与历史…',
      clear: '清空搜索',
      close: '关闭搜索',
      'tab.current': '当前会话',
      'tab.all': '全部会话',
      'tabs.aria': '搜索范围',
      'status.current': '{count} 条匹配消息',
      'status.currentPosition': '{current} / {count} 条匹配',
      'status.global': '{count} 条结果',
      'status.searching': '正在搜索…',
      'status.indexing': '正在建立搜索索引，结果可能不完整',
      'status.indexingHint': '搜索索引仍在建立，请稍候或稍后重试。',
      'status.unavailable': '当前环境不支持全文搜索，仅显示标题与路径匹配',
      'status.error': '内容搜索暂时不可用，请稍后重试',
      'status.more': '结果较多，输入更具体的关键词可缩小范围',
      'hint.currentEmpty': '搜索当前会话',
      'hint.currentEmptyBody': '在当前已加载的对话中查找消息、思考与工具记录，并快速滚动定位。',
      'hint.noSession': '当前没有打开的会话',
      'hint.noSessionBody': '切换到“全部会话”可以搜索所有会话与历史消息。',
      'hint.goAll': '去全部会话搜索',
      'hint.currentNoMatch': '没有找到匹配内容',
      'hint.currentNoMatchBody': '可以换个关键词，或切换到“全部会话”搜索更多历史。',
      'hint.currentLoading': '当前会话尚未加载完成',
      'hint.currentLoadingBody': '请稍候再试，或切换到“全部会话”搜索。',
      'hint.globalEmpty': '没有找到匹配的会话或消息',
      'hint.globalEmptyBody': '尝试缩短关键词，或检查是否拼写有误。',
      'hint.globalMetaOnly': '没有找到标题或路径匹配项',
      'filter.aria': '按来源筛选当前会话结果',
      'hint.categoryNoMatch': '“{category}”分类中没有匹配内容',
      'hint.categoryNoMatchBody': '切换到“全部”可以查看其他分类的结果。',
      'hint.showAllResults': '查看全部结果',
      'quick.title': '快捷操作',
      'quick.new': '新建会话',
      'quick.newHint': '在最近的工作区开始新对话',
      'quick.folder': '打开文件夹',
      'quick.folderHint': '把本地目录添加为工作区并打开',
      'quick.working': '正在打开…',
      'recent.title': '最近会话',
      'recent.empty': '暂无最近会话',
      'result.untitled': '未命名会话',
      'result.workspaceFallback': '未分组',
      'result.locate': '定位',
      'result.open': '打开',
      'result.previous': '上一个',
      'result.next': '下一个',
      'result.retry': '重试',
      'result.turn': '第 {turn} 轮',
      'result.workspaceMatch': '工作区匹配',
      'kind.user': '你',
      'kind.assistant': '助手',
      'kind.tool': '工具',
      'kind.command': '命令',
      'kind.context': '上下文',
      'kind.trigger': '触发',
      'kind.system': '系统',
      'kind.other': '对话',
      'category.all': '全部',
      'category.user': '用户',
      'category.trajectory': '轨迹',
      'category.artifact': '交付产物',
      'time.minute': '{count} 分钟前',
      'time.minutes': '{count} 分钟前',
      'time.hour': '{count} 小时前',
      'time.hours': '{count} 小时前',
      'time.day': '{count} 天前',
      'time.days': '{count} 天前',
      'time.justNow': '刚刚',
      'footer.select': '选择',
      'footer.jump': '定位',
      'footer.open': '打开',
      'footer.close': '关闭',
      'footer.tip': 'Esc 关闭搜索，Ctrl/⌘+F 可再次聚焦',
      'notice.locateFailed': '未能在当前对话视图中定位这条消息，请先切回对话视图。',
      'error.openFolder': '无法打开该文件夹，请检查权限或重试。',
      'error.newSession': '无法新建会话，请稍后重试。',
      'shortcut.needConversation': '请先回到对话页面',
      'command.open': '搜索当前会话与全部会话',
    }
    const en = {
      title: 'Search sessions',
      'input.aria': 'Search',
      'input.placeholder.current': 'Search messages and reasoning in this conversation…',
      'input.placeholder.all': 'Search all conversation titles, messages, and history…',
      clear: 'Clear search',
      close: 'Close search',
      'tab.current': 'Current conversation',
      'tab.all': 'All conversations',
      'tabs.aria': 'Search scope',
      'status.current': '{count} matching messages',
      'status.currentPosition': '{current} / {count} matches',
      'status.global': '{count} results',
      'status.searching': 'Searching…',
      'status.indexing': 'Building the search index; results may be incomplete',
      'status.indexingHint': 'The search index is still building. Wait a moment or try again.',
      'status.unavailable': 'Full-text search is unavailable here; showing title and path matches only',
      'status.error': 'Content search is temporarily unavailable. Try again shortly.',
      'status.more': 'More results exist; use a more specific query to narrow them',
      'hint.currentEmpty': 'Search this conversation',
      'hint.currentEmptyBody': 'Find messages, reasoning, and tool records in the loaded transcript, then jump straight to them.',
      'hint.noSession': 'No conversation is open',
      'hint.noSessionBody': 'Switch to All conversations to search every conversation and message.',
      'hint.goAll': 'Search all conversations',
      'hint.currentNoMatch': 'No matching content',
      'hint.currentNoMatchBody': 'Try another keyword, or switch to All conversations to search more history.',
      'hint.currentLoading': 'This conversation is still loading',
      'hint.currentLoadingBody': 'Try again in a moment, or search All conversations.',
      'hint.globalEmpty': 'No matching conversations or messages',
      'hint.globalEmptyBody': 'Try a shorter keyword or check the spelling.',
      'hint.globalMetaOnly': 'No title or path matches',
      'filter.aria': 'Filter current conversation results by source',
      'hint.categoryNoMatch': 'No matches in “{category}”',
      'hint.categoryNoMatchBody': 'Switch to All to see results from other categories.',
      'hint.showAllResults': 'Show all results',
      'quick.title': 'Quick actions',
      'quick.new': 'New chat',
      'quick.newHint': 'Start a new conversation in the most recent workspace',
      'quick.folder': 'Open folder',
      'quick.folderHint': 'Add a local folder as a workspace and open it',
      'quick.working': 'Opening…',
      'recent.title': 'Recent conversations',
      'recent.empty': 'No recent conversations',
      'result.untitled': 'Untitled conversation',
      'result.workspaceFallback': 'Ungrouped',
      'result.locate': 'Locate',
      'result.open': 'Open',
      'result.previous': 'Previous',
      'result.next': 'Next',
      'result.retry': 'Retry',
      'result.turn': 'turn {turn}',
      'result.workspaceMatch': 'Workspace match',
      'kind.user': 'You',
      'kind.assistant': 'Assistant',
      'kind.tool': 'Tool',
      'kind.command': 'Command',
      'kind.context': 'Context',
      'kind.trigger': 'Trigger',
      'kind.system': 'System',
      'kind.other': 'Conversation',
      'category.all': 'All',
      'category.user': 'You',
      'category.trajectory': 'Trajectory',
      'category.artifact': 'Artifacts',
      'time.minute': '{count} minute ago',
      'time.minutes': '{count} minutes ago',
      'time.hour': '{count} hour ago',
      'time.hours': '{count} hours ago',
      'time.day': '{count} day ago',
      'time.days': '{count} days ago',
      'time.justNow': 'just now',
      'footer.select': 'select',
      'footer.jump': 'locate',
      'footer.open': 'open',
      'footer.close': 'close',
      'footer.tip': 'Esc closes search; Ctrl/⌘+F focuses it again',
      'notice.locateFailed': 'Could not locate this message in the current conversation view. Switch back to the conversation and try again.',
      'error.openFolder': 'Could not open that folder. Check permissions and try again.',
      'error.newSession': 'Could not start a new conversation. Try again shortly.',
      'shortcut.needConversation': 'Return to a conversation first',
      'command.open': 'Search current and all conversations',
    }

    const KIND_LABEL_KEYS = {
      user: 'kind.user',
      steering: 'kind.user',
      'assistant-step': 'kind.assistant',
      'tool-call': 'kind.tool',
      command: 'kind.command',
      'manual-compaction': 'kind.command',
      context: 'kind.context',
      'turn-trigger': 'kind.trigger',
      'system-prompt': 'kind.system',
      compaction: 'kind.system',
      'model-retry': 'kind.system',
      'turn-error': 'kind.system',
      'turn-max-tokens': 'kind.system',
      'inherited-history': 'kind.system',
      'turn-process': 'kind.system',
      'turn-tail': 'kind.system',
    }
    const SKIP_TEXT_KEYS = new Set([
      'id', 'messageId', 'callId', 'parentCallId', 'subCallId', 'time', 'seq', 'turn', 'step',
      'anchorSeq', 'status', 'usage', 'key', 'provider', 'model', 'route', 'routes', 'args',
      'isError', 'kind', 'phase', 'createdAt', 'updatedAt', 'rpcId', 'type', 'source', 'producer',
      'form', 'waking', 'finalNode', 'blocks', 'root', 'meta', 'timing', 'callTime',
    ])
    const EMPTY_SOURCE = {
      subscribe: () => () => {},
      getSnapshot: () => null,
    }
    const IDLE_REMOTE = {
      query: '', status: 'idle', items: [], hasMore: false, available: true, complete: true, progress: undefined,
    }
    const SEARCH_CATEGORIES = ['user', 'trajectory', 'artifact']

    function sanitizeQuery(value) {
      return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200)
    }

    function parseTerms(query) {
      const cleaned = sanitizeQuery(query).replaceAll('"', ' ').toLowerCase()
      const terms = cleaned.split(/\s+/).filter(Boolean)
      return [...new Set(terms)]
    }

    function isLowSurrogate(code) { return code >= 0xdc00 && code <= 0xdfff }
    function isHighSurrogate(code) { return code >= 0xd800 && code <= 0xdbff }

    function findRanges(text, terms) {
      const lower = text.toLowerCase()
      if (lower.length !== text.length || terms.length === 0) return []
      const found = []
      for (const term of terms) {
        let at = lower.indexOf(term)
        while (at !== -1) {
          found.push({ start: at, end: at + term.length })
          at = lower.indexOf(term, at + term.length)
        }
      }
      found.sort((left, right) => left.start - right.start || right.end - left.end)
      const merged = []
      for (const range of found) {
        const last = merged[merged.length - 1]
        if (last !== undefined && range.start <= last.end) last.end = Math.max(last.end, range.end)
        else merged.push({ ...range })
      }
      return merged
    }

    function snippetFor(text, terms, lead = 46, trail = 150) {
      const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
      if (flat === '' || terms.length === 0) return null
      const lower = flat.toLowerCase()
      let first = -1
      for (const term of terms) {
        const at = lower.indexOf(term)
        if (at !== -1 && (first === -1 || at < first)) first = at
      }
      if (first === -1) return null
      let start = Math.max(0, first - lead)
      if (start > 0 && isLowSurrogate(flat.charCodeAt(start))) start -= 1
      let end = Math.min(flat.length, first + trail)
      if (end < flat.length && isHighSurrogate(flat.charCodeAt(end - 1))) end += 1
      const snippet = (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '')
      return { text: snippet, ranges: findRanges(snippet, terms) }
    }

    function appendText(value, parts, seen, depth) {
      if (value === null || value === undefined || depth > 8) return
      if (typeof value === 'string') {
        if (value.trim() !== '') parts.push(value)
        return
      }
      if (Array.isArray(value)) {
        for (const item of value) appendText(item, parts, seen, depth + 1)
        return
      }
      if (typeof value !== 'object') return
      if (seen.has(value)) return
      seen.add(value)
      for (const [key, entry] of Object.entries(value)) {
        if (SKIP_TEXT_KEYS.has(key)) continue
        appendText(entry, parts, seen, depth + 1)
      }
    }

    function appendToolText(node, parts, seen, depth) {
      if (node === null || node === undefined || typeof node !== 'object' || depth > 8) return
      if (seen.has(node)) return
      seen.add(node)
      if (typeof node.name === 'string' && node.name.trim() !== '') parts.push(node.name)
      if (typeof node.argsRaw === 'string' && node.argsRaw.trim() !== '') parts.push(node.argsRaw)
      if (node.content !== undefined) appendText(node.content, parts, seen, depth + 1)
      if (node.error !== undefined) appendText(node.error, parts, seen, depth + 1)
      if (Array.isArray(node.subCalls)) {
        for (const child of node.subCalls) appendToolText(child, parts, seen, depth + 1)
      }
    }

    /** Extract human-searchable text from one Chat node, including collapsed details. */
    function nodeSearchText(node) {
      if (node === null || node === undefined) return ''
      const data = node.data ?? {}
      const parts = []
      const seen = new WeakSet()
      if (Array.isArray(data.blocks)) {
        for (const block of data.blocks) {
          if (block === null || block === undefined) continue
          if ((block.kind === 'text' || block.kind === 'reasoning') && typeof block.text === 'string') {
            if (block.text.trim() !== '') parts.push(block.text)
          } else if (block.kind === 'tool-call') {
            if (typeof block.name === 'string') parts.push(block.name)
            if (typeof block.argsRaw === 'string') parts.push(block.argsRaw)
          }
        }
      }
      for (const [key, value] of Object.entries(data)) {
        if (SKIP_TEXT_KEYS.has(key)) continue
        appendText(value, parts, seen, 1)
      }
      if (data.root !== undefined) appendToolText(data.root, parts, seen, 1)
      return parts.join('\n')
    }

    function turnOfNode(node) {
      const location = node?.location
      return location?.kind === 'turn' || location?.kind === 'step' ? location.turn.turn : null
    }

    function collectBlocksText(blocks, kinds) {
      if (!Array.isArray(blocks)) return ''
      const parts = []
      for (const block of blocks) {
        if (block === null || block === undefined) continue
        if (kinds !== undefined && !kinds.includes(block.kind)) continue
        if ((block.kind === 'text' || block.kind === 'reasoning') && typeof block.text === 'string') {
          if (block.text.trim() !== '') parts.push(block.text)
        }
      }
      return parts.join('\n\n')
    }

    function tailIndex(snapshot) {
      const closingByTurn = new Map()
      const tailByTurn = new Map()
      const tailBySeq = new Map()
      const values = typeof snapshot?.nodes?.values === 'function' ? snapshot.nodes.values() : []
      for (const node of values) {
        if (node?.kind !== 'turn-tail') continue
        const turn = turnOfNode(node)
        if (turn === null) continue
        tailByTurn.set(turn, node)
        const closing = node.data?.closing
        if (closing?.finalNode?.seq !== undefined) {
          closingByTurn.set(turn, closing.finalNode.seq)
          tailBySeq.set(closing.finalNode.seq, node)
        }
      }
      return { closingByTurn, tailByTurn, tailBySeq }
    }

    function deliverableDocuments(snapshot, tails) {
      const documents = []
      const turns = snapshot?.timeline?.turns
      if (turns === undefined || turns === null || typeof turns.values !== 'function') return documents
      for (const turn of turns.values()) {
        const turnNumber = typeof turn?.turn === 'number' ? turn.turn : undefined
        const tail = turnNumber === undefined ? undefined : tails.tailByTurn.get(turnNumber)
        if (tail === undefined) continue
        let deliverables
        try {
          deliverables = turn.data?.get?.('deliverables')
        } catch {
          deliverables = undefined
        }
        if (deliverables === undefined || deliverables === null) continue
        const paths = []
        const addPath = (value) => {
          const path = typeof value === 'string' ? value : value?.path
          if (typeof path !== 'string') return
          const trimmed = path.trim()
          if (trimmed !== '' && !paths.includes(trimmed)) paths.push(trimmed)
        }
        for (const file of Array.isArray(deliverables.presented) ? deliverables.presented : []) addPath(file)
        for (const file of Array.isArray(deliverables.produced) ? deliverables.produced : []) addPath(file)
        if (paths.length === 0) continue
        documents.push({
          key: tail.key,
          category: 'artifact',
          subkind: 'file',
          turn: turnNumber,
          nodeKind: 'deliverables',
          text: paths.join('\n'),
          reasoningText: '',
        })
      }
      return documents
    }

    /**
     * Build searchable documents from the loaded Chat snapshot. Each document
     * carries its quick-filter category and the node key used for scrolling.
     */
    function collectSearchDocuments(snapshot) {
      if (snapshot === null || snapshot === undefined) return []
      const documents = []
      const tails = tailIndex(snapshot)
      const order = Array.isArray(snapshot.order) ? snapshot.order : []
      const closingSeen = new Set()
      for (const key of order) {
        const node = snapshot.nodes?.get?.(key)
        if (node === undefined || node === null) continue
        const turn = turnOfNode(node)
        if (node.kind === 'assistant-step') {
          const blocks = Array.isArray(node.data?.blocks) ? node.data.blocks : []
          const closingSeq = turn === null ? undefined : tails.closingByTurn.get(turn)
          const isClosing = closingSeq !== undefined && node.data?.finalNode?.seq === closingSeq
          if (isClosing) closingSeen.add(closingSeq)
          const reasoningText = collectBlocksText(blocks, ['reasoning'])
          const conclusionText = isClosing ? collectBlocksText(blocks, ['text']) : ''
          const assistantText = isClosing
            ? reasoningText
            : [reasoningText, collectBlocksText(blocks, ['text'])].filter(Boolean).join('\n\n')
          if (assistantText !== '') {
            documents.push({
              key, category: 'trajectory', subkind: 'assistant', turn, nodeKind: node.kind,
              text: assistantText, reasoningText,
            })
          }
          if (conclusionText !== '') {
            documents.push({
              key, category: 'artifact', subkind: 'conclusion', turn, nodeKind: node.kind,
              text: conclusionText, reasoningText: '',
            })
          }
          continue
        }
        if (node.kind === 'turn-tail' || node.kind === 'turn-process') continue
        const text = nodeSearchText(node)
        if (text === '') continue
        let category = 'trajectory'
        let subkind = 'node'
        if (node.kind === 'user' || node.kind === 'steering') {
          category = 'user'
          subkind = 'user'
        } else if (node.kind === 'tool-call') {
          subkind = 'tool'
          if (node.data?.root?.name === 'present') {
            category = 'artifact'
            subkind = 'present'
          }
        }
        documents.push({ key, category, subkind, turn, nodeKind: node.kind, text, reasoningText: '' })
      }
      // A closing message with no materialized assistant row is still searchable
      // through its completed turn tail.
      for (const [seq, tail] of tails.tailBySeq) {
        if (closingSeen.has(seq)) continue
        const text = collectBlocksText(tail.data?.closing?.blocks, ['text'])
        if (text === '') continue
        documents.push({
          key: tail.key, category: 'artifact', subkind: 'conclusion', turn: turnOfNode(tail), nodeKind: 'turn-tail',
          text, reasoningText: '',
        })
      }
      documents.push(...deliverableDocuments(snapshot, tails))
      return documents
    }

    /** Search loaded Chat nodes in transcript order, returning categorized snippets and stable node keys. */
    function searchChatSnapshot(snapshot, terms) {
      if (snapshot === null || snapshot === undefined || terms.length === 0) return []
      const results = []
      for (const document of collectSearchDocuments(snapshot)) {
        const lower = document.text.toLowerCase()
        if (!terms.every(term => lower.includes(term))) continue
        const snippet = snippetFor(document.text, terms)
        if (snippet === null) continue
        let fromReasoning = false
        if (document.reasoningText !== '') {
          const reasoningLower = document.reasoningText.toLowerCase()
          fromReasoning = terms.every(term => reasoningLower.includes(term))
        }
        results.push({
          key: document.key,
          kind: document.nodeKind,
          category: document.category,
          subkind: document.subkind,
          turn: document.turn,
          snippet: snippet.text,
          ranges: snippet.ranges,
          fromReasoning,
        })
      }
      return results
    }

    function mergeSearchItems(existing, incoming) {
      const output = []
      const indexById = new Map()
      const add = (item) => {
        if (item === null || item === undefined || typeof item.sessionId !== 'string') return
        const at = indexById.get(item.sessionId)
        if (at === undefined) {
          indexById.set(item.sessionId, output.length)
          output.push(item)
        } else output[at] = item
      }
      for (const item of existing) add(item)
      for (const item of incoming) add(item)
      return output
    }

    function baseName(path) {
      const parts = String(path ?? '').replace(/[\\/]+$/g, '').split(/[\\/]/)
      return parts[parts.length - 1] || String(path ?? '')
    }

    function workspaceTitleFor(sessionId, row, workspaces, t) {
      const workspace = workspaces.find(candidate => Array.isArray(candidate.sessionIds) && candidate.sessionIds.includes(sessionId))
      if (workspace !== undefined) {
        if (typeof workspace.title === 'string' && workspace.title.trim() !== '') return workspace.title.trim()
        if (typeof workspace.path === 'string' && workspace.path.trim() !== '') return baseName(workspace.path)
      }
      if (row !== undefined && typeof row.cwd === 'string' && row.cwd.trim() !== '') return baseName(row.cwd)
      return t('result.workspaceFallback')
    }

    function rowTitle(row, fallback, t) {
      if (row !== undefined && typeof row.title === 'string' && row.title.trim() !== '') return row.title.trim()
      if (typeof fallback === 'string' && fallback.trim() !== '') return fallback.trim()
      if (row !== undefined && typeof row.displayTitle === 'string' && row.displayTitle.trim() !== '') return row.displayTitle.trim()
      return t('result.untitled')
    }

    function isListedRow(row, archivedSet) {
      return row !== undefined && row !== null
        && row.blank !== true && row.origin !== 'subagent' && !archivedSet.has(row.id)
    }

    function searchMetadata(list, workspaces, archivedSet, terms, t) {
      if (terms.length === 0 || list === null || list === undefined) return []
      const ids = Array.isArray(list.ids) ? list.ids : []
      const phrase = terms.join(' ')
      const results = []
      for (const id of ids) {
        const row = list.byId?.[id]
        if (!isListedRow(row, archivedSet)) continue
        const title = rowTitle(row, undefined, t)
        const workspace = workspaceTitleFor(id, row, workspaces, t)
        const titleLower = title.toLowerCase()
        const displayLower = String(row.displayTitle ?? '').toLowerCase()
        const workspaceLower = workspace.toLowerCase()
        const pathLower = String(row.cwd ?? '').toLowerCase()
        const idLower = String(id).toLowerCase()
        const haystack = [titleLower, displayLower, workspaceLower, pathLower, idLower].join('\n')
        if (!terms.every(term => haystack.includes(term))) continue
        let score = 0
        if (titleLower.includes(phrase)) score += 8
        if (titleLower.startsWith(phrase)) score += 6
        if (displayLower.includes(phrase)) score += 2
        for (const term of terms) {
          if (titleLower.includes(term)) score += 3
          if (workspaceLower.includes(term)) score += 1
          if (pathLower.includes(term)) score += 0.5
          if (idLower.includes(term)) score += 0.25
        }
        const updatedAt = typeof row.updatedAt === 'number' ? row.updatedAt : 0
        const workspaceMatch = terms.every(term => workspaceLower.includes(term))
        results.push({
          sessionId: id,
          title,
          workspace,
          workspaceMatch,
          updatedAt,
          score,
          source: 'meta',
        })
      }
      results.sort((left, right) => (right.score - left.score) || (right.updatedAt - left.updatedAt) || (left.sessionId < right.sessionId ? 1 : -1))
      return results.slice(0, 8)
    }

    function recentSessions(list, workspaces, archivedSet, t, limit = 8) {
      if (list === null || list === undefined) return []
      const ids = Array.isArray(list.ids) ? list.ids : []
      const rows = []
      for (const id of ids) {
        const row = list.byId?.[id]
        if (!isListedRow(row, archivedSet)) continue
        rows.push({
          sessionId: id,
          title: rowTitle(row, undefined, t),
          workspace: workspaceTitleFor(id, row, workspaces, t),
          updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
        })
      }
      rows.sort((left, right) => right.updatedAt - left.updatedAt)
      return rows.slice(0, limit)
    }

    function relativeTime(updatedAt, t, now = Date.now()) {
      if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt <= 0) return ''
      const seconds = Math.max(0, Math.round((now - updatedAt) / 1000))
      if (seconds < 60) return t('time.justNow')
      const minutes = Math.floor(seconds / 60)
      if (minutes < 60) return t(minutes === 1 ? 'time.minute' : 'time.minutes', { count: minutes })
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return t(hours === 1 ? 'time.hour' : 'time.hours', { count: hours })
      const days = Math.floor(hours / 24)
      if (days < 7) return t(days === 1 ? 'time.day' : 'time.days', { count: days })
      return new Date(updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    }

    function selectCurrentSession(state) {
      const ids = Array.isArray(state?.ids) ? state.ids : []
      for (const id of ids) {
        const row = state.byId?.[id]
        if (row !== undefined && (row.retainedBy?.mainView ?? 0) > 0) return id
      }
      return undefined
    }

    function kindLabel(kind, t) {
      return t(KIND_LABEL_KEYS[kind] ?? 'kind.other')
    }

    function createSearchController() {
      let state = { open: false, openCount: 0, focusCount: 0 }
      const listeners = new Set()
      const emit = () => { for (const listener of [...listeners]) listener() }
      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot() { return state },
        open() {
          const fresh = !state.open
          state = {
            open: true,
            openCount: state.openCount + (fresh ? 1 : 0),
            focusCount: state.focusCount + 1,
          }
          emit()
        },
        close() {
          if (!state.open) return
          state = { ...state, open: false }
          emit()
        },
      }
    }

    function Icon({ name, size = 16 }) {
      const common = {
        viewBox: '0 0 20 20', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: false,
      }
      switch (name) {
        case 'search':
          return h('svg', common, h('circle', { cx: 8.5, cy: 8.5, r: 5.2 }), h('path', { d: 'm12.4 12.4 4.3 4.3' }))
        case 'plus':
          return h('svg', common, h('path', { d: 'M10 4.2v11.6M4.2 10h11.6' }))
        case 'folder':
          return h('svg', common, h('path', { d: 'M2.8 5.3A1.3 1.3 0 0 1 4.1 4h3.1l1.6 1.7h7.1a1.3 1.3 0 0 1 1.3 1.3v7.7a1.3 1.3 0 0 1-1.3 1.3H4.1a1.3 1.3 0 0 1-1.3-1.3z' }))
        case 'close':
          return h('svg', common, h('path', { d: 'm5.2 5.2 9.6 9.6M14.8 5.2l-9.6 9.6' }))
        case 'chat':
          return h('svg', common, h('path', { d: 'M4.1 4.2h11.8a1.3 1.3 0 0 1 1.3 1.3v7.2a1.3 1.3 0 0 1-1.3 1.3H9l-3.7 2.6v-2.6H4.1a1.3 1.3 0 0 1-1.3-1.3V5.5a1.3 1.3 0 0 1 1.3-1.3Z' }))
        case 'clock':
          return h('svg', common, h('circle', { cx: 10, cy: 10, r: 6.5 }), h('path', { d: 'M10 6.2V10l2.5 1.6' }))
        case 'arrow-right':
          return h('svg', common, h('path', { d: 'M4 10h12M11.5 5.5 16 10l-4.5 4.5' }))
        case 'file-search':
          return h('svg', common,
            h('path', { d: 'M5 2.8h6.2l3.8 3.8v4' }),
            h('path', { d: 'M11.2 2.8V6.6H15M5 2.8a1.2 1.2 0 0 0-1.2 1.2v12a1.2 1.2 0 0 0 1.2 1.2h5.2' }),
            h('circle', { cx: 12.6, cy: 12.4, r: 2.7 }),
            h('path', { d: 'm14.6 14.4 2.1 2.1' }))
        case 'check':
          return h('svg', common, h('path', { d: 'm4.8 10.3 3.2 3.2 7.1-7.1' }))
        default:
          return h('svg', common, h('circle', { cx: 10, cy: 10, r: 6 }))
      }
    }

    function HighlightedText({ text, ranges }) {
      if (!Array.isArray(ranges) || ranges.length === 0) return text
      const nodes = []
      let cursor = 0
      for (const range of ranges) {
        if (range.start < cursor || range.end > text.length) continue
        if (range.start > cursor) nodes.push(text.slice(cursor, range.start))
        nodes.push(h('mark', { key: range.start + ':' + range.end, className: 'ssx-mark' }, text.slice(range.start, range.end)))
        cursor = range.end
      }
      if (cursor < text.length) nodes.push(text.slice(cursor))
      return nodes
    }

    const CSS = `
      .ssx-dialog{position:fixed;inset:10vh auto auto 50%;transform:translateX(-50%);box-sizing:border-box;width:min(680px,calc(100vw - 32px));height:min(68vh,560px);max-height:calc(100vh - 32px);margin:0;padding:0;border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);box-shadow:0 24px 64px var(--dsw-alias-bg-mask-3,var(--dsw-alias-bg-mask-2));overflow:hidden;font:inherit;font-size:13px;line-height:1.5;color-scheme:inherit}
      .ssx-dialog[open]{display:flex;flex-direction:column}
      .ssx-dialog::backdrop{background:var(--dsw-alias-bg-mask-2,var(--dsw-alias-bg-mask-1));backdrop-filter:blur(2px)}
      .ssx-dialog *{box-sizing:border-box}
      .ssx-shell{display:flex;flex-direction:column;flex:1;min-height:0;height:100%}
      .ssx-search-row{display:flex;align-items:center;gap:10px;flex:none;padding:13px 14px 11px}
      .ssx-search-row:focus-within{box-shadow:inset 0 -1px 0 var(--dsw-alias-brand-primary)}
      .ssx-search-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary)}
      .ssx-input{flex:1;min-width:0;height:28px;padding:0;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:15px;line-height:28px;box-shadow:none}
      .ssx-input::placeholder{color:var(--dsw-alias-label-tertiary);opacity:1}
      .ssx-input::-webkit-search-cancel-button,.ssx-input::-webkit-search-decoration{display:none}
      .ssx-icon-button{flex:none;width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;cursor:pointer}
      .ssx-icon-button:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary)}
      .ssx-icon-button:focus-visible,.ssx-row:focus-visible,.ssx-tab:focus-visible,.ssx-link:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:-2px}
      .ssx-keycap{flex:none;padding:1px 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:5px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:16px;white-space:nowrap}
      .ssx-tabs{display:flex;align-items:center;gap:3px;flex:none;padding:0 14px;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .ssx-tab{appearance:none;position:relative;display:inline-flex;align-items:center;gap:6px;padding:8px 8px 10px;border:0;border-bottom:2px solid transparent;border-radius:7px 7px 0 0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;font-weight:600;line-height:19px;cursor:pointer}
      .ssx-tab:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary)}
      .ssx-tab[aria-selected="true"]{border-bottom-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}
      .ssx-tab-icon{display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary)}
      .ssx-tab[aria-selected="true"] .ssx-tab-icon{color:var(--dsw-alias-brand-primary)}
      .ssx-tab-count{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:17px;padding:0 5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-tertiary);font-size:9.5px;line-height:17px;font-weight:600;font-variant-numeric:tabular-nums}
      .ssx-tab[aria-selected="true"] .ssx-tab-count{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-primary)}
      .ssx-categories{display:flex;gap:5px;flex:none;overflow-x:auto;padding:0 8px 7px;scrollbar-width:none}
      .ssx-categories::-webkit-scrollbar{display:none}
      .ssx-chip{appearance:none;flex:none;display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:3px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:10.5px;line-height:16px;cursor:pointer;white-space:nowrap}
      .ssx-chip:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary)}
      .ssx-chip[data-active]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 34%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-brand-primary) 11%,transparent);color:var(--dsw-alias-brand-primary);font-weight:600}
      .ssx-chip:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:1px}
      .ssx-chip-count{font-size:9.5px;line-height:15px;font-variant-numeric:tabular-nums;opacity:.78}
      .ssx-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:7px 8px 9px;scrollbar-gutter:stable}
      .ssx-body::-webkit-scrollbar{width:8px}
      .ssx-body::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l2,var(--dsw-alias-border-l2));border-radius:4px;border:2px solid transparent;background-clip:padding-box}
      .ssx-status-line{display:flex;align-items:center;gap:6px;min-height:22px;padding:2px 8px 5px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
      .ssx-step-buttons{display:flex;align-items:center;gap:3px;margin-left:auto}
      .ssx-step-button{appearance:none;display:inline-flex;align-items:center;gap:3px;min-height:24px;padding:2px 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:10.5px;line-height:15px;cursor:pointer;white-space:nowrap}
      .ssx-step-button:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary)}
      .ssx-step-button:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:-2px}
      .ssx-spinner{flex:none;width:11px;height:11px;border:1.5px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;animation:ssxSpin .8s linear infinite}
      .ssx-section-title{padding:8px 8px 4px;font-size:11px;line-height:17px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-tertiary)}
      .ssx-row{appearance:none;width:100%;display:flex;align-items:center;gap:10px;padding:8px 9px;border:0;border-radius:9px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
      .ssx-row:hover,.ssx-row[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
      .ssx-row-icon{flex:none;width:29px;height:29px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-secondary)}
      .ssx-row[data-active="true"] .ssx-row-icon{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,var(--dsw-alias-border-l1))}
      .ssx-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
      .ssx-row-title{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
      .ssx-row-sub{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
      .ssx-row-meta{flex:none;max-width:38%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
      .ssx-row-enter{flex:none;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);opacity:.65}
      .ssx-row:hover .ssx-row-enter,.ssx-row[data-active="true"] .ssx-row-enter{color:var(--dsw-alias-brand-primary);opacity:1}
      .ssx-mark{padding:0 1px;border-radius:3px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,transparent);color:inherit}
      .ssx-empty{min-height:240px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:22px 18px;text-align:center}
      .ssx-empty-icon{width:42px;height:42px;margin-bottom:4px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:13px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-tertiary)}
      .ssx-empty-title{font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary)}
      .ssx-empty-text{max-width:380px;font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary)}
      .ssx-link{appearance:none;display:inline-flex;align-items:center;gap:4px;margin-top:4px;padding:4px 8px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
      .ssx-link:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,transparent)}
      .ssx-notice{margin:4px 8px 7px;padding:7px 9px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent);color:var(--dsw-alias-state-error-primary);font-size:11.5px;line-height:1.55}
      .ssx-skeleton{display:flex;align-items:center;gap:10px;padding:8px 9px}
      .ssx-skeleton-icon{flex:none;width:29px;height:29px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base))}
      .ssx-skeleton-lines{flex:1;display:flex;flex-direction:column;gap:5px}
      .ssx-skeleton-line{height:9px;border-radius:5px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));animation:ssxSkeleton 1.4s ease-in-out infinite}
      .ssx-skeleton-line.short{width:42%}
      .ssx-footer{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 14px;border-top:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-base) 32%,transparent);color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:16px}
      .ssx-keys{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;min-width:0}
      .ssx-key{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
      .ssx-key kbd{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border:1px solid var(--dsw-alias-border-l1);border-radius:4px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-secondary);font:inherit;font-size:9.5px;line-height:14px}
      .ssx-footer-tip{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .ssx-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
      ::highlight(ssx-hit){background-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent);color:inherit}
      @keyframes ssxSpin{to{transform:rotate(360deg)}}
      @keyframes ssxSkeleton{0%,100%{opacity:.38}50%{opacity:.85}}
      @media (prefers-reduced-motion:reduce){.ssx-spinner,.ssx-skeleton-line{animation:none}.ssx-dialog *{scroll-behavior:auto!important}}
      @media (max-width:560px){
        .ssx-dialog{inset-block-start:6vh;width:calc(100vw - 16px);height:min(78vh,620px);max-height:calc(100vh - 24px);border-radius:13px}
        .ssx-row{flex-wrap:wrap}
        .ssx-row-meta{display:block;max-width:100%;flex-basis:100%;margin-top:-4px;padding-left:39px;text-align:left;white-space:normal}
        .ssx-footer-tip{display:none}
        .ssx-search-row{padding:11px 11px 9px}
        .ssx-tabs{padding:0 10px}
        .ssx-footer{padding:6px 11px}
      }
    `

    function cssEscape(value) {
      if (globalThis.CSS !== undefined && typeof globalThis.CSS.escape === 'function') return globalThis.CSS.escape(String(value))
      return String(value).replace(/["\\]/g, '\\$&')
    }

    function clearDocumentHighlight() {
      if (globalThis.CSS?.highlights !== undefined) globalThis.CSS.highlights.delete(HIGHLIGHT_NAME)
    }

    function highlightInElement(element, terms) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (node.nodeValue === null || node.nodeValue.trim() === '') return NodeFilter.FILTER_REJECT
          const parent = node.parentElement
          if (parent !== null && parent.closest('script, style') !== null) return NodeFilter.FILTER_REJECT
          return NodeFilter.FILTER_ACCEPT
        },
      })
      const ranges = []
      let primary = null
      let node
      while ((node = walker.nextNode()) !== null) {
        const localRanges = findRanges(node.nodeValue, terms)
        if (localRanges.length === 0) continue
        const complete = terms.every(term => node.nodeValue.toLowerCase().includes(term))
        for (const range of localRanges) {
          const domRange = document.createRange()
          domRange.setStart(node, range.start)
          domRange.setEnd(node, range.end)
          ranges.push(domRange)
          if (primary === null && complete) primary = domRange
        }
      }
      if (ranges.length > 0 && globalThis.CSS?.highlights !== undefined && typeof globalThis.Highlight === 'function') {
        globalThis.CSS.highlights.set(HIGHLIGHT_NAME, new globalThis.Highlight(...ranges))
      }
      return primary ?? ranges[0] ?? null
    }

    function pickChatTarget(candidates, result, terms) {
      if (candidates.length === 0) return null
      const groupOf = element => element.getAttribute?.('data-chat-group-part')
      const textMatches = (element) => {
        const text = String(element.textContent ?? '').toLowerCase()
        return terms.every(term => text.includes(term))
      }
      const response = candidates.filter(element => {
        const group = groupOf(element)
        return group === null || group === 'response'
      })
      if (result.subkind === 'conclusion') {
        return response.find(textMatches) ?? response[0] ?? candidates.find(textMatches) ?? candidates[0]
      }
      if (result.subkind === 'assistant' && result.fromReasoning) {
        const reasoning = candidates.filter(element => groupOf(element) === 'reasoning')
        return reasoning.find(textMatches) ?? reasoning[0] ?? candidates.find(textMatches) ?? candidates[0]
      }
      return candidates.find(textMatches) ?? response[0] ?? candidates[0]
    }

    function scrollRangeIntoView(range, fallback, reduced) {
      try {
        const rect = range.getBoundingClientRect()
        const scroller = range.startContainer.parentElement?.closest('[data-conversation-scroll]')
        if (scroller !== null && scroller !== undefined && (rect.height > 0 || rect.width > 0)) {
          const view = scroller.getBoundingClientRect()
          const top = scroller.scrollTop + (rect.top + rect.height / 2) - (view.top + view.height / 2)
          scroller.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' })
          return
        }
      } catch { /* fall back to scrolling the node */ }
      fallback.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center', inline: 'nearest' })
    }

    const SessionSearchRoot = memo(function SessionSearchRoot(props) {
      const { controller } = props
      const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
      const currentSessionId = props.useSessions(selectCurrentSession)
      return h(React.Fragment, null,
        h('style', { key: 'style' }, CSS),
        state.open
          ? h(SearchPanel, {
            key: state.openCount,
            ...props,
            currentSessionId,
            focusToken: state.focusCount,
            onClose: controller.close,
          })
          : null)
    })

    const SearchPanel = memo(function SearchPanel(props) {
      const {
        useSessions, useWorkspaces, getChat, searchSessions, openSession, newSession, openFolder, revealSession,
        currentSessionId, focusToken, onClose, platform, t,
      } = props
      const dialogRef = useRef(null)
      const inputRef = useRef(null)
      const bodyRef = useRef(null)
      const previousFocus = useRef(typeof document !== 'undefined' ? document.activeElement : null)
      const preserveHighlightRef = useRef(false)
      const uid = useId()
      const tabBase = uid + '-ssx-tab'
      const [tab, setTab] = useState('current')
      const [query, setQuery] = useState('')
      const [activeIndex, setActiveIndex] = useState(-1)
      const [currentCategory, setCurrentCategory] = useState('all')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState('')
      const [remote, setRemote] = useState(IDLE_REMOTE)
      const [retryTick, setRetryTick] = useState(0)
      const list = useSessions(state => state)
      const workspaces = useWorkspaces(state => state.items)
      const archivedIds = useWorkspaces(state => state.archivedSessionIds)
      const archivedSet = useMemo(() => new Set(Array.isArray(archivedIds) ? archivedIds : []), [archivedIds])
      const terms = useMemo(() => parseTerms(query), [query])
      const effectiveQuery = terms.join(' ')

      const chatSource = useMemo(
        () => currentSessionId !== undefined ? getChat(currentSessionId) : undefined,
        [currentSessionId, getChat])
      const source = useMemo(() => {
        if (chatSource === undefined || chatSource === null) return EMPTY_SOURCE
        return {
          subscribe: listener => chatSource.subscribe(listener),
          getSnapshot: () => chatSource.getSnapshot() ?? null,
        }
      }, [chatSource])
      const chatSnapshot = useSyncExternalStore(source.subscribe, source.getSnapshot)

      const allCurrentResults = useMemo(
        () => tab === 'current' && effectiveQuery !== '' ? searchChatSnapshot(chatSnapshot, terms) : [],
        [tab, effectiveQuery, chatSnapshot, terms])
      const currentResults = useMemo(
        () => currentCategory === 'all' ? allCurrentResults : allCurrentResults.filter(result => result.category === currentCategory),
        [allCurrentResults, currentCategory])
      const categoryCounts = useMemo(() => {
        const counts = { all: allCurrentResults.length }
        for (const category of SEARCH_CATEGORIES) counts[category] = 0
        for (const result of allCurrentResults) {
          if (Object.hasOwn(counts, result.category)) counts[result.category] += 1
        }
        return counts
      }, [allCurrentResults])
      const metaResults = useMemo(
        () => tab === 'all' && effectiveQuery !== ''
          ? searchMetadata(list, workspaces, archivedSet, terms, t)
          : [],
        [tab, effectiveQuery, list, workspaces, archivedSet, terms, t])
      const remoteItems = useMemo(
        () => remote.query === effectiveQuery ? remote.items : [],
        [remote, effectiveQuery])
      const allResults = useMemo(() => {
        if (tab !== 'all' || effectiveQuery === '') return []
        const remoteById = new Map(remoteItems.map(item => [item.sessionId, item]))
        const output = []
        const seen = new Set()
        for (const meta of metaResults) {
          const hit = remoteById.get(meta.sessionId)
          const row = list.byId?.[meta.sessionId]
          output.push({
            ...meta,
            title: rowTitle(row, hit?.title, t),
            snippet: hit?.snippet ?? '',
            ranges: hit !== undefined ? findRanges(hit.snippet, terms) : [],
            source: hit !== undefined ? 'content' : 'meta',
          })
          seen.add(meta.sessionId)
        }
        for (const item of remoteItems) {
          if (seen.has(item.sessionId) || archivedSet.has(item.sessionId)) continue
          const row = list.byId?.[item.sessionId]
          if (row !== undefined && (row.blank === true || row.origin === 'subagent')) continue
          const title = rowTitle(row, item.title, t)
          output.push({
            sessionId: item.sessionId,
            title,
            workspace: workspaceTitleFor(item.sessionId, row, workspaces, t),
            updatedAt: typeof row?.updatedAt === 'number' ? row.updatedAt : 0,
            score: 0,
            source: 'content',
            snippet: typeof item.snippet === 'string' ? item.snippet : '',
            ranges: findRanges(typeof item.snippet === 'string' ? item.snippet : '', terms),
          })
        }
        return output
      }, [tab, effectiveQuery, metaResults, remoteItems, list, workspaces, archivedSet, terms, t])
      const recents = useMemo(
        () => tab === 'all' && effectiveQuery === '' ? recentSessions(list, workspaces, archivedSet, t, 8) : [],
        [tab, effectiveQuery, list, workspaces, archivedSet, t])
      const remoteForQuery = remote.query === effectiveQuery
        ? remote
        : { ...IDLE_REMOTE, query: effectiveQuery, status: effectiveQuery === '' ? 'idle' : 'loading' }
      const remoteLoading = tab === 'all' && effectiveQuery !== '' && remoteForQuery.status === 'loading'
      const remoteIncomplete = tab === 'all' && effectiveQuery !== '' && !remoteForQuery.complete
      const remoteUnavailable = tab === 'all' && effectiveQuery !== '' && remoteForQuery.status === 'unavailable'
      const remoteError = tab === 'all' && effectiveQuery !== '' && remoteForQuery.status === 'error'
      const showSkeleton = remoteLoading && allResults.length === 0
      const resultCount = tab === 'current' ? currentResults.length : effectiveQuery === '' ? 0 : allResults.length
      const resultsId = tabBase + '-results'
      const activeOptionId = activeIndex >= 0 && activeIndex < resultCount ? tabBase + '-option-' + activeIndex : undefined

      useLayoutEffect(() => {
        const dialog = dialogRef.current
        if (dialog === null) return undefined
        if (!dialog.open) dialog.showModal()
        return () => {
          if (dialog.open) dialog.close()
          const previous = previousFocus.current
          if (previous !== null && previous !== undefined && previous.isConnected === true && typeof previous.focus === 'function') {
            try { previous.focus({ preventScroll: true }) } catch { /* focus restoration is best effort */ }
          }
        }
      }, [])

      useEffect(() => {
        inputRef.current?.focus({ preventScroll: true })
      }, [focusToken])

      useEffect(() => {
        setActiveIndex(-1)
        setNotice('')
      }, [effectiveQuery, tab])

      useEffect(() => {
        preserveHighlightRef.current = false
        clearDocumentHighlight()
      }, [effectiveQuery, tab])

      useEffect(() => () => {
        if (!preserveHighlightRef.current) clearDocumentHighlight()
      }, [])

      useEffect(() => {
        if (tab !== 'all' || effectiveQuery === '') {
          setRemote(IDLE_REMOTE)
          return undefined
        }
        const controller = new AbortController()
        let disposed = false
        let items = []
        const timer = window.setTimeout(async () => {
          setRemote({ query: effectiveQuery, status: 'loading', items: [], hasMore: false, available: true, complete: true })
          try {
            for await (const frame of searchSessions({ query: effectiveQuery, archived: 'exclude' }, controller.signal)) {
              if (disposed) return
              if (frame.type === 'matches') {
                items = mergeSearchItems(items, Array.isArray(frame.items) ? frame.items : [])
                setRemote(previous => previous.query === effectiveQuery
                  ? { ...previous, items, status: 'loading' }
                  : previous)
              } else {
                setRemote({
                  query: effectiveQuery,
                  status: frame.available ? 'ready' : 'unavailable',
                  items,
                  hasMore: frame.hasMore === true,
                  available: frame.available === true,
                  complete: frame.complete === true,
                  progress: frame.progress,
                })
              }
            }
          } catch (error) {
            if (disposed || controller.signal.aborted) return
            console.warn('session-search: content search failed', error)
            setRemote({ query: effectiveQuery, status: 'error', items, hasMore: false, available: true, complete: true })
          }
        }, 160)
        return () => {
          disposed = true
          window.clearTimeout(timer)
          controller.abort()
        }
      }, [tab, effectiveQuery, searchSessions, retryTick])

      useEffect(() => {
        const active = bodyRef.current?.querySelector('[data-ssx-active="true"]')
        if (active !== null && active !== undefined) active.scrollIntoView({ block: 'nearest' })
      }, [activeIndex, tab, effectiveQuery])

      const revealHidden = useCallback((target, root) => {
        const hidden = []
        let element = target
        while (element !== null && element !== root && element !== document.body) {
          if (element.hasAttribute?.('hidden')) hidden.push(element)
          element = element.parentElement
        }
        for (const el of hidden) {
          try { el.dispatchEvent(new Event('beforematch', { bubbles: true })) } catch { /* reveal is best effort */ }
        }
        return hidden.length
      }, [])

      const locateCurrent = useCallback(async (result, index) => {
        if (result === undefined) return false
        setNotice('')
        clearDocumentHighlight()
        if (currentSessionId === undefined) return false
        const sessionSelector = '[data-conversation-session="' + cssEscape(currentSessionId) + '"]'
        const root = document.querySelector(sessionSelector)
        const nodeSelector = '[data-chat-node-key="' + cssEscape(result.key) + '"]'
        const candidates = root !== null && root !== undefined
          ? Array.from(root.querySelectorAll(nodeSelector))
          : Array.from(document.querySelectorAll('[data-conversation-content] ' + nodeSelector))
        const target = pickChatTarget(candidates, result, terms)
        if (target === undefined || target === null) {
          setNotice(t('notice.locateFailed'))
          return false
        }
        const revealed = revealHidden(target, root)
        if (revealed > 0) await new Promise(resolve => window.setTimeout(resolve, 70))
        if (result.fromReasoning) {
          // The host owns the reasoning disclosure. Open its row so a match
          // inside reasoning is visible and can be highlighted in place.
          const rows = target.querySelectorAll('[data-variant="think"] [data-disclosure-row][aria-expanded="false"]')
          for (const row of rows) {
            try { row.click() } catch { /* leave the host disclosure unchanged */ }
          }
          if (rows.length > 0) await new Promise(resolve => window.setTimeout(resolve, 70))
        }
        if (result.subkind === 'tool' || result.subkind === 'present') {
          // A single tool row (including present) keeps its durable result
          // text behind a disclosure. Do not mass-open nested program calls.
          const resultRows = target.querySelectorAll('[data-tool] [data-disclosure-row][aria-expanded="false"]')
          if (resultRows.length === 1) {
            try { resultRows[0].click() } catch { /* leave the host disclosure unchanged */ }
            await new Promise(resolve => window.setTimeout(resolve, 70))
          }
        }
        const focusTarget = result.subkind === 'file'
          ? (target.querySelector('[data-presented-files-row]') ?? target)
          : target
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const matchRange = highlightInElement(focusTarget, terms)
        const matchedBlock = matchRange?.startContainer?.parentElement?.closest?.(
          'p, li, pre, blockquote, h1, h2, h3, h4, h5, h6, td, th')
        if (matchRange !== null && matchRange !== undefined) {
          scrollRangeIntoView(matchRange, matchedBlock ?? focusTarget, reduced)
        }
        else focusTarget.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center', inline: 'nearest' })
        const pulseTarget = matchedBlock ?? focusTarget
        try {
          const accent = getComputedStyle(document.documentElement).getPropertyValue('--dsw-alias-brand-primary').trim() || 'Highlight'
          pulseTarget.animate([
            { outline: '2px solid ' + accent, outlineOffset: '5px' },
            { outline: '2px solid transparent', outlineOffset: '5px' },
          ], { duration: 1400, easing: 'ease-out' })
        } catch { /* the scroll still locates the node */ }
        if (index !== undefined) setActiveIndex(index)
        preserveHighlightRef.current = true
        return true
      }, [currentSessionId, revealHidden, t, terms])

      const jumpToCurrent = useCallback(async (index) => {
        const result = currentResults[index]
        if (result === undefined) return
        const located = await locateCurrent(result, index)
        if (located) onClose()
      }, [currentResults, locateCurrent, onClose])

      const stepCurrent = useCallback((delta) => {
        const count = currentResults.length
        if (count === 0) return
        const base = activeIndex >= 0 && activeIndex < count ? activeIndex : -1
        const next = ((base + delta) % count + count) % count
        void jumpToCurrent(next)
      }, [activeIndex, currentResults.length, jumpToCurrent])

      const activateGlobal = useCallback((result) => {
        if (result === undefined) return
        preserveHighlightRef.current = false
        clearDocumentHighlight()
        onClose()
        try {
          openSession(result.sessionId)
          if (typeof revealSession === 'function') revealSession(result.sessionId)
        } catch (error) { console.warn('session-search: open failed', error) }
      }, [onClose, openSession, revealSession])

      const activateRecent = useCallback((result) => {
        if (result === undefined) return
        preserveHighlightRef.current = false
        clearDocumentHighlight()
        onClose()
        try {
          openSession(result.sessionId)
          if (typeof revealSession === 'function') revealSession(result.sessionId)
        } catch (error) { console.warn('session-search: open failed', error) }
      }, [onClose, openSession, revealSession])

      const onInputKeyDown = useCallback((event) => {
        if (event.isComposing) return
        const count = tab === 'current' ? currentResults.length : allResults.length
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (count === 0) return
          event.preventDefault()
          const delta = event.key === 'ArrowDown' ? 1 : -1
          setActiveIndex(current => {
            const next = current < 0 || current >= count
              ? (delta > 0 ? 0 : count - 1)
              : (current + delta + count) % count
            return next
          })
          return
        }
        if (event.key !== 'Enter') return
        if (tab === 'current') {
          if (count === 0) return
          event.preventDefault()
          const index = activeIndex >= 0 && activeIndex < count ? activeIndex : 0
          void jumpToCurrent(index)
        } else {
          if (count === 0) return
          event.preventDefault()
          const index = activeIndex >= 0 && activeIndex < count ? activeIndex : 0
          activateGlobal(allResults[index])
        }
      }, [activateGlobal, activeIndex, allResults, currentResults.length, jumpToCurrent, tab])

      const onTabKeyDown = useCallback((event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        const next = tab === 'current' ? 'all' : 'current'
        setTab(next)
        inputRef.current?.focus({ preventScroll: true })
      }, [tab])

      const handleNew = useCallback(() => {
        if (busy !== '') return
        setNotice('')
        try {
          newSession()
          onClose()
        } catch (error) {
          console.warn('session-search: new session failed', error)
          setNotice(t('error.newSession'))
        }
      }, [busy, newSession, onClose, t])

      const handleFolder = useCallback(async () => {
        if (busy !== '') return
        setBusy('folder')
        setNotice('')
        try {
          const result = await openFolder()
          setBusy('')
          if (result?.cancelled !== true) onClose()
        } catch (error) {
          console.warn('session-search: open folder failed', error)
          setBusy('')
          setNotice(t('error.openFolder'))
        }
      }, [busy, onClose, openFolder, t])

      const switchToAll = useCallback(() => {
        setTab('all')
        inputRef.current?.focus({ preventScroll: true })
      }, [])

      const renderEmpty = (icon, title, text, action) => h('div', { className: 'ssx-empty' },
        h('span', { className: 'ssx-empty-icon' }, h(Icon, { name: icon, size: 19 })),
        h('span', { className: 'ssx-empty-title' }, title),
        h('span', { className: 'ssx-empty-text' }, text),
        action)

      const renderCurrentBody = () => {
        if (currentSessionId === undefined) {
          return renderEmpty('chat', t('hint.noSession'), t('hint.noSessionBody'),
            h('button', { type: 'button', className: 'ssx-link', onClick: switchToAll },
              t('hint.goAll'), h(Icon, { name: 'arrow-right', size: 13 })))
        }
        const chips = h('div', { className: 'ssx-categories', role: 'group', 'aria-label': t('filter.aria') },
          ['all', ...SEARCH_CATEGORIES].map(category => h('button', {
            key: category,
            type: 'button',
            className: 'ssx-chip',
            'data-active': currentCategory === category || undefined,
            'aria-pressed': currentCategory === category,
            onClick: () => {
              setCurrentCategory(category)
              setActiveIndex(-1)
              inputRef.current?.focus({ preventScroll: true })
            },
          },
            t('category.' + category),
            categoryCounts[category] > 0 && h('span', { className: 'ssx-chip-count' }, String(categoryCounts[category])))))
        const withChips = body => h(React.Fragment, null, chips, body)
        if (effectiveQuery === '') {
          return withChips(renderEmpty('file-search', t('hint.currentEmpty'), t('hint.currentEmptyBody')))
        }
        if (showSkeleton || (currentResults.length === 0 && chatSnapshot === null)) {
          return withChips(renderEmpty('file-search', t('hint.currentLoading'), t('hint.currentLoadingBody')))
        }
        if (currentResults.length === 0) {
          if (allCurrentResults.length > 0) {
            return withChips(renderEmpty('file-search',
              t('hint.categoryNoMatch', { category: t('category.' + currentCategory) }),
              t('hint.categoryNoMatchBody'),
              h('button', {
                type: 'button', className: 'ssx-link',
                onClick: () => { setCurrentCategory('all'); inputRef.current?.focus({ preventScroll: true }) },
              }, t('hint.showAllResults'), h(Icon, { name: 'arrow-right', size: 13 }))))
          }
          return withChips(renderEmpty('file-search', t('hint.currentNoMatch'), t('hint.currentNoMatchBody'),
            h('button', { type: 'button', className: 'ssx-link', onClick: switchToAll },
              t('hint.goAll'), h(Icon, { name: 'arrow-right', size: 13 }))))
        }
        const status = activeIndex >= 0 && activeIndex < currentResults.length
          ? t('status.currentPosition', { current: activeIndex + 1, count: currentResults.length })
          : t('status.current', { count: currentResults.length })
        return h(React.Fragment, null,
          chips,
          h('div', { className: 'ssx-status-line' },
            h('span', { role: 'status' }, status),
            h('span', { className: 'ssx-step-buttons' },
              h('button', { type: 'button', className: 'ssx-step-button', onClick: () => stepCurrent(-1) },
                '↑ ', t('result.previous')),
              h('button', { type: 'button', className: 'ssx-step-button', onClick: () => stepCurrent(1) },
                t('result.next'), ' ↓'))),
          h('div', { id: resultsId, role: 'listbox', 'aria-label': t('status.current', { count: currentResults.length }) }, currentResults.map((result, index) => {
            const category = t('category.' + result.category)
            const turnText = result.turn !== null ? t('result.turn', { turn: result.turn }) : ''
            const subtitle = turnText === '' ? category : category + ' · ' + turnText
            const iconName = result.category === 'user' ? 'chat'
              : result.category === 'artifact' ? (result.subkind === 'file' ? 'folder' : 'check')
              : 'file-search'
            return h('button', {
              key: result.category + ':' + result.key,
              type: 'button',
              role: 'option',
              id: tabBase + '-option-' + index,
              'aria-selected': activeIndex === index,
              'data-active': activeIndex === index ? 'true' : undefined,
              className: 'ssx-row',
              onClick: () => jumpToCurrent(index),
            },
              h('span', { className: 'ssx-row-icon' }, h(Icon, { name: iconName, size: 15 })),
              h('span', { className: 'ssx-row-main' },
                h('span', { className: 'ssx-row-title' }, subtitle),
                h('span', { className: 'ssx-row-sub' }, h(HighlightedText, { text: result.snippet, ranges: result.ranges }))),
              h('span', { className: 'ssx-row-enter', 'aria-hidden': true }, h(Icon, { name: 'arrow-right', size: 14 })))
          })))
      }

      const renderGlobalBody = () => {
        if (effectiveQuery === '') {
          return h(React.Fragment, null,
            h('div', { className: 'ssx-section-title' }, t('quick.title')),
            h('button', { type: 'button', className: 'ssx-row', onClick: handleNew, disabled: busy !== '' },
              h('span', { className: 'ssx-row-icon' }, h(Icon, { name: 'plus', size: 15 })),
              h('span', { className: 'ssx-row-main' },
                h('span', { className: 'ssx-row-title' }, t('quick.new')),
                h('span', { className: 'ssx-row-sub' }, t('quick.newHint'))),
              h('span', { className: 'ssx-row-enter', 'aria-hidden': true }, h(Icon, { name: 'arrow-right', size: 14 }))),
            h('button', { type: 'button', className: 'ssx-row', onClick: () => { void handleFolder() }, disabled: busy !== '' },
              h('span', { className: 'ssx-row-icon' }, h(Icon, { name: 'folder', size: 15 })),
              h('span', { className: 'ssx-row-main' },
                h('span', { className: 'ssx-row-title' }, busy === 'folder' ? t('quick.working') : t('quick.folder')),
                h('span', { className: 'ssx-row-sub' }, t('quick.folderHint'))),
              h('span', { className: 'ssx-row-enter', 'aria-hidden': true }, h(Icon, { name: 'arrow-right', size: 14 }))),
            h('div', { className: 'ssx-section-title' }, t('recent.title')),
            recents.length === 0
              ? h('div', { className: 'ssx-empty', style: { minHeight: '140px' } },
                h('span', { className: 'ssx-empty-text' }, t('recent.empty')))
              : recents.map((row, index) => h('button', {
                key: row.sessionId,
                type: 'button',
                className: 'ssx-row',
                onClick: () => activateRecent(row),
              },
                h('span', { className: 'ssx-row-icon' }, h(Icon, { name: 'chat', size: 15 })),
                h('span', { className: 'ssx-row-main' },
                  h('span', { className: 'ssx-row-title' }, row.title),
                  h('span', { className: 'ssx-row-sub' }, row.workspace)),
                h('span', { className: 'ssx-row-meta' }, relativeTime(row.updatedAt, t)))))
        }
        if (showSkeleton) {
          return h(React.Fragment, null,
            h('div', { className: 'ssx-status-line', role: 'status' },
              h('span', { className: 'ssx-spinner', 'aria-hidden': true }),
              t('status.searching')),
            Array.from({ length: 4 }, (_, index) => h('div', { key: index, className: 'ssx-skeleton', 'aria-hidden': true },
              h('span', { className: 'ssx-skeleton-icon' }),
              h('span', { className: 'ssx-skeleton-lines' },
                h('span', { className: 'ssx-skeleton-line' }),
                h('span', { className: 'ssx-skeleton-line short' })))))
        }
        if (allResults.length === 0) {
          if (remoteIncomplete && !remoteUnavailable && !remoteError) {
            return renderEmpty('search', t('status.indexing'), t('status.indexingHint'))
          }
          return renderEmpty('search',
            remoteUnavailable ? t('hint.globalMetaOnly') : t('hint.globalEmpty'),
            remoteError ? t('status.error') : remoteUnavailable ? t('status.unavailable') : t('hint.globalEmptyBody'),
            remoteError
              ? h('button', { type: 'button', className: 'ssx-link', onClick: () => setRetryTick(value => value + 1) },
                t('result.retry'), h(Icon, { name: 'arrow-right', size: 13 }))
              : undefined)
        }
        return h(React.Fragment, null,
          h('div', { className: 'ssx-status-line', role: 'status' },
            remoteLoading && h('span', { className: 'ssx-spinner', 'aria-hidden': true }),
            h('span', null, remoteLoading ? t('status.searching') : t('status.global', { count: allResults.length }))),
          h('div', { id: resultsId, role: 'listbox', 'aria-label': t('status.global', { count: allResults.length }) }, allResults.map((result, index) => {
            const showSnippet = typeof result.snippet === 'string' && result.snippet !== ''
            const workspaceText = typeof result.workspace === 'string' ? result.workspace : ''
            const timeText = relativeTime(result.updatedAt, t)
            const workspaceRanges = workspaceText === '' ? [] : findRanges(workspaceText, terms)
            const showWorkspaceMatch = !showSnippet && result.workspaceMatch === true
            return h('button', {
              key: result.sessionId,
              type: 'button',
              role: 'option',
              id: tabBase + '-option-' + index,
              'aria-selected': activeIndex === index,
              'data-active': activeIndex === index ? 'true' : undefined,
              className: 'ssx-row',
              onClick: () => activateGlobal(result),
            },
              h('span', { className: 'ssx-row-icon' }, h(Icon, { name: result.source === 'content' ? 'file-search' : 'chat', size: 15 })),
              h('span', { className: 'ssx-row-main' },
                h('span', { className: 'ssx-row-title' }, result.title),
                showSnippet
                  ? h('span', { className: 'ssx-row-sub' },
                    h(HighlightedText, { text: result.snippet, ranges: result.ranges }))
                  : showWorkspaceMatch && h('span', { className: 'ssx-row-sub' }, t('result.workspaceMatch'))),
              (workspaceText !== '' || timeText !== '') && h('span', { className: 'ssx-row-meta' },
                workspaceText !== '' && h('span', { className: 'ssx-row-workspace' },
                  h(HighlightedText, { text: workspaceText, ranges: workspaceRanges })),
                workspaceText !== '' && timeText !== '' && ' · ',
                timeText),
              h('span', { className: 'ssx-row-enter', 'aria-hidden': true }, h(Icon, { name: 'arrow-right', size: 14 })))
          })),
          remoteUnavailable && h('div', { className: 'ssx-status-line' }, t('status.unavailable')),
          remoteIncomplete && !remoteUnavailable && h('div', { className: 'ssx-status-line' }, t('status.indexing')),
          remoteError && h('div', { className: 'ssx-status-line' },
            h('span', { role: 'status' }, t('status.error')),
            h('button', { type: 'button', className: 'ssx-link', onClick: () => setRetryTick(value => value + 1) }, t('result.retry'))),
          remoteForQuery.hasMore && h('div', { className: 'ssx-status-line' }, t('status.more')))
      }

      const canNavigate = tab === 'current'
        ? currentResults.length > 0
        : effectiveQuery !== '' && allResults.length > 0

      const dialog = h('dialog', {
        ref: dialogRef,
        className: 'ssx-dialog',
        'aria-label': t('title'),
        onCancel: event => { event.preventDefault(); onClose() },
        onPointerDown: event => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', { className: 'ssx-shell' },
          h('div', { className: 'ssx-search-row' },
            h('span', { className: 'ssx-search-icon' }, h(Icon, { name: 'search', size: 17 })),
            h('input', {
              ref: inputRef,
              className: 'ssx-input',
              type: 'search',
              autoComplete: 'off',
              spellCheck: false,
              maxLength: 200,
              role: 'combobox',
              'aria-autocomplete': 'list',
              'aria-haspopup': 'listbox',
              'aria-expanded': resultCount > 0,
              'aria-controls': resultCount > 0 ? resultsId : undefined,
              'aria-activedescendant': activeOptionId,
              'aria-label': t('input.aria'),
              placeholder: tab === 'current' ? t('input.placeholder.current') : t('input.placeholder.all'),
              value: query,
              onChange: event => setQuery(event.target.value),
              onKeyDown: onInputKeyDown,
            }),
            query !== '' && h('button', {
              type: 'button',
              className: 'ssx-icon-button',
              'aria-label': t('clear'),
              title: t('clear'),
              onClick: () => { setQuery(''); inputRef.current?.focus({ preventScroll: true }) },
            }, h(Icon, { name: 'close', size: 13 })),
            h('button', {
              type: 'button',
              className: 'ssx-icon-button',
              'aria-label': t('close'),
              title: t('close'),
              onClick: onClose,
            }, h(Icon, { name: 'close', size: 13 })),
            h('span', { className: 'ssx-keycap', 'aria-hidden': true }, 'Esc')),
          h('div', { className: 'ssx-tabs', role: 'tablist', 'aria-label': t('tabs.aria') },
            h('button', {
              type: 'button',
              role: 'tab',
              id: tabBase + '-current',
              'aria-selected': tab === 'current',
              'aria-controls': tabBase + '-panel',
              tabIndex: tab === 'current' ? 0 : -1,
              className: 'ssx-tab',
              onClick: () => { setTab('current'); inputRef.current?.focus({ preventScroll: true }) },
              onKeyDown: onTabKeyDown,
            },
              h('span', { className: 'ssx-tab-icon' }, h(Icon, { name: 'file-search', size: 14 })),
              t('tab.current'),
              effectiveQuery !== '' && tab === 'current' && currentResults.length > 0
                && h('span', { className: 'ssx-tab-count' }, String(currentResults.length))),
            h('button', {
              type: 'button',
              role: 'tab',
              id: tabBase + '-all',
              'aria-selected': tab === 'all',
              'aria-controls': tabBase + '-panel',
              tabIndex: tab === 'all' ? 0 : -1,
              className: 'ssx-tab',
              onClick: () => { setTab('all'); inputRef.current?.focus({ preventScroll: true }) },
              onKeyDown: onTabKeyDown,
            },
              h('span', { className: 'ssx-tab-icon' }, h(Icon, { name: 'search', size: 14 })),
              t('tab.all'),
              effectiveQuery !== '' && tab === 'all' && allResults.length > 0
                && h('span', { className: 'ssx-tab-count' }, String(allResults.length)))),
          h('div', {
            ref: bodyRef,
            className: 'ssx-body',
            id: tabBase + '-panel',
            role: 'tabpanel',
            'aria-labelledby': tabBase + '-' + tab,
          },
            notice !== '' && h('div', { className: 'ssx-notice', role: 'alert' }, notice),
            tab === 'current' ? renderCurrentBody() : renderGlobalBody()),
          h('footer', { className: 'ssx-footer' },
            h('div', { className: 'ssx-keys' },
              canNavigate && h('span', { className: 'ssx-key' }, h('kbd', null, '↑'), h('kbd', null, '↓'), t('footer.select')),
              canNavigate && h('span', { className: 'ssx-key' }, h('kbd', null, 'Enter'), tab === 'current' ? t('footer.jump') : t('footer.open')),
              h('span', { className: 'ssx-key' }, h('kbd', null, 'Esc'), t('footer.close'))),
            h('span', { className: 'ssx-footer-tip' }, t('footer.tip')))
        ))
      return dialog
    })

    const controller = createSearchController()

    createSessionSearchPlugin.test = {
      sanitizeQuery, parseTerms, findRanges, snippetFor, nodeSearchText, collectSearchDocuments, searchChatSnapshot,
      mergeSearchItems, searchMetadata, recentSessions, relativeTime, selectCurrentSession, createSearchController,
      pickChatTarget,
      messages: { zh, en },
    }

    return {
      inject: ['slots', 'locale', 'shortcuts', 'layout', 'uiWorkspace', 'workspaces', 'sessions', 'uiConversation'],
      controller,
      openSearch: () => { controller.open() },
      apply(ctx, options = {}) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-search: locale')
        const NS_BOUND = ctx.locale.bind(NS)
        const getChat = (sessionId) => {
          const binding = ctx.sessions.binding(sessionId)
          if (binding === undefined) return undefined
          try {
            return ctx.uiConversation.binding(binding).target('chat')
          } catch {
            return undefined
          }
        }
        const searchSessions = (request, signal) => ctx.sessions.searchStream(request, signal)
        const openSession = (sessionId) => { ctx.uiWorkspace.openSession(sessionId) }
        const newSession = () => { ctx.uiWorkspace.startSession() }
        const openFolder = async () => {
          const path = await ctx.uiWorkspace.pickDirectory()
          if (path === null || path === undefined) return { cancelled: true }
          const existing = ctx.workspaces.list.getSnapshot().items.find(workspace =>
            typeof workspace.path === 'string' && workspace.path.toLowerCase() === String(path).toLowerCase())
          const workspace = existing ?? await ctx.workspaces.create({ path })
          await ctx.uiWorkspace.openWorkspace(workspace.workspaceId)
          return { workspaceId: workspace.workspaceId }
        }
        const injected = () => ({
          controller,
          getChat,
          searchSessions,
          openSession,
          newSession,
          openFolder,
          revealSession: options.revealSession,
          platform: ctx.shortcuts.platform,
        })
        const FIND = { code: 'KeyF', modifiers: ['primary'] }
        ctx.slots.inject('shell.overlay', () => {
          const { keys: findKeys } = ctx.shortcuts.describeBinding(FIND)
          const disposeCommand = ctx.shortcuts.registerFixed({
            id: 'session.find',
            label: () => NS_BOUND('command.open'),
            keys: findKeys,
            bindings: [FIND],
            group: 'application',
          })
          const disposeObserver = ctx.shortcuts.observeFixedInput((input) => {
            if (input.type !== 'keydown') return
            const { gesture, context } = input
            if (gesture.composing || gesture.defaultPrevented || gesture.repeat) return
            const mac = ctx.shortcuts.platform === 'macos'
            const primary = mac ? gesture.meta : gesture.control
            const otherPrimary = mac ? gesture.control : gesture.meta
            if (!primary || otherPrimary || gesture.alt || gesture.shift || gesture.code !== 'KeyF') return
            // A focused code viewer owns Mod+F for its file-local search.
            if (context.region === 'terminal') return
            if (context.target?.closest?.('.cm-editor') != null) return
            const searchOpen = controller.getSnapshot().open
            if (context.modal !== null && context.modal !== 'sidebar' && !searchOpen) return
            if (!searchOpen && ctx.layout.panelInfo.getSnapshot().activePanelId !== null) return
            input.consume()
            controller.open()
          })
          const disposeSlot = ctx.slots.register({
            name: 'shell.overlay',
            id: 'session-search',
            order: 20,
            locale: NS,
            inject: injected,
          }, SessionSearchRoot)
          return () => {
            disposeCommand()
            disposeObserver()
            disposeSlot()
          }
        })
      },
    }
    }

    const sessionSearchPlugin = createSessionSearchPlugin(require)
    factory.test = {
      sessionSearch: createSessionSearchPlugin.test,
      locate: {
        folderPathKey, owningParentFolder, workspaceAncestorIds, owningWorkspaceOf,
        selectCurrentRowSession, createLocationTracker, revealInWorkspace, cancelWorkspaceReveal,
      },
    }

    return {
      inject: [...new Set(['slots', 'locale', 'contextMenus', 'sessions', 'workspaces', ...sessionSearchPlugin.inject])],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'recent-sessions: dictionaries');

        const openSession = (sessionId) => {
          const uiWorkspace = ctx.get('uiWorkspace');
          if (uiWorkspace != null && typeof uiWorkspace.openSession === 'function') uiWorkspace.openSession(sessionId);
        };

        const contextMenus = ctx.get('contextMenus');
        const openMenu = (sessionId, displayTitle, point) => {
          if (contextMenus != null && typeof contextMenus.open === 'function') {
            contextMenus.open({ kind: 'session', value: { sessionId, displayTitle } }, point);
          }
        };

        // Right-click menu actions composed by this plugin: new session in the
        // owning workspace, plus open the session's workspace folder.
        const t = ctx.locale.bind(NS);
        const sessionsService = ctx.get('sessions') ?? ctx.sessions;
        const workspacesService = ctx.get('workspaces') ?? ctx.workspaces;
        const renameStore = createRenameStore();
        const revealStore = createRevealStore();
        const revealSession = (sessionId) => {
          const items = workspacesService && workspacesService.list
            ? workspacesService.list.getSnapshot().items
            : undefined;
          const owning = Array.isArray(items)
            ? items.find((workspace) => workspace && Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId))
            : undefined;
          const workspaceId = owning && owning.workspaceId;
          revealStore.request(sessionId, workspaceId);
          revealInWorkspace(sessionId, workspaceId, items);
        };
        // Locate the current workspace/session in the left workspace tree when a
        // new session is created or the selection moves to another workspace.
        ctx.effect(() => {
          const sessionList = sessionsService && sessionsService.list;
          const workspaceList = workspacesService && workspacesService.list;
          if (sessionList == null || typeof sessionList.getSnapshot !== 'function'
            || typeof sessionList.subscribe !== 'function') return undefined;
          const tracker = createLocationTracker();
          const locate = () => {
            const workspaceState = workspaceList != null && typeof workspaceList.getSnapshot === 'function'
              ? workspaceList.getSnapshot()
              : undefined;
            const request = tracker.update(sessionList.getSnapshot(), workspaceState);
            if (request == null) return;
            revealInWorkspace(request.sessionId, request.workspaceId, workspaceState && workspaceState.items);
          };
          const stopSessions = sessionList.subscribe(locate);
          const stopWorkspaces = workspaceList != null && typeof workspaceList.subscribe === 'function'
            ? workspaceList.subscribe(locate)
            : undefined;
          locate();
          return () => {
            if (typeof stopSessions === 'function') stopSessions();
            if (typeof stopWorkspaces === 'function') stopWorkspaces();
          };
        }, 'recent-sessions: locate current position in workspace tree');
        ctx.effect(() => () => cancelWorkspaceReveal(), 'recent-sessions: cancel workspace reveal');
        const renameSession = async (sessionId, title) => {
          if (sessionsService == null || typeof sessionsService.using !== 'function') throw new Error('sessions service unavailable');
          const result = await sessionsService.using(sessionId, { source: 'workspaceOperation' }, (reference) => reference.binding.session.rename(title));
          if (result == null || result.ok !== true) throw new Error(result && result.error ? result.error.message : 'rename failed');
        };
        if (contextMenus != null && typeof contextMenus.register === 'function') {
          ctx.slots.inject('contextMenu.icon', function* () {
            yield ctx.slots.register({ name: 'contextMenu.icon', key: 'recent-sessions.folder' }, FolderIcon);
            yield ctx.slots.register({ name: 'contextMenu.icon', key: 'recent-sessions.new-session' }, NewSessionIcon);
            yield ctx.slots.register({ name: 'contextMenu.icon', key: 'recent-sessions.archive' }, ArchiveIcon);
            yield ctx.slots.register({ name: 'contextMenu.icon', key: 'recent-sessions.copy' }, CopyIcon);
            yield ctx.slots.register({ name: 'contextMenu.icon', key: 'recent-sessions.rename' }, RenameIcon);
          });
          ctx.effect(() => contextMenus.register({
            id: 'recent-sessions.menu',
            target: 'session',
            order: 100,
            observe: () => {
              const sources = [];
              if (sessionsService && sessionsService.list) sources.push(sessionsService.list);
              if (workspacesService && workspacesService.list) sources.push(workspacesService.list);
              return sources;
            },
            resolve: async ({ sessionId }) => {
              // Native session menu already provides rename / copy ID / reveal / archive.
              // This contribution only adds "new session" for the owning workspace.
              const items = workspacesService && workspacesService.list ? workspacesService.list.getSnapshot().items : undefined;
              const owning = Array.isArray(items)
                ? items.find((workspace) => workspace && Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId))
                : undefined;
              const workspaceId = owning && owning.workspaceId;
              if (!workspaceId) return [];
              return [{
                id: 'new-session',
                label: t('menu.newSession'),
                icon: { key: 'recent-sessions.new-session' },
                failureLabel: t('menu.newSessionError'),
                run: () => {
                  const uiWorkspace = ctx.get('uiWorkspace');
                  if (uiWorkspace != null && typeof uiWorkspace.startSession === 'function') uiWorkspace.startSession(workspaceId);
                },
              }];
            },
          }), 'recent-sessions: context menu');
        }

        let tw = (key) => key;
        try {
          const locale = ctx.get('locale');
          if (locale && typeof locale.bind === 'function') tw = locale.bind('workspace');
        } catch (_e) { /* keep fallback */ }

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'local.recent-sessions',
          order: 50,
          locale: NS,
          inject: () => ({ openSession, tw, openMenu, renameStore, renameSession, revealStore, openSearch: sessionSearchPlugin.openSearch }),
        }, RecentSessionsPanel));

        sessionSearchPlugin.apply(ctx, { revealSession })
      },
    };
  },
});
