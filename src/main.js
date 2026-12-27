import { createApp } from 'vue'
import App from './pages/App.vue'
import { loadRuntimeAssets } from './load/runtime-assets.js'

loadRuntimeAssets().catch(() => {})
createApp(App).mount('#app')
