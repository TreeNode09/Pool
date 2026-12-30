import { createApp } from 'vue'
import App from './ui/App.vue'
import { loadAssets } from './runtime/assets.js'

loadAssets().catch(() => {})
createApp(App).mount('#app')
