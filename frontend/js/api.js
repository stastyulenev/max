/* Клиент REST API планера. */

/* Заголовок с initData MAX: по нему сервер определяет владельца данных. */
function maxAuthHeaders() {
  try {
    const wb = window.WebApp;
    if (wb?.initData) return { "X-Max-Init-Data": wb.initData };
  } catch (_) { /* не в MAX */ }
  return {};
}

const api = {
  async req(path, opts = {}) {
    const { headers, ...rest } = opts;
    const res = await fetch(path, {
      ...rest,
      headers: {
        "Content-Type": "application/json",
        ...maxAuthHeaders(),
        ...(headers || {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) {
      let detail = "Ошибка запроса";
      try {
        const data = await res.json();
        if (data.detail) detail = data.detail;
      } catch (_) { /* тело не JSON */ }
      throw new Error(detail);
    }
    return res.status === 204 ? null : res.json();
  },

  // вход в мини-приложение MAX: возвращает участников владельца
  session: () => api.req("/api/auth/session", { method: "POST" }),

  members: {
    list: () => api.req("/api/members"),
    create: (data) => api.req("/api/members", { method: "POST", body: data }),
    update: (id, data) => api.req(`/api/members/${id}`, { method: "PUT", body: data }),
    remove: (id) => api.req(`/api/members/${id}`, { method: "DELETE" }),
  },

  areas: {
    list: () => api.req("/api/areas"),
  },

  goals: {
    list: (params = {}) =>
      api.req("/api/goals?" + new URLSearchParams(params)),
    create: (data) => api.req("/api/goals", { method: "POST", body: data }),
    update: (id, data) => api.req(`/api/goals/${id}`, { method: "PUT", body: data }),
    remove: (id) => api.req(`/api/goals/${id}`, { method: "DELETE" }),
  },

  milestones: {
    create: (goalId, data) =>
      api.req(`/api/goals/${goalId}/milestones`, { method: "POST", body: data }),
    update: (id, data) =>
      api.req(`/api/milestones/${id}`, { method: "PUT", body: data }),
    remove: (id) => api.req(`/api/milestones/${id}`, { method: "DELETE" }),
  },

  ratings: {
    list: (memberId, year) =>
      api.req(`/api/ratings?member_id=${memberId}&year=${year}`),
    save: (data) => api.req("/api/ratings", { method: "PUT", body: data }),
  },

  savings: {
    list: (memberId) => api.req(`/api/savings?member_id=${memberId}`),
    create: (data) => api.req("/api/savings", { method: "POST", body: data }),
    update: (id, data) =>
      api.req(`/api/savings/${id}`, { method: "PUT", body: data }),
    remove: (id) => api.req(`/api/savings/${id}`, { method: "DELETE" }),
    deposit: (id, amount) =>
      api.req(`/api/savings/${id}/deposit`, { method: "POST", body: { amount } }),
  },

  wishes: {
    list: (memberId) => api.req(`/api/wishes?member_id=${memberId}`),
    create: (data) => api.req("/api/wishes", { method: "POST", body: data }),
    update: (id, data) =>
      api.req(`/api/wishes/${id}`, { method: "PUT", body: data }),
    remove: (id) => api.req(`/api/wishes/${id}`, { method: "DELETE" }),
  },

  reviews: {
    get: (memberId, year) =>
      api.req(`/api/reviews?member_id=${memberId}&year=${year}`),
    save: (data) => api.req("/api/reviews", { method: "PUT", body: data }),
  },
};