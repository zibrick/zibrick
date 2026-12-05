import { features } from '@/features/index.js';

// One route per feature tab: #/drive, #/blocks, ...
const routes = [
  {
    path: '/',
    component: () => import('@/layouts/MainLayout.vue'),
    children: [
      { path: '', redirect: () => `/${localStorage.getItem('webnxt.lastTab') || features[0].id}` },
      ...features.map((f) => ({ path: f.id, name: f.id, component: f.component, meta: { feature: f.id } })),
    ],
  },
  { path: '/:catchAll(.*)*', redirect: '/' },
];

export default routes;
