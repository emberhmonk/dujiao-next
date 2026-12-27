import type { RouteRecordRaw } from 'vue-router'
export const edgeRoutes: RouteRecordRaw[] = [
 {path:'/',name:'home',component:()=>import('../views/Home.vue')},
 {path:'/products',name:'products',component:()=>import('../views/Products.vue')},
 {path:'/categories/:slug',name:'category-products',component:()=>import('../views/Products.vue')},
 {path:'/products/:slug',name:'product-detail',component:()=>import('../views/ProductDetail.vue')},
 {path:'/checkout',name:'checkout',component:()=>import('./Checkout.vue')},
 {path:'/guest/orders',alias:'/orders',name:'guest-orders',component:()=>import('./Orders.vue')},
 {path:'/orders/:id',name:'cloud-order',component:()=>import('./Orders.vue')},
 {path:'/:pathMatch(.*)*',component:()=>import('../views/NotFound.vue')},
]
