window.__ModuleLoader__.load({
  id: '@local/dsh-minimal-plus',
  factory() {
    function enableDrag(host, header, signal) {
      let drag
      let moved = false
      function place(left, top) {
        const bounds = host.getBoundingClientRect()
        host.style.right = 'auto'
        host.style.left = `${Math.max(0, Math.min(left, window.innerWidth - Math.ceil(bounds.width)))}px`
        host.style.top = `${Math.max(0, Math.min(top, window.innerHeight - Math.ceil(bounds.height)))}px`
      }
      function constrain() {
        if (moved) place(host.offsetLeft, host.offsetTop)
      }
      header.onpointerdown = event => {
        if (!event.isPrimary || event.button !== 0 || event.target.closest('button')) return
        const bounds = host.getBoundingClientRect()
        drag = {id:event.pointerId, left:event.clientX - bounds.left, top:event.clientY - bounds.top}
        header.setPointerCapture(event.pointerId)
      }
      header.onpointermove = event => {
        if (drag?.id !== event.pointerId) return
        moved = true
        place(event.clientX - drag.left, event.clientY - drag.top)
      }
      header.onlostpointercapture = () => { drag = undefined }
      window.addEventListener('resize', constrain, {signal})
      const observer = new ResizeObserver(constrain)
      observer.observe(host)
      signal.addEventListener('abort', () => observer.disconnect(), {once:true})
    }

    function openPanel(key, sessionId, active) {
      const host = document.createElement('aside')
      host.setAttribute('aria-label', '极简+ 实时监护')
      const root = host.attachShadow({mode:'open'})
      root.innerHTML = `<style>
        :host{position:fixed;right:16px;top:64px;z-index:1000;width:min(334px,calc(100vw - 32px));font:13px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary,CanvasText);--accent:var(--dsw-alias-brand-primary,LinkText);--muted:var(--dsw-alias-label-secondary,GrayText);--line:var(--dsw-alias-border-l1,ButtonBorder)}
        article{background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-base,Canvas));border:1px solid var(--line);box-shadow:0 10px 28px #0002;border-radius:10px;padding:14px 18px;max-height:calc(100vh - 112px);overflow:auto}
        header{cursor:grab;touch-action:none;user-select:none;-webkit-app-region:no-drag}header:active{cursor:grabbing}
        header,section{display:flex;align-items:center;gap:8px}header strong,section span{flex:1}
        header:before{content:'';width:8px;height:8px;border-radius:50%;background:var(--accent)}
        button{background:transparent;border:none;font:18px system-ui;color:var(--muted);cursor:pointer;border-radius:6px;width:28px;height:28px}button:hover{background:var(--dsw-alias-interactive-bg-hover,ButtonFace);color:inherit}
        section{margin:12px 0;color:var(--accent)}small,footer,dt{color:var(--muted);font-size:12px}
        progress{width:100%;height:6px;accent-color:var(--accent);display:block;margin:7px 0 14px}
        dl{display:grid;grid-template-columns:1fr 1fr;gap:12px 8px;margin:14px 0}dd{margin:2px 0 0;font-weight:600;font-size:15px}
        footer{border-top:1px solid var(--line);padding-top:10px}article.warn{--accent:var(--dsw-alias-state-warn-primary,DarkOrange)}
      </style><article><header><strong title="按住标题栏拖动">极简+ · 实时监护</strong><small id="session"></small><button aria-label="折叠" aria-expanded="true">−</button><button aria-label="关闭">×</button></header>
      <main><section role="status"><span id="phase">连接中…</span><b id="risk"></b></section>
      <div hidden id="metrics"><small id="budget"></small><progress aria-label="生成预算使用率" max="100"></progress><dl></dl><p id="signals"></p></div>
      <footer>固定会话 · 2 秒刷新</footer></main></article>`
      const find = selector => root.querySelector(selector)
      find('#session').textContent = String(sessionId).slice(-6)
      const [fold, close] = root.querySelectorAll('button')
      const main = find('main')
      const controller = new AbortController()
      enableDrag(host, find('header'), controller.signal)
      let timer
      function dispose() {
        clearTimeout(timer)
        controller.abort()
        window.removeEventListener('keydown', escape, {capture:true})
        host.remove()
      }
      function escape(event) {
        if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
        event.preventDefault()
        event.stopImmediatePropagation()
        dispose()
      }
      window.addEventListener('keydown', escape, {capture:true})
      close.onclick = dispose
      fold.onclick = () => {
        main.hidden = !main.hidden
        fold.textContent = main.hidden ? '+' : '−'
        fold.setAttribute('aria-label', main.hidden ? '展开' : '折叠')
        fold.setAttribute('aria-expanded', String(!main.hidden))
      }
      function duration(seconds) {
        return seconds == null ? '—' : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2,'0')}`
      }
      function range(value) {
        return value ? `${duration(value.low)}–${duration(value.high)}` : '—'
      }
      function render(data) {
        find('article').classList.toggle('warn', Boolean(data.risk))
        find('#phase').textContent = [data.category,data.phase].filter(Boolean).join(' · ')
        find('#risk').textContent = data.risk ?? ''
        find('#metrics').hidden = data.elapsed == null
        if (data.elapsed == null) return
        const budget = data.budget?.value ?? data.generationBudget
        const percent = budget && !data.missing ? Math.round(data.output * 100 / budget) : null
        find('#budget').textContent = data.missing ? '输出用量缺失，仅显示已上报部分' : percent == null ? '未声明生成预算' : `${data.budget?.source ?? '生成'}预算已用 ${percent}% · ${budget.toLocaleString()} Token`
        find('progress').style.display = percent == null ? 'none' : 'block'
        find('#signals').textContent = data.signals?.length ? `本轮提示：${data.signals.join('、')}` : ''
        find('progress').value = percent ?? 0
        const values = [
          ['已用时间',duration(data.elapsed)], ['预计用时',range(data.target)],
          ['工具调用 / 失败',`${data.calls} / ${data.errors}`], ['交付证据',data.delivery ?? '—'],
          ['输出 Token',data.responses > data.missing ? data.output.toLocaleString() : '—'],
          [data.incomplete ? '总 Token · 不完整' : data.derived ? '总 Token · 估算' : '总 Token',data.total?.toLocaleString() ?? '—'],
        ]
        find('dl').replaceChildren(...values.map(([label,value]) => {
          const cell = document.createElement('div')
          const title = document.createElement('dt')
          const number = document.createElement('dd')
          title.textContent = label
          number.textContent = value
          cell.append(title, number)
          return cell
        }))
      }
      async function refresh() {
        if (!active()) return dispose()
        try {
          if (!main.hidden && !document.hidden) {
            const response = await fetch('/api/minimal-plus/monitor', {credentials:'same-origin', headers:{'x-monitor-key':key}, signal:controller.signal})
            if (!response.ok) throw new Error('监护不可用')
            render(await response.json())
          }
        } catch {
          render({phase:'连接中断，正在重试',risk:'离线'})
        }
        if (!controller.signal.aborted) timer = setTimeout(refresh, 2000)
      }
      document.body.append(host)
      refresh()
      return dispose
    }
    return {
      inject: ['sessions'],
      apply(ctx) {
        let closePanel
        ctx.effect?.(() => () => closePanel?.())
        ctx.on('command/executed', (sessionId, name, result) => {
          if (name !== 'init' && name !== 'delivery-monitor') return
          if (!result?.text) return
          const scope = ctx.sessions.scope(sessionId)
          if (!scope) return
          if (name === 'delivery-monitor' && result.kind === 'success') {
            closePanel?.()
            closePanel = openPanel(result.text, sessionId, () => Boolean(ctx.sessions.scope(sessionId)))
            return
          }
          const conversation = scope?.get('conversation')
          if (!conversation) return
          const level = result.kind === 'error' ? 'error' : 'info'
          conversation.input.for(scope).notify(level, `/${name} · ${result.text}`)
        })
      },
    }
  },
})
