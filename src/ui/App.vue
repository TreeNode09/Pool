<template>
  <HomePage v-if="store.flow.value.state === 'home'" v-model:debug="debug" @start="store.send('start')" />
  <CapturePage v-else :store="store" :debug="debug" />
</template>

<script setup>
import { ref } from 'vue'
import CapturePage from './CapturePage.vue'
import HomePage from './HomePage.vue'
import { useFlow } from './use-flow.js'

const store = useFlow()
const debug = ref(false)
</script>

<style>
:root {
  --main: #54C527;
  --white: #fff;
  --white-disabled: #fff6;
  --black: #000;
}

html,
body,
#app {
  margin: 0;
  height: 100%;
  background: #000;
}

html {
  color-scheme: dark;
}

body {
  overflow: hidden;
}
</style>
