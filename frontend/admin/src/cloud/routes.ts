import type { RouteRecordRaw } from 'vue-router'
export const edgeRoutes: RouteRecordRaw[] = [
 {path:'/login',name:'login',component:()=>import('@/views/Login.vue')},
 {path:'/',component:()=>import('@/layouts/AdminLayout.vue'),meta:{requiresAuth:true},children:
  ['','products','orders','site-connections','payment-channels','settings','security'].map(path=>({path,name:'cloud-'+(path||'dashboard'),component:()=>import('./Console.vue')}))},
 {path:'/:pathMatch(.*)*',redirect:'/'},
]
