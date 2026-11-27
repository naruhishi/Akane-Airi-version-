<script setup lang="ts">
import { isLocalOnlyBuild } from '@proj-airi/stage-shared'

import HeaderFlux from './header-flux.vue'
import HeaderAvatar from './HeaderAvatar.vue'
import HeaderLink from './HeaderLink.vue'

// A local-only build has no account, so the header has no Flux balance and no account menu.
const localOnly = isLocalOnlyBuild()
</script>

<template>
  <header mb-1 w-full flex items-center justify-between gap-2>
    <HeaderLink />
    <div v-if="!localOnly" flex items-center gap-2>
      <HeaderFlux />
      <HeaderAvatar />
    </div>
  </header>
</template>
