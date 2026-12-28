// How each kind of transport looks in the menus (a model lists the kinds it supports; a model may
// name its own with kindLabels, as the RCX's towers).
export const KINDS = {
  serial: { icon: 'bluetooth', label: 'connect.serial', hint: 'connect.serialHint' },
  usb: { icon: 'usb', label: 'connect.usb', hint: 'connect.usbHint' },
  ble: { icon: 'bluetooth', label: 'connect.ble', hint: 'connect.bleHint' },
  sim: { icon: 'smart_toy', label: 'connect.sim', hint: 'connect.simHint' },
};
