import {fileURLToPath,URL} from 'node:url'
import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import VueI18nPlugin from '@intlify/unplugin-vue-i18n/vite'
export default defineConfig({
 plugins:[vue(),VueI18nPlugin({include:[fileURLToPath(new URL('./src/i18n/locales/**',import.meta.url))],dropMessageCompiler:true})],
 resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}},
 publicDir:false,
 build:{target:'es2022',outDir:'../../edge-shop/.ui-build',emptyOutDir:true,rollupOptions:{input:'edge.html'}},
})
