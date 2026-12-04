// No core routes: orders are never listed publicly. The webhook is called by
// Stripe; the status route is polled by the Resources page after checkout.
export default {
  routes: [
    {
      method: 'POST',
      path: '/stripe/webhook',
      handler: 'book-order.webhook',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/book-orders/status',
      handler: 'book-order.status',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
