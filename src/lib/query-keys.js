export const queryKeys = {
  all: ['outreachflow'],
  health: () => [...queryKeys.all, 'health'],
  workerStatus: () => [...queryKeys.all, 'worker-status'],
  campaigns: (params = {}) => [...queryKeys.all, 'campaigns', params],
  campaignDetail: (id) => [...queryKeys.all, 'campaigns', 'detail', id],
  leads: () => [...queryKeys.all, 'leads'],
  inboxes: () => [...queryKeys.all, 'inboxes'],
  suppression: () => [...queryKeys.all, 'suppression'],
  activity: (params = {}) => [...queryKeys.all, 'activity', params],
  alerts: (params = {}) => [...queryKeys.all, 'alerts', params],
};
