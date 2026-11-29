<script lang="ts">
export type IconName =
  | 'grid'
  | 'doc'
  | 'inbox'
  | 'wrench'
  | 'flag'
  | 'users'
  | 'logout'
  | 'calendar'
  | 'chevron'
  | 'arrow'
  | 'menu'
  | 'close'
  | 'shield'
  | 'clock'
  | 'check'
  | 'spark'
</script>

<script setup lang="ts">
withDefaults(defineProps<{ name: IconName; size?: number }>(), { size: 20 })

const paths: Record<IconName, string[]> = {
  grid: ['M4 4h7v7H4z', 'M13 4h7v4h-7z', 'M13 11h7v9h-7z', 'M4 14h7v6H4z'],
  doc: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 12h6', 'M10 16h4'],
  inbox: ['M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5', 'M4 13l2.4-8h11.2L20 13', 'M8 13h2l1 2h2l1-2h2'],
  wrench: ['M15 4a5 5 0 0 0-5.6 7.4L4 16.8V20h3.2l5.4-5.4A5 5 0 0 0 20 9l-3 1-2-2 1-3a5 5 0 0 0-1-1Z'],
  flag: ['M5 21V4', 'M5 4h11l-1.6 4L16 12H5'],
  users: [
    'M16 20v-1.5a4 4 0 0 0-4-4H7.5a4 4 0 0 0-4 4V20',
    'M9.7 4a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 0 1 0-6.8',
    'M17 5.2a3 3 0 0 1 0 6',
    'M21 20v-1.5a3.6 3.6 0 0 0-2.6-3.4',
  ],
  logout: ['M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3', 'M10 17l5-5-5-5', 'M15 12H3'],
  calendar: ['M4 7h16v13H4z', 'M8 3v4', 'M16 3v4', 'M4 11h16'],
  chevron: ['M9 6l6 6-6 6'],
  arrow: ['M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3', 'M10 19l-5-7 5-7', 'M5 12h9'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  shield: ['M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4Z', 'm9 12 2 2 4-4'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 7.5V12l3 1.8'],
  check: ['M5 13l4 4L19 7'],
  spark: ['M12 3v3', 'M12 18v3', 'M3 12h3', 'M18 12h3', 'M6 6l2 2', 'M16 16l2 2', 'M18 6l-2 2', 'M8 16l-2 2'],
}
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path v-for="(d, index) in paths[name]" :key="index" :d="d" />
  </svg>
</template>
