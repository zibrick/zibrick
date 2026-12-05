<template>
  <!-- NXT brick seen from the front: motor ports A–C on top, sensor ports 1–4 at the bottom -->
  <svg viewBox="0 0 360 330" class="brick-diagram" role="img" :aria-label="$t('wiring.diagramAria')">
    <!-- cables + labels: motors -->
    <g v-for="(m, i) in motors" :key="'m' + i">
      <line :x1="portX(i, 3)" y1="62" :x2="motorLabelX(i)" y2="34" :stroke="m.color" stroke-width="4" />
      <rect :x="motorLabelX(i) - 57" y="2" width="114" height="32" rx="8" :fill="m.color" />
      <text :x="motorLabelX(i)" y="16" text-anchor="middle" class="lbl">{{ m.emoji }} {{ m.title }}</text>
      <text :x="motorLabelX(i)" y="29" text-anchor="middle" class="lbl small">{{ m.hint }}</text>
    </g>
    <!-- brick body -->
    <rect x="70" y="60" width="220" height="210" rx="22" class="body" />
    <rect x="110" y="88" width="140" height="64" rx="6" class="screen" />
    <text x="180" y="125" text-anchor="middle" class="screen-text">NXT</text>
    <rect x="160" y="172" width="40" height="40" rx="8" fill="#e3a000" />
    <polygon points="140,192 150,182 150,202" class="btn" />
    <polygon points="220,192 210,182 210,202" class="btn" />
    <rect x="166" y="222" width="28" height="14" rx="3" class="btn" />
    <!-- ports -->
    <g v-for="i in 3" :key="'pa' + i">
      <rect :x="portX(i - 1, 3) - 16" y="62" width="32" height="18" rx="3" class="port" />
      <text :x="portX(i - 1, 3)" y="76" text-anchor="middle" class="port-text">{{ 'ABC'[i - 1] }}</text>
    </g>
    <g v-for="i in 4" :key="'pn' + i">
      <rect :x="portX(i - 1, 4) - 15" y="250" width="30" height="18" rx="3" class="port" />
      <text :x="portX(i - 1, 4)" y="264" text-anchor="middle" class="port-text">{{ i }}</text>
    </g>
    <!-- cables + labels: sensors -->
    <g v-for="(s, i) in sensors" :key="'s' + i">
      <line :x1="portX(i, 4)" y1="268" :x2="labelX(i)" y2="294" :stroke="s.color" stroke-width="4" />
      <rect :x="labelX(i) - 42" y="294" width="84" height="32" rx="8" :fill="s.color" />
      <text :x="labelX(i)" y="308" text-anchor="middle" class="lbl">{{ s.emoji }}</text>
      <text :x="labelX(i)" y="321" text-anchor="middle" class="lbl small">{{ s.title }}</text>
    </g>
  </svg>
</template>

<script setup>
// motors / sensors: [{ title, hint?, emoji, color }] for A–C and 1–4
defineProps({ motors: { type: Array, required: true }, sensors: { type: Array, required: true } });
const portX = (i, n) => (n === 3 ? 120 + i * 60 : 100 + i * 53.3);
// labels are spread wider than the ports so they don't overlap
const labelX = (i) => 46 + i * 89;
const motorLabelX = (i) => 59 + i * 121;
</script>

<style scoped>
.brick-diagram {
  width: 100%;
  max-width: 460px;
  display: block;
  margin: 0 auto;
}
.body {
  fill: #e8e8e8;
  stroke: #9e9e9e;
  stroke-width: 2;
}
.screen {
  fill: #b9c7a5;
  stroke: #616161;
}
.screen-text {
  font: bold 18px monospace;
  fill: #37474f;
}
.btn {
  fill: #616161;
}
.port {
  fill: #424242;
}
.port-text {
  font: bold 13px sans-serif;
  fill: #fff;
}
.lbl {
  font: bold 12px sans-serif;
  fill: #fff;
}
.lbl.small {
  font-weight: normal;
  font-size: 10px;
}
</style>
