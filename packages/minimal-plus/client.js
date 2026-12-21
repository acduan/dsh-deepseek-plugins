window.__ModuleLoader__.load({
  id: '@local/dsh-minimal-plus',
  factory() {
    return {
      inject: ['sessions'],
      apply(ctx) {
        ctx.on('command/executed', (sessionId, name, result) => {
          if (name !== 'init' && name !== 'delivery-status') return
          if (!result?.text) return
          const scope = ctx.sessions.scope(sessionId)
          const conversation = scope?.get('conversation')
          if (!conversation) return
          const level = result.kind === 'error' ? 'error' : 'info'
          conversation.input.for(scope).notify(level, `/${name} · ${result.text}`)
        })
      },
    }
  },
})
