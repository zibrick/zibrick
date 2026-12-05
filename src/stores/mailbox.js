// NXT mailboxes: exchange text messages with a program running on the brick
// (NXT-G "Bluetooth Send/Receive", NXC SendMessage/ReceiveMessage, leJOS).
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';

export const useMailboxStore = defineStore('mailbox', () => {
  const conn = useConnectionStore();

  // A program writes to "response" boxes 10..19 for the host to read.
  const settings = persistedReactive('mailbox', { watch: [10], pollMs: 300, enabled: false });
  const received = ref([]);
  const sent = ref([]);

  conn.addPoller({
    id: 'mailbox',
    interval: () => settings.pollMs,
    enabled: () => settings.enabled && settings.watch.length > 0 && conn.can('mailbox'),
    async run(n) {
      for (const box of settings.watch) {
        const m = await n.messageRead(box, 0, true);
        if (m) push(received, { box, text: m.text });
      }
    },
  });

  function push(list, item) {
    list.value.unshift({ t: new Date(), ...item });
    if (list.value.length > 200) list.value.length = 200;
  }

  /** inbox: 0..9 (NXT-G mailbox 1..10). */
  const send = (inbox, text) =>
    conn.run(async (n) => {
      await n.messageWrite(inbox, String(text));
      push(sent, { box: inbox, text: String(text) });
    });

  /** Read once (used by block programs). */
  async function readOnce(box) {
    const m = await conn.run((n) => n.messageRead(box, 0, true));
    if (m) push(received, { box, text: m.text });
    return m?.text ?? null;
  }

  return { settings, received, sent, send, readOnce };
});
