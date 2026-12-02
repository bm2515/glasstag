// Firefox: clicking the toolbar icon opens or closes the Glasstag sidebar.
const api = globalThis.browser || globalThis.chrome;
api.action.onClicked.addListener(() => { api.sidebarAction.toggle(); });
api.runtime.onInstalled.addListener(() => {
  api.storage.local.get('settings').then(({ settings }) => {
    if (!settings) api.storage.local.set({ settings: { sharing: false } }); // research sharing starts off
  });
});
api.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'listing' && sender.tab) {
    api.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#1240e0' });
    api.action.setBadgeText({ tabId: sender.tab.id, text: msg.ok ? '\u2713' : '' });
  }
});
