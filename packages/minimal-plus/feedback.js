export const name = 'minimal-plus-feedback'
const panels = new Map()

export function registerPanel(key, snapshot) {
  panels.set(key, snapshot)
  return () => panels.delete(key)
}

export function apply(ctx) {
  ctx.inject(['connection'], scope => scope.effect(() => scope.connection.fetch.register({
    path: '/api/minimal-plus/monitor', methods: ['GET'], requestBody: 'buffered',
    fetch: async request => {
      const snapshot = panels.get(request.headers.get('x-monitor-key'))
      return Response.json(snapshot?.() ?? null, {status: snapshot ? 200 : 404, headers:{'cache-control':'no-store'}})
    },
  })))
}
