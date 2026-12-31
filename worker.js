// Worker de Cuentas de Clientes.
// Los archivos de public/ se sirven solos como assets; este Worker atiende /api/* y el cron de recordatorios.
import { onRequest, recordatorios } from './functions/api/[[path]].js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(5).split('/').filter(Boolean);
      return onRequest({ request, env, params: { path } });
    }
    return new Response('No encontrado', { status: 404 });
  },
  // Cron de Cloudflare (cada 10 minutos, ver wrangler.toml): recordatorio diario de cobros por correo
  async scheduled(event, env, ctx) {
    ctx.waitUntil(recordatorios(env));
  },
};
